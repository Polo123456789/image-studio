import { createHash, timingSafeEqual } from 'node:crypto'
import { getRequestURL, getRequestProtocol, send, setHeader, setResponseStatus, type H3Event } from 'h3'
import { acquireApplicationRequest } from '../maintenance'
import { catalog, thumbnail } from './assets'
import { campaignStatus, createCampaign, startCampaign } from './campaigns'
import { dotBase, DotError, exact, fail, fingerprint, validateCampaign } from './contract'

export function authorization(event: H3Event) {
  const raw = event.node.req.rawHeaders
  const values: string[] = []
  for (let i = 0; i < raw.length; i += 2) if (raw[i]?.toLowerCase() === 'authorization') values.push(raw[i + 1] ?? '')
  return values
}
export function enabled() { return process.env.IMAGE_STUDIO_DOT_ENABLED === '1' && /^[0-9a-f]{64}$/.test(process.env.IMAGE_STUDIO_DOT_TOKEN_SHA256 ?? '') }
export function authenticate(values: string[]) {
  if (values.length !== 1 || !/^Bearer dot_v1_[0-9a-f]{64}$/.test(values[0]!)) fail(401, 'unauthorized', 'Credenciales no válidas.')
  const digest = createHash('sha256').update(values[0]!.slice(7)).digest()
  if (!timingSafeEqual(digest, Buffer.from(process.env.IMAGE_STUDIO_DOT_TOKEN_SHA256!, 'hex'))) fail(401, 'unauthorized', 'Credenciales no válidas.')
}
function singleHeader(event: H3Event, name: string) {
  const values: string[] = []
  for (let i = 0; i < event.node.req.rawHeaders.length; i += 2) if (event.node.req.rawHeaders[i]?.toLowerCase() === name) values.push(event.node.req.rawHeaders[i + 1]!)
  return values.length === 1 ? values[0] : undefined
}
async function body(event: H3Event) {
  if (!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(singleHeader(event, 'content-type') ?? '')) fail(415, 'unsupported_media_type', 'Se requiere JSON UTF-8.')
  const length = singleHeader(event, 'content-length')
  if (length && (!/^\d+$/.test(length) || Number(length) > 32768)) fail(413, 'too_large', 'La solicitud supera el límite permitido.')
  // Enforce the bound on chunked bodies before buffering them.
  let size = 0
  const chunks: Buffer[] = []
  for await (const chunk of event.node.req) {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    size += bytes.length
    if (size > 32768) fail(413, 'too_large', 'La solicitud supera el límite permitido.')
    chunks.push(bytes)
  }
  try { return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks))) as unknown } catch { fail() }
}
export async function dotHttp(event: H3Event) {
  setHeader(event, 'Cache-Control', 'no-store')
  let release: (() => void) | undefined
  try {
    if (!enabled()) fail(404, 'not_found', 'No se encontró el recurso.')
    authenticate(authorization(event))
    if (getRequestProtocol(event) !== 'https') fail(403, 'forbidden', 'Se requiere HTTPS.')
    try { release = acquireApplicationRequest() } catch { fail(503, 'unavailable', 'El estudio está en mantenimiento.') }
    const url = getRequestURL(event), path = url.pathname, method = event.method
    const asset = path.match(/^\/api\/dot\/v1\/assets\/([1-9]\d*)\/thumbnail$/)
    const campaign = path.match(/^\/api\/dot\/v1\/campaigns\/([a-z0-9]+(?:-[a-z0-9]+)*)(\/start)?$/)
    const expected = path === `${dotBase}/assets` || asset || (campaign && !campaign[2]) ? 'GET' : path === `${dotBase}/campaigns` || campaign?.[2] ? 'POST' : null
    if (!expected) fail(404, 'not_found', 'No se encontró el recurso.')
    if (method !== expected) fail(405, 'method_not_allowed', 'Método no permitido.')
    if (method === 'GET') {
      if (path === `${dotBase}/assets`) return catalog(url.searchParams)
      if (asset) {
        if (url.searchParams.size !== 1 || url.searchParams.getAll('hash').length !== 1 || !/^[a-f0-9]{64}$/.test(url.searchParams.get('hash') ?? '') || !Number.isSafeInteger(Number(asset[1]))) fail()
        const bytes = await thumbnail({ id: Number(asset[1]), hash: url.searchParams.get('hash')! })
        setHeader(event, 'Content-Type', 'image/jpeg')
        return send(event, bytes)
      }
      if (url.search) fail()
      return campaignStatus(campaign![1]!)
    }
    if (url.search) fail()
    const key = singleHeader(event, 'idempotency-key')
    if (!key || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(key)) fail(400, 'invalid_idempotency_key', 'Se requiere una clave UUIDv4.')
    const value = await body(event)
    if (path === `${dotBase}/campaigns`) {
      const input = validateCampaign(value)
      const result = await createCampaign(input, key.toLowerCase(), fingerprint(method, path, input))
      setResponseStatus(event, result.replay ? 200 : 201)
      return result.body
    }
    exact(value, [])
    const result = await startCampaign(campaign![1]!, key.toLowerCase(), fingerprint(method, path, {}))
    setResponseStatus(event, result.status)
    return result.body
  } catch (error) {
    const e = error instanceof DotError ? error : new DotError(500, 'internal_error', 'No se pudo completar la solicitud.')
    setResponseStatus(event, e.status)
    if (e.retryAfter) setHeader(event, 'Retry-After', e.retryAfter)
    return { error: { code: e.code, message: e.message } }
  } finally { release?.() }
}

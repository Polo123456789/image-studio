import { afterAll, expect, test } from 'bun:test'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createApp, createError, toWebHandler } from 'h3'
import { createImageFileHandler } from './image-file-handler'

const root = await mkdtemp(join(tmpdir(), 'image-file-handler-'))
afterAll(() => rm(root, { recursive: true, force: true }))

function request(file: string, extraMimeTypes = {}, resolvePath = (url: string) => join(root, url), nosniff = true) {
  const handler = createImageFileHandler({ resolvePath, notFound: 'Imagen no encontrada.', extraMimeTypes, nosniff })
  const app = createApp().use(event => {
    event.context.params = { file }
    return handler(event)
  })
  return toWebHandler(app)(new Request('http://fixture.test/images/example'))
}

test.each([
  ['PNG', {}, 'image/png'],
  ['jpg', {}, 'image/jpeg'],
  ['jpeg', {}, 'image/jpeg'],
  ['webp', {}, 'image/webp'],
  ['gif', {}, 'application/octet-stream'],
  ['gif', { '.gif': 'image/gif' }, 'image/gif'],
  ['svg', {}, 'application/octet-stream']
])('retains bytes, MIME and cache/security headers for %s', async (extension, extra, mime) => {
  const file = `fixture.${extension}`
  await writeFile(join(root, file), Buffer.from([0, 255, 12]))
  const response = await request(` ${file} `, extra)
  expect(response.status).toBe(200)
  expect(response.headers.get('content-type')).toBe(mime)
  expect(response.headers.get('cache-control')).toBe('public, max-age=31536000, immutable')
  expect(response.headers.get('x-content-type-options')).toBe('nosniff')
  expect(new Uint8Array(await response.arrayBuffer())).toEqual(new Uint8Array([0, 255, 12]))
})

test('retains the asset SVG type and optional nosniff header', async () => {
  await writeFile(join(root, 'asset.svg'), '<svg/>')
  const response = await request('asset.svg', { '.svg': 'image/svg+xml' }, undefined, false)
  expect(response.headers.get('content-type')).toBe('image/svg+xml')
  expect(response.headers.has('x-content-type-options')).toBe(false)
})

test.each(['', '  ', 'missing.png'])('retains missing-file response for %j', async file => {
  const response = await request(file)
  expect(response.status).toBe(404)
  expect((await response.json()).statusMessage).toBe('Imagen no encontrada.')
})

test('passes the trimmed filename to the existing path validator and retains its rejection', async () => {
  const response = await request(' ../secret ', {}, url => {
    expect(url).toBe('../secret')
    throw createError({ statusCode: 403, statusMessage: 'Rejected path' })
  })
  expect(response.status).toBe(403)
})

import { studioResolutions, type StudioResolution } from '../../../shared/utils/studio-generation'
import { createHash } from 'node:crypto'

export const dotPrincipal = 'dot-owner'
export const dotBase = '/api/dot/v1'
export const fidelityInstruction = 'Conserva exactamente el producto, presentación, etiquetas, colores y empaque de las referencias. No inventes otra variante.'
export const channels = ['Google Ads', 'Instagram Feed', 'Instagram Stories', 'Facebook Ads', 'TikTok', 'LinkedIn Ads', 'Display Banners', 'Email']
export const ratios = ['1:1', '4:5', '3:4', '16:9', '9:16', '21:9']
export type DotState = 'draft' | 'running' | 'ready' | 'partial' | 'failed' | 'unknown'
export interface Pin { id: number, hash: string }
export interface CampaignInput {
  brief: { projectName: string, goal: string, plainBrief: string, brandId: number | null, mediaChannels: string[], aspectRatios: string[], conceptCount: number, resolution?: StudioResolution }
  assets: Pin[]
}
export class DotError extends Error {
  constructor(public status: number, public code: string, message: string, public retryAfter?: number) { super(message) }
}
export function fail(status = 400, code = 'invalid_request', message = 'La solicitud no es válida.'): never { throw new DotError(status, code, message) }
export function exact(value: unknown, keys: string[]): asserts value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).sort().join('|') !== [...keys].sort().join('|')) fail()
}
function text(value: unknown, max: number): string {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max) fail()
  return value.trim()
}
export function positive(value: unknown): value is number { return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 }
function choices(value: unknown, allowed: string[], min: number, max: number): string[] {
  if (!Array.isArray(value) || value.length < min || value.length > max || new Set(value).size !== value.length || value.some(v => typeof v !== 'string' || !allowed.includes(v))) fail()
  return value as string[]
}
export function validateCampaign(value: unknown): CampaignInput {
  exact(value, ['brief', 'assets'])
  const b = value.brief
  const hasResolution = !!b && Object.prototype.hasOwnProperty.call(b, 'resolution')
  exact(b, ['projectName', 'goal', 'plainBrief', 'brandId', 'mediaChannels', 'aspectRatios', 'conceptCount', ...(hasResolution ? ['resolution'] : [])])
  if (hasResolution && (typeof b.resolution !== 'string' || !studioResolutions.some(resolution => resolution === b.resolution))) fail()
  if (b.brandId !== null && !positive(b.brandId)) fail()
  if (b.conceptCount !== 1 && b.conceptCount !== 2) fail()
  if (!Array.isArray(value.assets) || value.assets.length < 1 || value.assets.length > 4) fail()
  const pins = value.assets.map(p => {
    exact(p, ['id', 'hash'])
    if (!positive(p.id) || typeof p.hash !== 'string' || !/^[a-f0-9]{64}$/.test(p.hash)) fail()
    return { id: p.id, hash: p.hash }
  })
  if (new Set(pins.map(p => p.id)).size !== pins.length) fail()
  return { brief: { projectName: text(b.projectName, 120), goal: text(b.goal, 200), plainBrief: text(b.plainBrief, 6000), brandId: b.brandId as number | null,
    mediaChannels: choices(b.mediaChannels, channels, 1, 4), aspectRatios: choices(b.aspectRatios, ratios, 1, 1), conceptCount: b.conceptCount,
    ...(hasResolution ? { resolution: b.resolution as StudioResolution } : {}) }, assets: pins }
}
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`
  if (value && typeof value === 'object') return `{${Object.keys(value).sort().map(k => `${JSON.stringify(k)}:${canonical((value as Record<string, unknown>)[k])}`).join(',')}}`
  return JSON.stringify(value)
}
export function fingerprint(method: string, path: string, value: unknown) { return createHash('sha256').update(`${method}\n${path}\n${canonical(value)}`).digest('hex') }
export function budgetClock(now = new Date()) {
  // Guatemala has UTC-6 year-round (no daylight saving).
  const local = new Date(now.getTime() - 6 * 3600_000)
  const day = local.toISOString().slice(0, 10)
  const next = Date.parse(`${day}T00:00:00Z`) + 30 * 3600_000
  return { day, retryAfter: Math.max(1, Math.ceil((next - now.getTime()) / 1000)) }
}

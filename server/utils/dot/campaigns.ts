import { getStudioExplorationSettings } from '../../../shared/utils/studio-generation'
import { randomUUID } from 'node:crypto'
import { getSqliteConnection } from '../../db/client'
import { normalizeStudioBriefPayload, serializeStudioBrief, parseStoredStudioBrief } from '../studio/briefs'
import { appendProjectConcepts } from '../studio/persistence'
import { generateConceptSeeds } from '../gemini'
import { createGeneratedConcept } from '../studio-generation'
import { getServerAppSettings } from '../settings'
import { acquireApplicationRequest } from '../maintenance'
import { assetMetadata, assetRow, verifiedAsset, type Snapshot } from './assets'
import { budgetClock, dotPrincipal, DotError, fail, type CampaignInput, type DotState, type Pin, validateCampaign } from './contract'
import type { DotExecutionPolicy } from './policy'
import type { StudioBriefPayload, StudioConcept, StudioConceptSeed } from '../../../shared/types/studio'

interface Campaign {
  project_id: number, principal: string, assets_json: string, state: DotState, requested_concepts: number,
  preview_count: number, error_code: string | null, budget_day: string | null, started_at: string | null,
  finished_at: string | null, claim_id: string | null, claim_expires_at: string | null,
  slug: string, brief: string
}
function sql() { return getSqliteConnection() }
export function immediate<T>(fn: () => T): T { return sql().transaction(fn).immediate() }
const select = 'SELECT d.*,p.slug,p.brief FROM dot_campaigns d JOIN studio_projects p ON p.id=d.project_id'
function owned(slug: string): Campaign {
  const row = sql().prepare(`${select} WHERE p.slug=? AND d.principal=?`).get(slug, dotPrincipal) as Campaign | undefined
  if (!row) fail(404, 'not_found', 'No se encontró la campaña.')
  return row
}
export function reconcile(now = new Date()) {
  sql().prepare("UPDATE dot_campaigns SET state='unknown',error_code='outcome_unknown',finished_at=? WHERE state='running' AND claim_expires_at<=?").run(now.toISOString(), now.toISOString())
}
function status(row: Campaign) {
  return { slug: row.slug, state: row.state, requestedConcepts: row.requested_concepts, previewCount: row.preview_count,
    errorCode: row.error_code, reviewPath: `/studio/${row.slug}/concepts`, startedAt: row.started_at, finishedAt: row.finished_at }
}
export function campaignStatus(slug: string) { reconcile(); return status(owned(slug)) }
export function receipt(key: string, hash: string) {
  const r = sql().prepare('SELECT * FROM dot_requests WHERE principal=? AND idempotency_key=?').get(dotPrincipal, key) as { project_id: number, request_hash: string } | undefined
  if (r && r.request_hash !== hash) fail(409, 'idempotency_conflict', 'La clave ya pertenece a otra solicitud.')
  return r
}
function writeReceipt(key: string, hash: string, operation: string, projectId: number) {
  sql().prepare('INSERT INTO dot_requests VALUES (?,?,?,?,?,?)').run(dotPrincipal, key, hash, operation, projectId, new Date().toISOString())
}
function identity(projectId: number) {
  const p = sql().prepare('SELECT slug FROM studio_projects WHERE id=?').get(projectId) as { slug: string }
  return { slug: p.slug, reviewPath: `/studio/${p.slug}/concepts` }
}
function brand(id: number | null) {
  if (id === null) return ''
  const b = sql().prepare('SELECT name FROM brands WHERE id=?').get(id) as { name: string } | undefined
  if (!b) fail(422, 'invalid_reference', 'La marca seleccionada no existe.')
  return b.name
}
async function snapshots(pins: Pin[], brandId: number | null) {
  const result: Snapshot[] = []
  for (const pin of pins) {
    const { snapshot } = await verifiedAsset(pin)
    if (brandId !== null && snapshot.asset.brandId !== null && snapshot.asset.brandId !== brandId) fail(422, 'invalid_reference', 'La referencia pertenece a otra marca.')
    result.push(snapshot)
  }
  return result
}
function unchanged(snapshots: Snapshot[]) {
  if (snapshots.some(s => assetMetadata(s.asset.id) !== s.metadata)) fail(409, 'asset_changed', 'El archivo seleccionado cambió.')
}
function normalized(input: CampaignInput, name: string) {
  return normalizeStudioBriefPayload({ ...input.brief, brand: name, briefMode: 'plain', assetIds: input.assets.map(p => p.id),
    audienceAction: '', keyMessage: '', additionalContext: '', styleGuideId: null, styleGuideIds: [], styleGuideNotes: '', creativeStyleId: null })
}
export async function createCampaign(input: CampaignInput, key: string, hash: string) {
  const replay = receipt(key, hash)
  if (replay) return { replay: true, body: identity(replay.project_id) }
  const name = brand(input.brief.brandId), refs = await snapshots(input.assets, input.brief.brandId)
  const brief = serializeStudioBrief(normalized(input, name))
  return immediate(() => {
    const replay = receipt(key, hash)
    if (replay) return { replay: true, body: identity(replay.project_id) }
    unchanged(refs)
    if (brand(input.brief.brandId) !== name) fail(409, 'campaign_locked', 'La marca seleccionada cambió.')
    const base = input.brief.projectName.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'proyecto'
    let slug = base, i = 1
    while (sql().prepare('SELECT 1 FROM studio_projects WHERE slug=?').get(slug)) { if (++i > 1000) fail(503, 'unavailable', 'No se pudo crear la campaña.'); slug = `${base}-${i}` }
    const now = Math.floor(Date.now() / 1000)
    const id = Number(sql().prepare('INSERT INTO studio_projects (slug,project_name,brief,created_at,updated_at) VALUES (?,?,?,?,?)').run(slug, input.brief.projectName, brief, now, now).lastInsertRowid)
    sql().prepare("INSERT INTO dot_campaigns (project_id,principal,assets_json,state,requested_concepts) VALUES (?,?,?,'draft',?)").run(id, dotPrincipal, JSON.stringify(input.assets), input.brief.conceptCount)
    writeReceipt(key, hash, 'create', id)
    return { replay: false, body: identity(id) }
  })
}
export interface DotProvider {
  configured: () => boolean
  seeds: (brief: StudioBriefPayload, policy: DotExecutionPolicy) => Promise<StudioConceptSeed[]>
  concept: (brief: StudioBriefPayload, seed: StudioConceptSeed, policy: DotExecutionPolicy) => Promise<StudioConcept>
}
const provider: DotProvider = {
  configured: () => Boolean(getServerAppSettings().geminiApiKey || process.env.GEMINI_API_KEY),
  seeds: (brief, policy) => generateConceptSeeds(brief, [], policy),
  concept: createGeneratedConcept
}
export async function startCampaign(slug: string, key: string, hash: string, execution: DotProvider = provider) {
  reconcile()
  if (receipt(key, hash)) { const body = campaignStatus(slug); return { status: body.state === 'running' ? 202 : 200, body } }
  const original = owned(slug)
  if (original.state !== 'draft') fail(409, 'already_started', 'La campaña ya fue iniciada.')
  if (!execution.configured()) fail(503, 'provider_unconfigured', 'El proveedor no está configurado.')
  const brief = parseStoredStudioBrief(original.brief)
  const originalPins = JSON.parse(original.assets_json) as Pin[]
  const pins = (brief.assetIds ?? []).map(id => originalPins.find(pin => pin.id === id) ?? { id, hash: assetRow(id)?.hash ?? '' })
  // Human edits remain ordinary Studio settings. Dot requires a compatible bounded batch.
  validateCampaign({ brief: { projectName: brief.projectName, goal: brief.goal, plainBrief: brief.plainBrief,
    brandId: brief.brandId, mediaChannels: brief.mediaChannels, aspectRatios: brief.aspectRatios, conceptCount: brief.conceptCount, resolution: brief.resolution }, assets: pins })
  if (brief.briefMode !== 'plain' || brief.conceptCount > original.requested_concepts)
    fail(409, 'campaign_locked', 'Dot requiere brief plano, una resolución de Studio, un formato y como máximo la cantidad inicial de conceptos.')
  const refs = await snapshots(pins, brief.brandId)
  const release = acquireApplicationRequest()
  try {
    const claim = randomUUID()
    let expires = ''
    const claimed = immediate(() => {
      if (receipt(key, hash)) return false
      const current = owned(slug)
      if (current.state !== 'draft') fail(409, 'already_started', 'La campaña ya fue iniciada.')
      if (current.brief !== original.brief || current.assets_json !== original.assets_json || brand(brief.brandId) !== brief.brand) fail(409, 'campaign_locked', 'El brief de la campaña cambió.')
      unchanged(refs)
      if (!execution.configured()) fail(503, 'provider_unconfigured', 'El proveedor no está configurado.')
      if (sql().prepare('SELECT 1 FROM studio_concepts WHERE project_id=? LIMIT 1').get(current.project_id)) fail(409, 'campaign_locked', 'La campaña ya tiene conceptos.')
      const now = new Date()
      expires = new Date(now.getTime() + 15 * 60_000).toISOString()
      const clock = budgetClock(now)
      const count = (sql().prepare('SELECT count(*) AS n FROM dot_campaigns WHERE budget_day=?').get(clock.day) as { n: number }).n
      if (count >= 3) throw new DotError(429, 'daily_limit', 'Se alcanzó el límite diario.', clock.retryAfter)
      writeReceipt(key, hash, 'start', current.project_id)
      sql().prepare("UPDATE dot_campaigns SET state='running',requested_concepts=?,assets_json=?,budget_day=?,started_at=?,claim_id=?,claim_expires_at=? WHERE project_id=? AND state='draft'").run(brief.conceptCount, JSON.stringify(pins), clock.day, now.toISOString(), claim, expires, current.project_id)
      return true
    })
    if (!claimed) { const body = campaignStatus(slug); return { status: body.state === 'running' ? 202 : 200, body } }
    const signal = AbortSignal.timeout(Math.max(1, Date.parse(expires) - Date.now()))
    const assertActive = () => {
      const current = owned(slug)
      if (current.claim_id !== claim || current.state !== 'running' || Date.now() >= Date.parse(expires)) throw new Error('Claim expired')
    }
    const generation = Object.freeze(getStudioExplorationSettings(brief.resolution))
    const policy: DotExecutionPolicy = { snapshots: refs, signal, assertActive, generation }
    let stage: 'seed' | 'preview' | 'save' = 'seed'
    try {
      assertActive()
      const seeds = await execution.seeds(brief, policy)
      if (!Array.isArray(seeds) || !seeds.length) throw new KnownFailure()
      for (const seed of seeds.slice(0, brief.conceptCount)) {
        stage = 'preview'; assertActive()
        if (!seed || !seed.title || !seed.subtitle || !seed.rationale || !seed.variantPrompts?.[brief.aspectRatios[0]!]) throw new KnownFailure()
        const concept = await execution.concept(brief, seed, policy)
        stage = 'save'
        const variants = concept.formats.flatMap(f => f.variants)
        if (concept.approvedAt !== null || concept.formats.length !== 1 || variants.length !== 1 || variants[0]?.mode !== generation.mode || variants[0]?.reviewRating || variants[0]?.reviewExcluded) throw new Error('Invalid preview result')
        immediate(() => {
          assertActive()
          // Nested Drizzle transaction is a savepoint on this same connection.
          appendProjectConcepts(original.project_id, [concept])
          assertActive()
          const updated = sql().prepare("UPDATE dot_campaigns SET preview_count=preview_count+1 WHERE project_id=? AND claim_id=? AND state='running' AND claim_expires_at>?").run(original.project_id, claim, new Date().toISOString())
          if (updated.changes !== 1) throw new Error('Claim expired')
        })
      }
      immediate(() => {
        assertActive()
        const current = owned(slug), ready = current.preview_count === current.requested_concepts
        sql().prepare('UPDATE dot_campaigns SET state=?,error_code=?,finished_at=? WHERE project_id=? AND claim_id=?').run(ready ? 'ready' : current.preview_count ? 'partial' : 'failed', ready ? null : 'preview_failed', new Date().toISOString(), current.project_id, claim)
      })
    } catch (error) {
      immediate(() => {
        const current = owned(slug)
        if (current.state !== 'running' || current.claim_id !== claim) return
        const known = Date.now() < Date.parse(expires) && (error instanceof KnownFailure || (stage !== 'save' && error instanceof Error && 'dotKnownFailure' in error))
        const state = known ? current.preview_count ? 'partial' : 'failed' : 'unknown'
        sql().prepare('UPDATE dot_campaigns SET state=?,error_code=?,finished_at=? WHERE project_id=? AND claim_id=?').run(state, known ? stage === 'seed' ? 'seed_failed' : 'preview_failed' : 'outcome_unknown', new Date().toISOString(), current.project_id, claim)
      })
    }
    return { status: 200, body: campaignStatus(slug) }
  } finally { release() }
}
export class KnownFailure extends Error {}

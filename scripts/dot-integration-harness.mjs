// Isolated Node harness: better-sqlite3 is not supported by Bun's native loader.
import assert from 'node:assert/strict'
import { fork } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, writeFile, rm, symlink } from 'node:fs/promises'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { ServerResponse } from 'node-mock-http'
import { createJiti } from 'jiti'
import sharp from 'sharp'
import { createApp, toNodeListener, defineEventHandler } from 'h3'

Object.assign(globalThis, { createError: input => Object.assign(new Error(input.statusMessage), input) })
const jiti = createJiti(import.meta.url, { interopDefault: true })
const { getSqliteConnection } = jiti('../server/db/client.ts')
const { validateCampaign, fingerprint, budgetClock, DotError } = jiti('../server/utils/dot/contract.ts')
const { getStudioExplorationSettings, studioResolutions } = jiti('../shared/utils/studio-generation.ts')
const campaigns = jiti('../server/utils/dot/campaigns.ts')
const assets = jiti('../server/utils/dot/assets.ts')
const guards = jiti('../server/utils/dot/guards.ts')
const repo = jiti('../server/utils/studio/repository.ts')
const { createGeneratedVariant } = jiti('../server/utils/studio/variants.ts')
const { storeStudioImage } = jiti('../server/utils/generated-images.ts')
const { getMaintenanceState, beginMaintenance, endMaintenance } = jiti('../server/utils/maintenance.ts')
const sqlite = getSqliteConnection()
const bytes = await sharp({ create: { width: 16, height: 8, channels: 4, background: '#33669980' } }).png().toBuffer()
const hash = createHash('sha256').update(bytes).digest('hex')
const root = process.env.IMAGE_STUDIO_UPLOADS_ROOT
await mkdir(join(root, 'assets'), { recursive: true })
await writeFile(join(root, 'assets', 'reference.png'), bytes)
sqlite.prepare("INSERT INTO assets (name,original_file_name,file_path,mime_type,file_size,hash,created_at,updated_at) VALUES ('Producto','producto.png','/uploads/assets/reference.png','image/png',?,?,1,1)").run(bytes.length, hash)
const input = validateCampaign({ brief: { projectName: 'Campaña de diciembre', goal: 'Ventas', plainBrief: 'Empaque exacto.', brandId: null, mediaChannels: ['Instagram Feed'], aspectRatios: ['4:5'], conceptCount: 2, resolution: '4K alta calidad' }, assets: [{ id: 1, hash }] })
const createHashFor = value => fingerprint('POST', '/api/dot/v1/campaigns', value)
const startHash = slug => fingerprint('POST', `/api/dot/v1/campaigns/${slug}/start`, {})
async function create(name = 'Campaña de diciembre') {
  const value = structuredClone(input); value.brief.projectName = name
  return (await campaigns.createCampaign(value, randomUUID(), createHashFor(value))).body.slug
}
function clearBudget() { sqlite.prepare("UPDATE dot_campaigns SET budget_day='2000-01-01' WHERE budget_day IS NOT NULL").run() }
let seedCalls = 0, imageCalls = 0
const fake = {
  configured: () => true,
  seeds: async (brief, policy) => {
    seedCalls++; assert.equal(policy.snapshots.length, 1); assert.equal(createHash('sha256').update(Buffer.from(policy.snapshots[0].inlineData.data, 'base64')).digest('hex'), policy.snapshots[0].asset.hash)
    assert.equal(brief.styleGuideId, null)
    return Array.from({ length: brief.conceptCount }, () => ({ title: 'Concepto', subtitle: 'Producto', rationale: 'Ventas', variantPrompts: { '4:5': 'Empaque exacto' } }))
  },
  concept: async (brief, seed, policy) => {
    policy.assertActive(); imageCalls++
    assert.equal(createHash('sha256').update(Buffer.from(policy.snapshots[0].inlineData.data, 'base64')).digest('hex'), policy.snapshots[0].asset.hash)
    const id = `concept-${randomUUID()}`, image = await storeStudioImage(bytes)
    const generation = getStudioExplorationSettings(brief.resolution)
    assert.deepEqual(policy.generation, generation)
    const variant = createGeneratedVariant(id, '4:5', 1, generation.mode, seed.variantPrompts['4:5'], image, generation.resolution)
    return { id, title: seed.title, subtitle: seed.subtitle, rationale: seed.rationale, creativeStyleId: null, creativeStyleName: null, selectedRatio: '4:5', approvedAt: null,
      formats: [{ ratio: '4:5', isPreviewSource: false, promptDraft: variant.prompt, generationError: null, variants: [variant], activeVariantId: variant.id }] }
  }
}
// Validation and canonical receipt semantics.
for (const resolution of studioResolutions) {
  assert.equal(validateCampaign({ ...input, brief: { ...input.brief, resolution } }).brief.resolution, resolution)
}
for (const resolution of [null, undefined, '', '1K', '2K', '4K', ' 1K rapido', '1K rapido ', '1k rapido', '2K estándar', 1, {}, []]) {
  assert.throws(() => validateCampaign({ ...input, brief: { ...input.brief, resolution } }))
}
const legacyInput = structuredClone(input); delete legacyInput.brief.resolution
assert.deepEqual(validateCampaign(legacyInput), legacyInput)
assert.equal(Object.hasOwn(validateCampaign(legacyInput).brief, 'resolution'), false)
assert.equal(createHashFor(validateCampaign(legacyInput)), createHashFor(legacyInput))
const legacyKey = randomUUID(), legacyFingerprint = createHashFor(legacyInput)
const legacyCreated = await campaigns.createCampaign(legacyInput, legacyKey, legacyFingerprint)
assert.equal(repo.getStudioProjectBySlug(legacyCreated.body.slug).brief.resolution, '1K rapido')
// Model an existing pre-change receipt and stored 4K draft, without migrating it.
const legacyBrief = { ...repo.getStudioProjectBySlug(legacyCreated.body.slug).brief, resolution: '4K alta calidad' }
repo.updateStudioProjectBrief(legacyCreated.body.slug, legacyBrief)
assert.equal((await campaigns.createCampaign(validateCampaign(legacyInput), legacyKey, legacyFingerprint)).body.slug, legacyCreated.body.slug)
assert.equal(repo.getStudioProjectBySlug(legacyCreated.body.slug).brief.resolution, '4K alta calidad')
for (const resolution of studioResolutions) {
  const explicit = validateCampaign({ ...legacyInput, brief: { ...legacyInput.brief, resolution } })
  await assert.rejects(campaigns.createCampaign(explicit, legacyKey, createHashFor(explicit)), e => e.code === 'idempotency_conflict')
}

assert.throws(() => validateCampaign({ ...input, start: true }))
assert.throws(() => validateCampaign({ ...input, assets: [...input.assets, ...input.assets] }))
assert.throws(() => validateCampaign({ ...input, brief: { ...input.brief, conceptCount: '2' } }))
assert.equal(budgetClock(new Date('2026-12-17T05:59:59Z')).retryAfter, 1)
assert.equal(budgetClock(new Date('2026-12-17T06:00:00Z')).day, '2026-12-17')
const key = randomUUID(), fp = createHashFor(input)
const pair = await Promise.all([campaigns.createCampaign(input, key, fp), campaigns.createCampaign(input, key, fp)])
assert.equal(pair[0].body.slug, pair[1].body.slug)
assert.equal(sqlite.prepare('SELECT count(*) AS n FROM studio_projects').get().n, 2)
await assert.rejects(campaigns.createCampaign(input, key, 'different'), e => e.code === 'idempotency_conflict')
assert.equal(seedCalls + imageCalls, 0)
for (const resolution of studioResolutions) {
  const explicit = validateCampaign({ ...input, brief: { ...input.brief, resolution } })
  const created = await campaigns.createCampaign(explicit, randomUUID(), createHashFor(explicit))
  assert.equal(repo.getStudioProjectBySlug(created.body.slug).brief.resolution, resolution)
}
assert.equal(assets.catalog(new URLSearchParams('q=PRODUCTO&limit=1')).assets.length, 1)
assert.equal(assets.catalog(new URLSearchParams('q=%25')).assets.length, 0)
const thumb = await assets.thumbnail(input.assets[0]); const info = await sharp(thumb).metadata()
assert.equal(info.format, 'jpeg'); assert.equal(info.width, 16); assert.equal(info.height, 8); assert.ok(thumb.length <= 512 * 1024)
await writeFile(join(root, 'assets', 'reference.png'), Buffer.from('changed'))
await assert.rejects(campaigns.createCampaign(input, randomUUID(), fp), e => e.code === 'asset_changed')
// Mutable preflight is skipped on replay.
assert.equal((await campaigns.createCampaign(input, key, fp)).body.slug, pair[0].body.slug)
await assert.rejects(assets.thumbnail(input.assets[0]), e => e.code === 'asset_changed')
await assert.rejects(assets.thumbnail({ id: 9999, hash }), e => e.code === 'not_found')
await writeFile(join(root, 'assets', 'reference.png'), bytes)
// Catalog pagination and literal search, corrupt/oversized originals, and symlink containment.
async function fixtureAsset(name, contents, path = `${name}.png`) {
  const digest = createHash('sha256').update(contents).digest('hex')
  await writeFile(join(root, 'assets', path), contents)
  const result = sqlite.prepare("INSERT INTO assets (name,original_file_name,file_path,mime_type,file_size,hash,created_at,updated_at) VALUES (?,?,?,'image/png',?,?,1,1)").run(name, path, `/uploads/assets/${path}`, contents.length, digest)
  return { id: Number(result.lastInsertRowid), hash: digest }
}
const corrupt = await fixtureAsset('Corrupt', Buffer.from('not an image'))
await assert.rejects(assets.thumbnail(corrupt), e => e.code === 'invalid_reference')
const large = await fixtureAsset('Large', Buffer.alloc(20 * 1024 * 1024 + 1))
await assert.rejects(assets.thumbnail(large), e => e.code === 'too_large')
const outside = join(root, 'outside.png')
await writeFile(outside, bytes)
await symlink(outside, join(root, 'assets', 'escape.png'))
sqlite.prepare("UPDATE assets SET file_path='/uploads/assets/escape.png' WHERE id=?").run(corrupt.id)
await assert.rejects(assets.thumbnail(corrupt), e => e.code === 'asset_changed')
sqlite.prepare('DELETE FROM assets WHERE id IN (?,?)').run(corrupt.id, large.id)
const second = await fixtureAsset('Otro producto', await sharp(bytes).jpeg().toBuffer(), 'second.jpg')
sqlite.prepare("UPDATE assets SET mime_type='image/jpeg' WHERE id=?").run(second.id)
assert.equal(assets.catalog(new URLSearchParams('limit=1')).nextAfter, 1)
assert.equal(assets.catalog(new URLSearchParams('after=1&limit=1')).nextAfter, null)
assert.equal(assets.catalog(new URLSearchParams('q=otro')).assets[0].id, second.id)
assert.throws(() => assets.catalog(new URLSearchParams('limit=2&limit=3')))
sqlite.prepare('DELETE FROM assets WHERE id=?').run(second.id)

await rm(join(root, 'assets', 'reference.png'))
await assert.rejects(assets.thumbnail(input.assets[0]), e => e.code === 'not_found')
await assert.rejects(campaigns.createCampaign(input, randomUUID(), fp), e => e.code === 'asset_changed')
await writeFile(join(root, 'assets', 'reference.png'), bytes)
const slug = pair[0].body.slug, sk = randomUUID()
await assert.rejects(campaigns.startCampaign(slug, sk, startHash(slug), { ...fake, configured: () => false }), e => e.code === 'provider_unconfigured')
assert.equal(campaigns.campaignStatus(slug).state, 'draft')
const result = await campaigns.startCampaign(slug, sk, startHash(slug), fake)
assert.equal(result.body.state, 'ready'); assert.equal(result.body.previewCount, 2)
assert.equal(seedCalls, 1); assert.equal(imageCalls, 2)
assert.equal(sqlite.prepare('SELECT count(*) AS n FROM creative_styles').get().n, 0)
assert.equal(sqlite.prepare("SELECT count(*) AS n FROM studio_variants WHERE mode!='preview' OR review_rating IS NOT NULL").get().n, 0)
assert.equal((await campaigns.startCampaign(slug, sk, startHash(slug), fake)).body.state, 'ready')
await assert.rejects(campaigns.startCampaign(slug, randomUUID(), startHash(slug), fake), e => e.code === 'already_started')
repo.updateStudioProjectBrief(slug, repo.getStudioProjectBySlug(slug).brief)
repo.appendStudioConcepts(slug, [])
assert.equal(repo.getStudioProjectBySlug(slug).dotState, 'ready')
guards.guardDotProject(slug, 'review')
const preview = repo.getStudioProjectBySlug(slug).concepts[0]
repo.reviewStudioVariant(slug, { conceptId: preview.id, ratio: '4:5', variantId: preview.formats[0].activeVariantId, rating: 'good' })
// Latest human edits, new selections, and original pins are validated before spending.
clearBudget()
const editable = await create('Editable')
const replacement = await fixtureAsset('Replacement', await sharp(bytes).png({ compressionLevel: 0 }).toBuffer())
const edited = { ...repo.getStudioProjectBySlug(editable).brief, resolution: '2K estandar', plainBrief: 'Nuevo enfoque humano.', assetIds: [replacement.id] }
const beforeEditCalls = seedCalls + imageCalls
repo.updateStudioProjectBrief(editable, edited)
repo.getStudioProjectBySlug(editable)
assert.equal(seedCalls + imageCalls, beforeEditCalls)
const editKey = randomUUID()
await campaigns.startCampaign(editable, editKey, startHash(editable), { ...fake, seeds: async (brief, policy) => {
  assert.equal(brief.resolution, '2K estandar')
  assert.equal(brief.plainBrief, edited.plainBrief)
  assert.deepEqual(brief.assetIds, [replacement.id])
  assert.equal(policy.snapshots[0].asset.id, replacement.id)
  return fake.seeds(brief, policy)
} })
repo.updateStudioProjectBrief(editable, { ...edited, plainBrief: 'Ajustado después de ver imágenes.' })
const beforeReplayCalls = seedCalls + imageCalls
await campaigns.startCampaign(editable, editKey, startHash(editable), fake)
assert.equal(seedCalls + imageCalls, beforeReplayCalls)
const humanFirst = await create('Human first')
guards.reserveHumanGeneration(humanFirst)
assert.equal(campaigns.campaignStatus(humanFirst).errorCode, 'human_started')
await assert.rejects(campaigns.startCampaign(humanFirst, randomUUID(), startHash(humanFirst), fake), e => e.code === 'already_started')
assert.equal(sqlite.prepare('SELECT budget_day FROM dot_campaigns WHERE project_id=(SELECT id FROM studio_projects WHERE slug=?)').get(humanFirst).budget_day, null)
const incompatible = await create('Incompatible')
const incompatibleBrief = repo.getStudioProjectBySlug(incompatible).brief
repo.updateStudioProjectBrief(incompatible, { ...incompatibleBrief, conceptCount: 5, aspectRatios: ['4:5', '1:1'] })
await assert.rejects(campaigns.startCampaign(incompatible, randomUUID(), startHash(incompatible), fake))
assert.equal(campaigns.campaignStatus(incompatible).state, 'draft')
assert.equal(seedCalls + imageCalls, beforeReplayCalls)
const stale = await create('Stale preflight')
const staleBrief = repo.getStudioProjectBySlug(stale).brief
await assert.rejects(campaigns.startCampaign(stale, randomUUID(), startHash(stale), { ...fake, configured: () => {
  repo.updateStudioProjectBrief(stale, { ...staleBrief, plainBrief: 'Cambio concurrente.' })
  return true
} }), e => e.code === 'campaign_locked')
assert.equal(campaigns.campaignStatus(stale).state, 'draft')
const pinned = await create('Original pin')
const oldHash = hash
sqlite.prepare('UPDATE assets SET hash=? WHERE id=1').run('f'.repeat(64))
await assert.rejects(campaigns.startCampaign(pinned, randomUUID(), startHash(pinned), fake), e => e.code === 'asset_changed')
sqlite.prepare('UPDATE assets SET hash=? WHERE id=1').run(oldHash)
assert.equal(seedCalls + imageCalls, beforeReplayCalls)
// Claim remains running across HTTP disconnect; a second same-key caller gets 202.
clearBudget()
const running = await create('Running'), rk = randomUUID()
let resume, entered
const enteredPromise = new Promise(r => { entered = r })
const block = new Promise(r => { resume = r })
const run = campaigns.startCampaign(running, rk, startHash(running), { ...fake, seeds: async (...args) => { entered(); await block; return fake.seeds(...args) } })
await enteredPromise
assert.throws(() => repo.updateStudioProjectBrief(running, repo.getStudioProjectBySlug(running).brief))
assert.throws(() => guards.reserveHumanGeneration(running))
assert.equal(getMaintenanceState().activeRequests, 1)
assert.equal((await campaigns.startCampaign(running, rk, startHash(running), fake)).status, 202)
let drained = false
const maintenance = beginMaintenance('backup').then(() => { drained = true })
await Promise.resolve(); assert.equal(drained, false)
resume(); await run; await maintenance; endMaintenance('backup')
// Partial, timeout and expired claims never replace committed work or retry.
clearBudget()
const partial = await create('Partial'); let n = 0
const partialResult = await campaigns.startCampaign(partial, randomUUID(), startHash(partial), { ...fake, concept: async (...args) => { if (++n === 2) throw new campaigns.KnownFailure(); return fake.concept(...args) } })
assert.equal(partialResult.body.state, 'partial'); assert.equal(partialResult.body.previewCount, 1)
const unknown = await create('Unknown')
assert.equal((await campaigns.startCampaign(unknown, randomUUID(), startHash(unknown), { ...fake, seeds: async () => { throw new Error('timeout with private details') } })).body.state, 'unknown')
const expired = await create('Expired')
sqlite.prepare("UPDATE dot_campaigns SET state='running',claim_id='expired',claim_expires_at='2000-01-01T00:00:00Z',budget_day='2000-01-01' WHERE project_id=(SELECT id FROM studio_projects WHERE slug=?)").run(expired)
assert.equal(campaigns.campaignStatus(expired).state, 'unknown'); guards.guardDotProject(expired, 'review')
// Fail persistence after the first successful preview; previous work stays saved.
clearBudget()
const broken = await create('Persistence failure')
sqlite.exec("CREATE TRIGGER fail_second_dot_preview BEFORE INSERT ON studio_concepts WHEN (SELECT count(*) FROM studio_concepts WHERE project_id=NEW.project_id)>0 AND NEW.project_id=(SELECT id FROM studio_projects WHERE slug='persistence-failure') BEGIN SELECT RAISE(ABORT,'fixture failure'); END")
const brokenResult = await campaigns.startCampaign(broken, randomUUID(), startHash(broken), fake)
assert.equal(brokenResult.body.state, 'unknown'); assert.equal(brokenResult.body.previewCount, 1)
sqlite.exec('DROP TRIGGER fail_second_dot_preview')
// A late provider result is fenced out after claim reconciliation.
clearBudget()
const late = await create('Late result')
const lateResult = await campaigns.startCampaign(late, randomUUID(), startHash(late), { ...fake, concept: async (...args) => {
  const concept = await fake.concept(...args)
  sqlite.prepare("UPDATE dot_campaigns SET claim_expires_at='2000-01-01T00:00:00Z' WHERE project_id=(SELECT id FROM studio_projects WHERE slug=?)").run(late)
  campaigns.campaignStatus(late)
  return concept
} })
assert.equal(lateResult.body.state, 'unknown'); assert.equal(lateResult.body.previewCount, 0)
assert.equal(sqlite.prepare('SELECT count(*) AS n FROM studio_concepts WHERE project_id=(SELECT id FROM studio_projects WHERE slug=?)').get(late).n, 0)

clearBudget()
assert.equal((await campaigns.startCampaign(legacyCreated.body.slug, randomUUID(), startHash(legacyCreated.body.slug), fake)).body.state, 'ready')
assert.equal(repo.getStudioProjectBySlug(legacyCreated.body.slug).brief.resolution, '4K alta calidad')

// Dot refuses provider results that grant approval, rate a variant, or change mode.
for (const [name, mutate] of [
  ['Approved', concept => { concept.approvedAt = new Date().toISOString() }],
  ['Rated', concept => { concept.formats[0].variants[0].reviewRating = 'good' }],
  ['Wrong mode', concept => { concept.formats[0].variants[0].mode = 'final' }]
]) {
  clearBudget()
  const rejected = await create(name)
  const result = await campaigns.startCampaign(rejected, randomUUID(), startHash(rejected), { ...fake, concept: async (...args) => {
    const concept = await fake.concept(...args); mutate(concept); return concept
  } })
  assert.equal(result.body.state, 'unknown')
  assert.equal(result.body.previewCount, 0)
  assert.equal(repo.getStudioProjectBySlug(rejected).concepts.length, 0)
}

// Independent Node processes share no JavaScript mutex or application connection.
async function race(slugs, keys) {
  const calls = join(root, `calls-${randomUUID()}.txt`)
  await writeFile(calls, '')
  const workers = slugs.map((slug, i) => fork(new URL('./dot-race-worker.mjs', import.meta.url), [], {
    env: { ...process.env, DOT_TEST_SLUG: slug, DOT_TEST_KEY: keys[i], DOT_TEST_CALLS: calls }, stdio: ['ignore', 'ignore', 'inherit', 'ipc']
  }))
  await Promise.all(workers.map(w => new Promise((resolve, reject) => { w.once('message', resolve); w.once('error', reject); w.once('exit', code => { if (code) reject(new Error('Worker exited')) }) })))
  const results = workers.map(w => new Promise((resolve, reject) => { w.once('message', resolve); w.once('error', reject) }))
  workers.forEach(w => w.send('go'))
  const values = await Promise.all(results)
  await Promise.all(workers.map(w => new Promise(resolve => { if (w.exitCode !== null) resolve(); else w.once('exit', resolve) })))
  return { values, calls: (await readFile(calls, 'utf8')).trim().split('\n').filter(Boolean).length }
}
clearBudget()
const single = await create('Single process race'), sameKey = randomUUID()
const singleRace = await race([single, single], [sameKey, sameKey])
assert.equal(singleRace.calls, 1)
assert.ok(singleRace.values.every(v => [200, 202].includes(v.status)))
clearBudget()
const four = await Promise.all(['One', 'Two', 'Three', 'Four'].map(create))
const fourKeys = four.map(() => randomUUID())
const quotaRace = await race(four, fourKeys)
assert.equal(quotaRace.calls, 3)
assert.equal(quotaRace.values.filter(v => v.code === 'daily_limit').length, 1)
assert.ok(quotaRace.values.find(v => v.code === 'daily_limit').retryAfter > 0)
const reusable = four.find(slug => campaigns.campaignStatus(slug).state === 'draft')
const reusableKey = fourKeys[four.indexOf(reusable)]
assert.equal(campaigns.receipt(reusableKey, startHash(reusable)), undefined)
clearBudget()
assert.equal((await campaigns.startCampaign(reusable, reusableKey, startHash(reusable), fake)).body.state, 'ready')
// Project creation rolls back if receipt insertion fails.
const beforeAtomic = sqlite.prepare('SELECT count(*) AS n FROM studio_projects').get().n
sqlite.exec("CREATE TRIGGER fail_dot_receipt BEFORE INSERT ON dot_requests BEGIN SELECT RAISE(ABORT,'fixture rollback'); END")
await assert.rejects(create('Atomic rollback'))
assert.equal(sqlite.prepare('SELECT count(*) AS n FROM studio_projects').get().n, beforeAtomic)
sqlite.exec('DROP TRIGGER fail_dot_receipt')
// Exercise the actual generator/SDK policy against a fake transport, never Gemini.
clearBudget()
const { saveAppSettings, getDefaultSettings } = jiti('../server/utils/settings.ts')
saveAppSettings({ ...getDefaultSettings(), geminiApiKey: 'fake-provider-key' })
const transportRequests = [], originalFetch = globalThis.fetch
let transportFailure = false
const seeds = [{ title: 'Uno', subtitle: 'Producto', rationale: 'Ventas', variantPrompts: { '4:5': 'Empaque exacto' } }, { title: 'Dos', subtitle: 'Producto', rationale: 'Ventas', variantPrompts: { '4:5': 'Empaque exacto' } }]
globalThis.fetch = async (_url, init) => {
  const request = JSON.parse(init.body); transportRequests.push(request)
  if (transportFailure) return new Response(JSON.stringify({ error: { code: 503, message: 'fake failure' } }), { status: 503, headers: { 'Content-Type': 'application/json' } })
  const parts = request.generationConfig?.imageConfig
    ? [{ inlineData: { data: bytes.toString('base64'), mimeType: 'image/png' } }]
    : [{ text: JSON.stringify(seeds) }]
  return new Response(JSON.stringify({ candidates: [{ content: { role: 'model', parts }, finishReason: 'STOP' }] }), { headers: { 'Content-Type': 'application/json' } })
}
try {
  const actual = await create('Actual policy')
  const actualResult = await campaigns.startCampaign(actual, randomUUID(), startHash(actual))
  assert.equal(actualResult.body.state, 'ready')
  assert.equal(transportRequests.length, 3)
  for (const request of transportRequests) {
    const parts = request.contents.flatMap(c => c.parts)
    assert.equal(parts.filter(p => p.inlineData)[0].inlineData.data, bytes.toString('base64'))
    assert.ok(parts.some(p => p.text?.includes('No inventes otra variante.')))
  }
  assert.ok(transportRequests.slice(1).every(r => r.generationConfig.imageConfig.imageSize === '1K'))
  assert.equal(sqlite.prepare('SELECT count(*) AS n FROM creative_styles').get().n, 0)
  Object.assign(globalThis, { defineEventHandler })
  const finalize = jiti('../server/api/studio/finalize-variant.post.ts').default
  const actualProject = repo.getStudioProjectBySlug(actual), firstConcept = actualProject.concepts[0]
  const finalPayload = { projectSlug: actual, conceptId: firstConcept.id, ratio: '4:5', previewVariantId: firstConcept.formats[0].activeVariantId, strategy: 'reference' }
  globalThis.readBody = async () => finalPayload
  const finalized = await finalize({})
  assert.equal(finalized.concept.formats[0].variants[0].mode, 'final')
  assert.equal(campaigns.campaignStatus(actual).previewCount, 2)
  assert.equal(transportRequests.at(-1).generationConfig.imageConfig.imageSize, '4K')
  // Real generation and SDK mapping with fake transport for every supported target.
  for (const resolution of studioResolutions) {
    clearBudget(); transportRequests.length = 0
    const target = await create(`Target ${resolution}`)
    const saved = { ...repo.getStudioProjectBySlug(target).brief, resolution }
    repo.updateStudioProjectBrief(target, saved)
    const generated = await campaigns.startCampaign(target, randomUUID(), startHash(target), {
      configured: () => true,
      seeds: async (brief, policy) => {
        assert.equal(brief.resolution, resolution)
        // A later save must not alter the claimed generation settings.
        sqlite.prepare('UPDATE studio_projects SET brief=? WHERE slug=?').run(JSON.stringify({ ...saved, resolution: '4K alta calidad' }), target)
        return seeds
      },
      concept: jiti('../server/utils/studio-generation.ts').createGeneratedConcept
    })
    assert.equal(generated.body.state, 'ready')
    assert.equal(transportRequests.length, 2)
    const expected = getStudioExplorationSettings(resolution)
    const imageSize = resolution === '2K estandar' ? '2K' : '1K'
    assert.ok(transportRequests.every(r => r.generationConfig.imageConfig.imageSize === imageSize))
    for (const concept of repo.getStudioProjectBySlug(target).concepts) {
      assert.equal(concept.approvedAt, null)
      assert.equal(concept.formats.length, 1)
      for (const variant of concept.formats[0].variants) {
        assert.equal(variant.mode, expected.mode)
        assert.equal(variant.reviewRating, null)
      }
    }
  }
  // Mismatched actual requests and shared-helper modes fail before fake transport.
  const generation = getStudioExplorationSettings('2K estandar')
  const policy = { snapshots: [], signal: AbortSignal.timeout(5000), assertActive() {}, generation }
  const beforeMismatch = transportRequests.length
  await assert.rejects(jiti('../server/utils/gemini.ts').generateFinalImage('Prompt', '4:5', '1K', [], undefined, policy), /Invalid preview policy/)
  await assert.rejects(jiti('../server/utils/studio-generation.ts').createGeneratedConcept(
    { ...legacyBrief, resolution: '2K estandar' }, seeds[0], { ...policy, generation: { ...generation, mode: 'preview' } }
  ), /Invalid preview policy/)
  assert.equal(transportRequests.length, beforeMismatch)
  clearBudget()
  transportFailure = true; transportRequests.length = 0
  const unavailable = await create('No SDK retries')
  assert.equal((await campaigns.startCampaign(unavailable, randomUUID(), startHash(unavailable))).body.state, 'unknown')
  assert.equal(transportRequests.length, 1)
} finally { globalThis.fetch = originalFetch; saveAppSettings(getDefaultSettings()) }

// Entry point exercises middleware plus real h3 streaming, without network/provider access.
const token = `dot_v1_${'a'.repeat(64)}`
process.env.IMAGE_STUDIO_DOT_ENABLED = '1'
process.env.IMAGE_STUDIO_DOT_TOKEN_SHA256 = createHash('sha256').update(token).digest('hex')
const middleware = jiti('../server/middleware/00-dot.ts').default
const app = createApp(); app.use(middleware); app.use(() => ({ human: true }))
const listener = toNodeListener(app)
const origin = 'https://studio.example'
async function fetch(url, options = {}) {
  const parsed = new URL(url)
  const req = Readable.from(options.body ? [Buffer.from(options.body)] : [])
  req.url = parsed.pathname + parsed.search; req.method = options.method ?? 'GET'
  req.headers = Object.fromEntries(Object.entries(options.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v]))
  req.headers.host = parsed.host
  req.rawHeaders = options.rawHeaders ?? Object.entries(req.headers).flat()
  req.socket = req.connection = { encrypted: true }
  const res = new ServerResponse(req)
  const timeout = setTimeout(() => { throw new Error(`In-memory request stalled: ${req.method} ${req.url}`) }, 5000)
  await listener(req, res)
  clearTimeout(timeout)
  return new Response(res._data, { status: res.statusCode, headers: res.getHeaders() })
}
const headers = { Authorization: `Bearer ${token}`, 'X-Forwarded-Proto': 'https' }
try {
  let response = await fetch(`${origin}/api/dot/v1/assets`, { headers }); assert.equal(response.status, 200); assert.equal(response.headers.get('cache-control'), 'no-store')
  assert.equal((await fetch(`${origin}/api/studio/projects`, { headers })).status, 403)
  assert.equal((await fetch(`${origin}/api/studio/projects`)).status, 200)
  const duplicateHeaders = ['Authorization', `Bearer ${token}`, 'Authorization', `Bearer ${token}`]
  assert.equal((await fetch(`${origin}/api/dot/v1/assets`, { headers, rawHeaders: duplicateHeaders })).status, 401)
  assert.equal((await fetch(`${origin}/api/studio/projects`, { headers, rawHeaders: duplicateHeaders })).status, 403)
  assert.equal((await fetch(`${origin}/api/dot/v1/campaigns/absent`, { headers })).status, 404)
  assert.equal((await fetch(`${origin}/api/dot/v1/assets`)).status, 401)
  assert.equal((await fetch(`${origin}/api/dot/v1/assets`, { headers: { ...headers, Authorization: `Bearer ${token}x` } })).status, 401)
  assert.equal((await fetch(`${origin}/api/dot/v1/unknown`, { headers })).status, 404)
  assert.equal((await fetch(`${origin}/api/dot/v1/assets`, { method: 'DELETE', headers })).status, 405)
  response = await fetch(`${origin}/api/dot/v1/campaigns`, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json', 'Idempotency-Key': randomUUID() }, body: JSON.stringify(input) })
  assert.equal(response.status, 201); assert.deepEqual(Object.keys(await response.json()).sort(), ['reviewPath', 'slug'])
  response = await fetch(`${origin}/api/dot/v1/campaigns`, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json', 'Idempotency-Key': randomUUID() }, body: JSON.stringify({ ...input, start: true }) })
  assert.equal(response.status, 400); assert.equal((await response.json()).error.code, 'invalid_request')
  response = await fetch(`${origin}/api/dot/v1/campaigns`, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json', 'Idempotency-Key': randomUUID() }, body: JSON.stringify({ data: 'x'.repeat(33000) }) })
  assert.equal(response.status, 413)
  const originalDigest = process.env.IMAGE_STUDIO_DOT_TOKEN_SHA256
  process.env.IMAGE_STUDIO_DOT_TOKEN_SHA256 = 'invalid'; assert.equal((await fetch(`${origin}/api/dot/v1/assets`, { headers })).status, 404)
  process.env.IMAGE_STUDIO_DOT_TOKEN_SHA256 = originalDigest
  process.env.IMAGE_STUDIO_DOT_ENABLED = '0'; assert.equal((await fetch(`${origin}/api/dot/v1/assets`, { headers })).status, 404)
  guards.guardDotProject(expired); assert.equal(repo.getStudioProjectBySlug(slug).dotState, 'ready')
  process.env.IMAGE_STUDIO_DOT_ENABLED = '1'
  const rotated = `dot_v1_${'b'.repeat(64)}`
  process.env.IMAGE_STUDIO_DOT_TOKEN_SHA256 = createHash('sha256').update(rotated).digest('hex')
  assert.equal((await fetch(`${origin}/api/dot/v1/campaigns/${slug}`, { headers })).status, 401)
  const rotatedStatus = await fetch(`${origin}/api/dot/v1/campaigns/${slug}`, { headers: { ...headers, Authorization: `Bearer ${rotated}` } })
  assert.equal(rotatedStatus.status, 200); assert.equal((await rotatedStatus.json()).previewCount, 2)
} finally { /* No listener or network is used by this harness. */ }
await writeFile(process.env.TEST_RESULT_PATH, JSON.stringify({ passed: true }))

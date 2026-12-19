import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Database from 'better-sqlite3'
import { createJiti } from 'jiti'
import { createError } from 'h3'

const root = await mkdtemp(join(tmpdir(), 'studio-document-variants-'))
process.env.IMAGE_STUDIO_DB_PATH = join(root, 'normalized.db')
globalThis.createError = createError
const RealDate = Date
let clock = '2026-12-06T12:00:00.000Z'
globalThis.Date = class extends RealDate {
  constructor(...args) { super(...(args.length ? args : [clock])) }
  static now() { return new RealDate(clock).getTime() }
}
let db, connection
try {
  execFileSync('node', ['node_modules/drizzle-kit/bin.cjs', 'migrate'], { env: process.env, stdio: 'pipe' })
  const jiti = createJiti(import.meta.url)
  const old = jiti('../../tests/fixtures/normalized/server/utils/studio/repository.ts')
  connection = jiti('../../tests/fixtures/normalized/server/db/client.ts')
  const { parseStudioReviewPayload } = jiti('../../server/utils/studio/reviews.ts')
  const { createProjectDocumentStore } = jiti('./store.ts')
  const { createDocumentVariantActions } = jiti('./variants.ts')
  const { createDocumentBulkActions } = jiti('./bulk.ts')
  db = new Database(join(root, 'documents.db'))
  const store = createProjectDocumentStore(db), actions = createDocumentVariantActions(store)
  const bulk = createDocumentBulkActions(store)
  const brief = { projectName: 'Parity', goal: 'Goal', brand: '', brandId: null, conceptCount: 1,
    mediaChannels: ['Web'], aspectRatios: ['1:1'], resolution: '1K', additionalContext: '', audienceAction: '', keyMessage: '' }
  const project = await old.createStudioProject(brief)
  const slug = project.slug
  const variant = id => ({ id, label: id, mode: 'preview', prompt: 'Fixture', imageUrl: `/uploads/generated/${id}.png`, thumbnailUrl: `/uploads/generated/${id}.webp`, createdAt: '2020-01-01T00:00:00.000Z' })
  old.saveStudioConcepts(slug, [{ id: 'concept', title: 'Concept', subtitle: 'Subtitle', rationale: 'Reason', selectedRatio: '1:1', approvedAt: null,
    formats: [{ ratio: '1:1', isPreviewSource: true, promptDraft: 'Initial', generationError: null, activeVariantId: 'recent', variants: [variant('old'), variant('recent')] }] }])
  const seed = old.getStudioProjectBySlug(slug)
  store.create(brief)
  store.save(slug, 1, seed.brief, seed.concepts.map(c => ({ ...c, formats: c.formats.map(f => ({ ...f, variants: [...f.variants].reverse() })) })))
  const state = () => store.get(slug).project.concepts
  const expected = () => old.getStudioProjectBySlug(slug).concepts
  assert.deepEqual(state(), expected())
  const cases = []
  function pair(name, before, after) {
    const snapshot = store.get(slug)
    function result(fn) { try { return { value: fn() } } catch (e) { return { error: { code: e.statusCode, message: e.statusMessage || e.message } } } }
    const a = result(before), b = result(after)
    assert.deepEqual(b, a, name)
    assert.deepEqual(state(), expected(), name)
    if (b.error) assert.deepEqual(store.get(slug), snapshot, `${name}: rollback`)
    cases.push(name)
  }
  pair('select history', () => old.updateStudioConceptSelectedVariant(slug,'concept','1:1','old'), () => actions.select(slug,'concept','1:1','old'))
  clock = '2026-12-06T12:01:00.000Z'
  for (const rating of ['good','bad',null]) {
    const payload = { conceptId: 'concept', ratio: '1:1', variantId: 'recent', rating }
    const updated = store.get(slug).project.updatedAt
    pair(`historical review ${rating}`, () => old.reviewStudioVariant(slug,parseStudioReviewPayload(payload)), () => actions.review(slug,payload))
    assert.equal(store.get(slug).project.updatedAt, updated)
  }
  pair('preserve raw draft', () => old.updateStudioConceptFormatPrompt(slug,'concept','1:1','  draft  '), () => actions.prompt(slug,'concept','1:1','  draft  '))
  const sourceReview = { conceptId: 'concept', ratio: '1:1', variantId: 'recent', rating: 'bad' }
  pair('bad source retained during retry', () => old.reviewStudioVariant(slug,sourceReview), () => actions.review(slug,sourceReview))
  pair('generation error keeps history/selection', () => old.markStudioConceptFormatGenerationFailed(slug,'concept','1:1','retry','provider failed'), () => bulk.generate(slug,'concept',[{ratio:'1:1',promptDraft:'retry',image:null,generationError:'provider failed'}],'4K'))
  const image = { imageUrl: '/uploads/generated/new.png', thumbnailUrl: '/uploads/generated/new.webp', imageMimeType: 'image/png', imageFileSize: 42, imageWidth: 3, imageHeight: 2, imageHash: 'fixture' }
  for (const mode of ['preview','final','final']) pair(`append ${mode}`, () => old.addStudioConceptVariant(slug,'concept','1:1',mode,'New prompt',image,'4K','recent'), () => bulk.generate(slug,'concept',[{ratio:'1:1',promptDraft:'New prompt',image,generationError:null,reviewSourceId:'recent'}],'4K',mode))
  for (const [label,cid,ratio,id] of [['foreign concept','foreign','1:1','old'],['foreign format','concept','4:5','old'],['missing variant','concept','1:1','missing']]) {
    pair(label, () => old.updateStudioConceptSelectedVariant(slug,cid,ratio,id), () => actions.select(slug,cid,ratio,id))
  }
  pair('invalid review', () => old.reviewStudioVariant(slug,parseStudioReviewPayload({})), () => actions.review(slug,{}))
  const invalidRating = { conceptId: 'concept', ratio: '1:1', variantId: 'recent', rating: 'invalid' }
  pair('invalid rating', () => old.reviewStudioVariant(slug,parseStudioReviewPayload(invalidRating)), () => actions.review(slug,invalidRating))
  pair('missing review source', () => old.addStudioConceptVariant(slug,'concept','1:1','final','Prompt',image,'4K','missing'), () => bulk.generate(slug,'concept',[{ratio:'1:1',promptDraft:'Prompt',image,generationError:null,reviewSourceId:'missing'}],'4K','final'))
  assert.equal(state()[0].formats[0].variants.length, 5)
  assert.equal(state()[0].formats[0].generationError, null)
  const appended = ['second','first'].map(id => ({ id, title: id, subtitle: 'Subtitle', rationale: 'Reason', selectedRatio: '1:1', approvedAt: null,
    formats: [{ ratio: '1:1', isPreviewSource: false, promptDraft: 'Draft', generationError: null, activeVariantId: id, variants: [variant(id)] }] }))
  pair('append input/output order', () => old.appendStudioConcepts(slug, appended), () => bulk.append(slug, appended))
  pair('append empty without project lookup', () => old.appendStudioConcepts('missing', []), () => bulk.append('missing', []))
  const beforeDuplicate = store.get(slug)
  assert.throws(() => old.appendStudioConcepts(slug, appended), /UNIQUE/)
  assert.throws(() => bulk.append(slug, appended), error => error.statusCode === 409)
  assert.deepEqual(store.get(slug), beforeDuplicate)
  assert.deepEqual(state(), expected())
  console.log(JSON.stringify({ cases, total: cases.length, normalizedSqliteCompared: true, historyLength: 5, rollbackAndScoping: true, appendInputOutput: true, duplicateAppendAtomic: true }))
} finally {
  globalThis.Date = RealDate
  connection?.closeDbConnection()
  if (db?.open) db.close()
  await rm(root, { recursive: true, force: true })
}

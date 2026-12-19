import assert from 'node:assert/strict'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createJiti } from 'jiti'
import Database from 'better-sqlite3'
import { createError } from 'h3'

if (!process.env.IMAGE_STUDIO_DB_PATH) throw new Error('An isolated database path is required')
const completedChecks = []
function recordCheck(message) { completedChecks.push(message); console.log(message) }
globalThis.createError = createError
const sqlite = new Database(process.env.IMAGE_STUDIO_DB_PATH)
const files = readdirSync('server/db/migrations').filter(file => file.endsWith('.sql')).sort()
const reviewMigration = files.findIndex(file => file.startsWith('0013_'))
for (const file of files.slice(0, reviewMigration)) sqlite.exec(readFileSync(`server/db/migrations/${file}`, 'utf8'))
const brief = JSON.stringify({ projectName: 'Review', goal: 'Review', conceptCount: 1, mediaChannels: ['Instagram'], aspectRatios: ['1:1'] })
sqlite.prepare('INSERT INTO studio_projects (id, slug, project_name, brief, created_at, updated_at) VALUES (?, ?, ?, ?, 1000, 1000)').run(1, 'review', 'Review', brief)
sqlite.prepare('INSERT INTO studio_projects (id, slug, project_name, brief, created_at, updated_at) VALUES (?, ?, ?, ?, 1000, 1000)').run(2, 'other', 'Other', brief)
for (const [id, project, key] of [[1, 1, 'concept'], [2, 2, 'foreign'], [3, 1, 'discarded']]) {
  sqlite.prepare('INSERT INTO studio_concepts (id, project_id, concept_key, title, subtitle, rationale, position, discarded_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 0, ?, 1000, 1000)').run(id, project, key, key, '', '', id === 3 ? 1000 : null)
  sqlite.prepare('INSERT INTO studio_concept_formats (id, concept_id, ratio, prompt_draft, active_variant_key, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 1000, 1000)').run(id, id, '1:1', 'prompt', 'image')
  sqlite.prepare('INSERT INTO studio_variants (id, format_id, variant_key, label, mode, prompt, image_url, thumbnail_url, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1000)').run(id, id, 'image', 'Preview', 'preview', 'prompt', '/uploads/generated/originals/existing.jpg', '/uploads/generated/thumbnails/existing.webp')
}
// Apply the actual generated upgrade over existing images, not just a fresh schema.
for (const file of files.slice(reviewMigration)) sqlite.exec(readFileSync(`server/db/migrations/${file}`, 'utf8'))
assert.equal(sqlite.prepare('SELECT count(*) AS n FROM studio_variants').get().n, 3)
assert.equal(sqlite.prepare('SELECT review_rating FROM studio_variants WHERE id = 1').get().review_rating, null)
assert.equal(sqlite.prepare('SELECT image_url FROM studio_variants WHERE id = 1').get().image_url, '/uploads/generated/originals/existing.jpg')
sqlite.close()

const jiti = createJiti(import.meta.url, { interopDefault: true })
const repository = jiti('../server/utils/studio/repository.ts')
const payload = { conceptId: 'concept', ratio: '1:1', variantId: 'image', rating: 'bad' }
assert.deepEqual(repository.reviewStudioVariant('review', payload), { rating: 'bad' })
let concept = repository.getStudioConceptById('review', 'concept')
assert.equal(concept.formats[0].variants[0].reviewRating, 'bad')
assert.equal(concept.formats[0].activeVariantId, 'image')
assert.equal(concept.approvedAt, null)
assert.throws(() => repository.reviewStudioVariant('other', payload))
assert.throws(() => repository.reviewStudioVariant('review', { ...payload, conceptId: 'foreign' }))
assert.throws(() => repository.reviewStudioVariant('review', { ...payload, conceptId: 'discarded' }))
assert.throws(() => repository.reviewStudioVariant('review', { ...payload, ratio: '9:16' }))
assert.throws(() => repository.reviewStudioVariant('review', { ...payload, variantId: 'missing' }))
concept = repository.addStudioConceptVariant('review', 'concept', '1:1', 'preview', 'prompt nuevo', {
  imageUrl: '/uploads/generated/originals/new.jpg', thumbnailUrl: '/uploads/generated/thumbnails/new.webp'
})
assert.equal(concept.formats[0].variants.find(item => item.id === 'image').reviewRating, 'bad')
assert.equal(concept.formats[0].variants.find(item => item.id !== 'image').reviewRating, null)
const generatedId = concept.formats[0].activeVariantId
repository.reviewStudioVariant('review', { ...payload, rating: null })
concept = repository.getStudioConceptById('review', 'concept')
assert.equal(concept.formats[0].variants.find(item => item.id === 'image').reviewRating, null)
assert.equal(concept.formats[0].activeVariantId, generatedId)
assert.equal(concept.formats[0].variants.find(item => item.id === 'image').reviewExcluded, false)
repository.reviewStudioVariant('review', { ...payload, rating: 'bad' })
concept = repository.addStudioConceptVariant('review', 'concept', '1:1', 'preview', 'prompt corregido', {
  imageUrl: '/uploads/generated/originals/corrected.jpg', thumbnailUrl: '/uploads/generated/thumbnails/corrected.webp'
}, '1K', 'image')
assert.equal(concept.formats[0].variants.find(item => item.id === 'image').reviewExcluded, false)
assert.equal(concept.formats[0].variants.find(item => item.id === 'image').reviewRating, 'bad')
assert.equal(concept.formats[0].variants[0].reviewExcluded, false)
assert.equal(concept.formats[0].variants[0].reviewRating, null)
assert.throws(() => repository.addStudioConceptVariant('review', 'concept', '1:1', 'preview', 'prompt', {
  imageUrl: '/uploads/generated/originals/rejected.jpg', thumbnailUrl: null
}, '1K', 'foreign-image'))
recordCheck('Review migration, persistence, project scoping, undo and regeneration: OK')

// Bulk cleanup must validate the entire confirmed selection before changing anything.
const bulkDb = new Database(process.env.IMAGE_STUDIO_DB_PATH)
bulkDb.prepare('INSERT INTO studio_projects (id, slug, project_name, brief, created_at, updated_at) VALUES (3, ?, ?, ?, 1000, 1000)').run('cleanup', 'Cleanup', brief)
const fixtures = [[10, 'bad-one', ['bad', 'bad']], [11, 'bad-two', ['bad']], [12, 'good', ['good']], [13, 'mixed', ['bad', 'good']], [14, 'pending', ['bad', null]], [15, 'empty', []]]
for (const [id, key, ratings] of fixtures) {
  bulkDb.prepare('INSERT INTO studio_concepts (id, project_id, concept_key, title, subtitle, rationale, position, created_at, updated_at) VALUES (?, 3, ?, ?, ?, ?, ?, 1000, 1000)').run(id, key, key, '', '', id)
  bulkDb.prepare('INSERT INTO studio_concept_formats (id, concept_id, ratio, prompt_draft, active_variant_key, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 1000, 1000)').run(id, id, '1:1', 'prompt', 'v0')
  for (const [index, rating] of ratings.entries()) {
    bulkDb.prepare('INSERT INTO studio_variants (format_id, variant_key, label, mode, prompt, image_url, review_rating, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 1000)').run(id, `v${index}`, 'Final', 'final', 'prompt', '/uploads/generated/existing.jpg', rating)
  }
}
const visible = () => bulkDb.prepare('SELECT count(*) AS n FROM studio_concepts WHERE project_id = 3 AND discarded_at IS NULL').get().n
for (const ids of [null, [], ['bad-one', 'bad-one'], [1]]) {
  assert.throws(() => repository.discardBadStudioConcepts('cleanup', ids), error => error.statusCode === 400)
}
for (const key of ['good', 'mixed', 'pending', 'empty', 'foreign', 'missing']) {
  assert.throws(() => repository.discardBadStudioConcepts('cleanup', ['bad-one', key]), error => error.statusCode === 409)
  assert.equal(visible(), 6, 'The complete operation must roll back on a non-bad or foreign concept')
}
// A newly generated, unreviewed historical version invalidates a stale confirmation.
bulkDb.prepare('UPDATE studio_variants SET review_rating = NULL WHERE format_id = 11').run()
assert.throws(() => repository.discardBadStudioConcepts('cleanup', ['bad-one', 'bad-two']), error => error.statusCode === 409)
assert.equal(visible(), 6)
bulkDb.prepare("UPDATE studio_variants SET review_rating = 'bad' WHERE format_id = 11").run()
const variantsBefore = bulkDb.prepare('SELECT count(*) AS n FROM studio_variants').get().n
assert.deepEqual(repository.discardBadStudioConcepts('cleanup', ['bad-one', 'bad-two']), ['bad-one', 'bad-two'])
assert.equal(visible(), 4)
assert.equal(bulkDb.prepare('SELECT count(*) AS n FROM studio_variants').get().n, variantsBefore, 'Images and historical versions are retained')
assert.deepEqual(repository.getStudioProjectBySlug('cleanup').concepts.map(item => item.id), ['good', 'mixed', 'pending', 'empty'])
assert.throws(() => repository.discardBadStudioConcepts('cleanup', ['bad-one']), error => error.statusCode === 409)
bulkDb.close()
recordCheck('Bulk cleanup validation, atomicity, stale reviews, project scoping and retained images: OK')

// Pauses belong to a campaign, independently of the concept used to create them.
const pauseDb = new Database(process.env.IMAGE_STUDIO_DB_PATH)
for (const [id, name] of [[101, 'Pause test Pop Art'], [102, 'Pause test Minimalismo']]) {
  pauseDb.prepare('INSERT INTO creative_styles (id, name, description, is_active, created_at, updated_at) VALUES (?, ?, ?, 1, 1000, 1000)').run(id, name, '')
}
function pauseConcept(id, creativeStyleId) {
  return {
    id, creativeStyleId, creativeStyleName: creativeStyleId === 101 ? 'Pause test Pop Art' : 'Pause test Minimalismo',
    title: id, subtitle: 'Subtítulo', rationale: 'Justificación', selectedRatio: '1:1', approvedAt: null,
    formats: [{ ratio: '1:1', isPreviewSource: false, promptDraft: 'prompt', generationError: null, activeVariantId: 'image',
      variants: [{ id: 'image', label: 'Final', mode: 'final', prompt: 'prompt', imageUrl: '/uploads/generated/existing.jpg',
        thumbnailUrl: '/uploads/generated/existing.webp', reviewRating: 'bad', createdAt: '2026-12-11T00:00:00Z' }] }]
  }
}
repository.appendStudioConcepts('cleanup', [pauseConcept('individual-pause', 101), pauseConcept('bulk-pause', 101), pauseConcept('bulk-with-good-style', 102)])
for (const conceptId of ['individual-pause', 'bulk-pause', 'bulk-with-good-style']) {
  repository.reviewStudioVariant('cleanup', { conceptId, ratio: '1:1', variantId: 'image', rating: 'bad' })
}
let project = repository.getStudioProjectBySlug('cleanup')
repository.updateStudioProjectBrief('cleanup', { ...project.brief, creativeStyleId: 101 })
project = repository.updateStudioProjectCreativeStylePause('cleanup', { creativeStyleId: 101, paused: true })
assert.equal(project.brief.creativeStyleId, null, 'Pausing the pinned style clears the generation selection')
assert.deepEqual(project.pausedCreativeStyles, [{ id: 101, name: 'Pause test Pop Art' }])
assert.deepEqual(repository.getStudioProjectBySlug('other').pausedCreativeStyles, [])
repository.updateStudioProjectCreativeStylePause('cleanup', { creativeStyleId: 101, paused: true })
assert.equal(repository.getStudioProjectBySlug('cleanup').pausedCreativeStyles.length, 1, 'Pausing twice is idempotent')
assert.throws(() => repository.updateStudioProjectBrief('cleanup', { ...project.brief, creativeStyleId: 101 }), error => error.statusCode === 409)
for (const payload of [null, {}, { creativeStyleId: -1, paused: true }, { creativeStyleId: 101, paused: 'yes' }]) {
  assert.throws(() => repository.updateStudioProjectCreativeStylePause('cleanup', payload), error => error.statusCode === 400)
}
assert.throws(() => repository.updateStudioProjectCreativeStylePause('cleanup', { creativeStyleId: 999999, paused: true }), error => error.statusCode === 404)
repository.discardStudioConcept('cleanup', 'individual-pause')
assert.equal(repository.getStudioProjectBySlug('cleanup').pausedCreativeStyles[0].id, 101)
const client = jiti('../server/db/client.ts')
client.resetDbConnection()
assert.equal(repository.getStudioProjectBySlug('cleanup').pausedCreativeStyles[0].id, 101, 'Pause survives a new database connection')
repository.updateStudioProjectCreativeStylePause('cleanup', { creativeStyleId: 101, paused: false })
assert.deepEqual(repository.getStudioProjectBySlug('cleanup').pausedCreativeStyles, [])
assert.throws(() => repository.discardBadStudioConcepts('cleanup', ['bulk-pause'], [102]), error => error.statusCode === 409)
assert(repository.getStudioProjectBySlug('cleanup').concepts.some(item => item.id === 'bulk-pause'))
assert.deepEqual(repository.getStudioProjectBySlug('cleanup').pausedCreativeStyles, [], 'Rejected cleanup does not pause styles')
repository.reviewStudioVariant('cleanup', { conceptId: 'bulk-pause', ratio: '1:1', variantId: 'image', rating: 'good' })
assert.throws(() => repository.discardBadStudioConcepts('cleanup', ['bulk-pause', 'bulk-with-good-style'], [101, 102]), error => error.statusCode === 409)
assert.deepEqual(repository.getStudioProjectBySlug('cleanup').pausedCreativeStyles, [], 'Stale review rolls back both pauses and deletion')
repository.reviewStudioVariant('cleanup', { conceptId: 'bulk-pause', ratio: '1:1', variantId: 'image', rating: 'bad' })
repository.discardBadStudioConcepts('cleanup', ['bulk-pause', 'bulk-with-good-style'], [101])
project = repository.getStudioProjectBySlug('cleanup')
assert.deepEqual(project.pausedCreativeStyles.map(style => style.id), [101], 'Only explicitly selected styles are paused')
assert(!project.concepts.some(item => ['bulk-pause', 'bulk-with-good-style'].includes(item.id)))
assert.deepEqual(repository.getStudioProjectBySlug('other').pausedCreativeStyles, [])
const emptyProject = await repository.createStudioProject({ ...project.brief, projectName: 'All discarded' })
repository.appendStudioConcepts(emptyProject.slug, [pauseConcept('last', 101)])
repository.reviewStudioVariant(emptyProject.slug, { conceptId: 'last', ratio: '1:1', variantId: 'image', rating: 'bad' })
repository.discardBadStudioConcepts(emptyProject.slug, ['last'], [101])
const reloaded = repository.getStudioProjectBySlug(emptyProject.slug)
assert.equal(reloaded.hasGeneratedConcepts, true)
assert.equal(reloaded.concepts.length, 0)
assert.equal(reloaded.pausedCreativeStyles[0].id, 101)
pauseDb.close()
recordCheck('Campaign style pauses: persistence, isolation, individual deletion, pinned styles and atomic cleanup: OK')

const batch = await repository.createStudioProject({ ...project.brief, projectName: 'Batch' })
const first = pauseConcept('first', 101)
const second = pauseConcept('second', 102)
first.formats.push({ ...first.formats[0], ratio: '9:16' })
const appended = repository.appendStudioConcepts(batch.slug, [second, first])
assert.deepEqual(appended.map(item => item.id), ['second', 'first'])
assert.throws(() => repository.appendStudioConcepts(batch.slug, [pauseConcept('rollback', 102), first]))
assert.deepEqual(repository.getStudioProjectBySlug(batch.slug).concepts.map(item => item.id), ['second', 'first'])
repository.reviewStudioVariant(batch.slug, { ...payload, conceptId: 'first', rating: 'good' })
repository.markStudioConceptFormatGenerationFailed(batch.slug, 'first', '1:1', 'failed', 'error')
const edited = repository.updateStudioConceptFormatPrompt(batch.slug, 'first', '1:1', 'edit')
assert.equal(edited.formats[0].generationError, 'error')
const generated = repository.saveStudioConceptGeneratedVariants(batch.slug, 'first', [
  { ratio: '1:1', promptDraft: 'new', image: { imageUrl: '/uploads/generated/x.png', thumbnailUrl: '/uploads/generated/y.webp', imageWidth: 1200 }, generationError: null },
  { ratio: '9:16', promptDraft: 'failed', image: null, generationError: 'error' }
], '2K')
assert.ok(generated.approvedAt)
assert.equal(generated.formats[0].activeVariantId, 'first-1:1-final-2')
assert.equal(generated.formats[0].variants.find(item => item.id === 'first-1:1-final-2').imageWidth, 1200)
assert.equal(generated.formats[1].generationError, 'error')
const replaced = repository.saveStudioConcepts(batch.slug, [{ ...first, formats: first.formats.slice(0, 1) }])
assert.deepEqual(replaced.concepts.map(item => item.id), ['first'])
assert.equal(replaced.concepts[0].formats.length, 1)
assert.equal(replaced.concepts[0].formats[0].variants.find(item => item.id === 'image').reviewRating, 'good')
assert.deepEqual(repository.saveStudioConcepts(batch.slug, []).concepts, [])
assert.equal(repository.getStudioProjectBySlug('other').concepts.length, 1)
recordCheck('Append ordering, rollback, generation, replacement, reviews and isolation: OK')

// Exercise the actual generation prompt and response validation without network calls.
const settings = jiti('../server/utils/settings.ts')
settings.saveAppSettings({ ...settings.getDefaultSettings(), geminiApiKey: 'isolated-test-key' })
const originalFetch = globalThis.fetch
let requests = 0
let prompt = ''
let generatedStyleId = 102
globalThis.fetch = async (_url, options) => {
  requests++
  const request = JSON.parse(options.body)
  prompt = request.contents.flatMap(content => content.parts.map(part => part.text || '')).join(' ')
  const text = JSON.stringify([{ creativeStyleId: generatedStyleId, creativeStyleName: generatedStyleId === 101 ? 'Pause test Pop Art' : 'Pause test Minimalismo',
    title: 'Concepto', subtitle: 'Subtítulo', rationale: 'Justificación', variantPrompts: { '1:1': 'prompt' } }])
  return new Response(JSON.stringify({ candidates: [{ content: { role: 'model', parts: [{ text }] }, finishReason: 'STOP' }] }), {
    status: 200, headers: { 'content-type': 'application/json' }
  })
}
try {
  const { generateConceptSeeds } = jiti('../server/utils/gemini.ts')
  const generationBrief = { ...project.brief, creativeStyleId: null }
  const seeds = await generateConceptSeeds(generationBrief, [101])
  assert.equal(seeds[0].creativeStyleId, 102)
  assert(!prompt.includes('Pause test Pop Art'), 'Paused styles are not sent to Gemini')
  assert(prompt.includes('Pause test Minimalismo'))
  const allowedCalls = requests
  await assert.rejects(() => generateConceptSeeds({ ...generationBrief, creativeStyleId: 101 }, [101]), error => error.statusCode === 409)
  const styles = jiti('../server/utils/creative-styles.ts').getActiveCreativeStyles()
  await assert.rejects(() => generateConceptSeeds(generationBrief, styles.map(style => style.id)), error => error.statusCode === 409)
  await assert.rejects(() => generateConceptSeeds({ ...generationBrief, styleGuideId: 999999 }, styles.map(style => style.id)), error => error.statusCode === 409)
  await assert.rejects(() => generateConceptSeeds({ ...generationBrief, styleGuideId: null, styleGuideIds: [999999] }, styles.map(style => style.id)), error => error.statusCode === 409)
  assert.equal(requests, allowedCalls, 'Unavailable styles are rejected before requesting paid generation')
  generatedStyleId = 101
  await assert.rejects(() => generateConceptSeeds(generationBrief, [101]), error => error.statusCode === 502)
  recordCheck('Campaign generation: filtered prompt, paused model output and no-style validation without API calls: OK')
} finally {
  globalThis.fetch = originalFetch
}
if (process.env.TEST_RESULT_PATH) writeFileSync(process.env.TEST_RESULT_PATH, completedChecks.join('\n'))

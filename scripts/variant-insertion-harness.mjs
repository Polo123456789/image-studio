import assert from 'node:assert/strict'
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { createJiti } from 'jiti'
import Database from 'better-sqlite3'

const RealDate = Date
globalThis.Date = class extends RealDate { constructor(...args) { super(...(args.length ? args : ['2026-12-10T12:00:00.000Z'])) } }
globalThis.createError = input => Object.assign(new Error(input.statusMessage), input)

if (!process.env.IMAGE_STUDIO_DB_PATH) throw new Error('An isolated database path is required')
const sqlite = new Database(process.env.IMAGE_STUDIO_DB_PATH)
for (const file of readdirSync('server/db/migrations').filter(file => file.endsWith('.sql')).sort()) {
  sqlite.exec(readFileSync(`server/db/migrations/${file}`, 'utf8'))
}
sqlite.prepare("INSERT INTO studio_projects (id, slug, project_name, brief, created_at, updated_at) VALUES (1, 'fixture', 'Fixture', '{}', 1000, 1000)").run()
sqlite.prepare('UPDATE studio_projects SET brief = ?').run(JSON.stringify({ projectName: 'Fixture', goal: 'Goal', conceptCount: 1, mediaChannels: ['Web'], aspectRatios: ['1:1'] }))
const jiti = createJiti(import.meta.url, { interopDefault: true })
const persistence = jiti('../tests/fixtures/normalized/server/utils/studio/persistence.ts')
const repository = jiti('../tests/fixtures/normalized/server/utils/studio/repository.ts')
const client = jiti('../tests/fixtures/normalized/server/db/client.ts')
const schema = jiti('../tests/fixtures/normalized/server/db/schema.ts')
const variant = {
  id: 'original', label: 'Original', mode: 'preview', prompt: '', imageUrl: '', thumbnailUrl: null,
  createdAt: '2026-01-02T03:04:05.000Z', reviewRating: 'bad', reviewExcluded: true
}
const concept = {
  id: 'concept', title: 'Concepto', subtitle: '', rationale: '', selectedRatio: '1:1', approvedAt: null,
  formats: [
    { ratio: '1:1', isPreviewSource: true, promptDraft: '', generationError: null, activeVariantId: 'original', variants: [variant] },
    { ratio: '9:16', isPreviewSource: false, promptDraft: '', generationError: null, activeVariantId: null, variants: [] }
  ]
}
const rows = () => sqlite.prepare('SELECT * FROM studio_variants ORDER BY id').all()
const conceptRow = () => client.db.select().from(schema.studioConcepts).all().find(row => row.conceptKey === 'concept')
const formats = () => client.db.select().from(schema.studioConceptFormats).all().filter(row => row.conceptId === conceptRow().id)
const format = () => formats().find(row => row.ratio === '1:1')

persistence.replaceProjectConcepts(1, [concept])
let inserted = rows()[0]
assert.equal(inserted.review_rating, null)
assert.equal(inserted.review_excluded, 0)
assert.equal(inserted.created_at, Date.parse(variant.createdAt) / 1000)
for (const field of ['image_mime_type', 'image_file_size', 'image_width', 'image_height', 'image_hash', 'thumbnail_url']) assert.equal(inserted[field], null)
assert.equal(inserted.image_url, '')
sqlite.prepare("UPDATE studio_variants SET review_rating = 'bad', review_excluded = 1, created_at = 1000").run()
persistence.replaceProjectConcepts(1, [{ ...concept, formats: concept.formats.map(item => ({ ...item, variants: item.variants.map(v => ({
  ...v, imageFileSize: 0, imageWidth: 0, imageHeight: 0, imageHash: '', thumbnailUrl: '', createdAt: '2030-01-01T00:00:00.000Z', reviewRating: 'good', reviewExcluded: false
})) })) }])
inserted = rows()[0]
assert.equal(inserted.created_at, 1000)
assert.equal(inserted.review_rating, 'bad')
assert.equal(inserted.review_excluded, 1)
assert.equal(inserted.image_file_size, 0)
assert.equal(inserted.thumbnail_url, '')
assert.equal(inserted.image_hash, '')

persistence.appendProjectConcepts(1, [{ ...concept, id: 'appended' }])
assert.equal(rows().length, 2)
assert.equal(rows()[1].review_rating, null)
assert.equal(rows()[1].review_excluded, 0)
const image = { imageUrl: '/fixture.png', thumbnailUrl: null, imageMimeType: 'image/png', imageFileSize: 0, imageWidth: 40, imageHeight: 30, imageHash: '' }
repository.addStudioConceptVariant('fixture', 'concept', '1:1', 'final', 'Final', image, '4K')
const generated = rows().at(-1)
assert.equal(generated.image_url, image.imageUrl)
assert.equal(generated.image_mime_type, 'image/png')
assert.equal(generated.image_file_size, 0)
assert.equal(generated.review_rating, null)
assert.equal(generated.review_excluded, 0)
assert.equal(generated.label, '1:1 final 4K')
assert.equal(format().activeVariantKey, generated.variant_key)
assert.ok(conceptRow().approvedAt)
const approvedAt = conceptRow().approvedAt.getTime()
const beforeBulk = rows().length
persistence.persistGeneratedFormats(1, conceptRow(), formats().map(row => ({
  formatRow: row, ratio: row.ratio, promptDraft: 'Bulk', image: row.ratio === '1:1' ? image : null,
  generationError: row.ratio === '9:16' ? 'Fixture error' : null
})), '2K', 'preview')
assert.equal(rows().length, beforeBulk + 1)
assert.equal(rows().at(-1).mode, 'preview')
assert.equal(rows().at(-1).review_rating, null)
assert.equal(rows().at(-1).review_excluded, 0)
assert.equal(conceptRow().approvedAt.getTime(), approvedAt)
assert.equal(formats().find(row => row.ratio === '9:16').generationError, 'Fixture error')
const snapshot = JSON.stringify({ variants: rows(), formats: formats() })
assert.throws(() => persistence.persistGeneratedFormats(1, conceptRow(), formats().map(row => ({
  formatRow: row, ratio: row.ratio, promptDraft: 'Must roll back', image: row.ratio === '1:1' ? image : { ...image, imageUrl: undefined }, generationError: null
})), '2K'))
assert.equal(JSON.stringify({ variants: rows(), formats: formats() }), snapshot)
for (const [mode, resolution] of [['preview', undefined], ['preview', ''], ['final', undefined], ['final', ''], ['preview', '2K']]) {
  const count = rows().length
  const result = repository.addStudioConceptVariant('fixture', 'concept', '1:1', mode, 'Retry', image, resolution)
  assert.equal(rows().length, count + 1)
  const next = rows().at(-1)
  assert.equal(next.label, mode === 'final' ? `1:1 final ${resolution || '1K rapido'}` : `Preview${resolution ? ` ${resolution}` : ''} 1:1 v${count}`)
  assert.equal(result.formats[0].activeVariantId, next.variant_key)
  assert.equal(conceptRow().approvedAt.getTime(), approvedAt)
  assert.equal(next.review_rating, null)
  assert.equal(next.review_excluded, 0)
}
const trace = Object.fromEntries(['studio_projects', 'studio_concepts', 'studio_concept_formats', 'studio_variants'].map(table => [table, sqlite.prepare(`SELECT * FROM ${table} ORDER BY id`).all()]))
if (process.env.TEST_RESULT_PATH) writeFileSync(process.env.TEST_RESULT_PATH, JSON.stringify(trace, null, 2))
client.closeDbConnection()
sqlite.close()
console.log('Variant insertion, omitted defaults, nulls/zeros, conflict retention, single/bulk generation and rollback: OK')

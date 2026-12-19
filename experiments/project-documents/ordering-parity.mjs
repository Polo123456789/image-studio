import assert from 'node:assert/strict'
import { execFile, execFileSync } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Database from 'better-sqlite3'
import { createJiti } from 'jiti'
import { createError } from 'h3'
globalThis.createError = createError
const RealDate = Date
globalThis.Date = class extends RealDate { constructor(...args) { super(...(args.length ? args : ['2026-12-06T12:00:00.000Z'])) } }
const jiti = createJiti(import.meta.url)
const { createProjectDocumentStore } = jiti('./store.ts')
const { createDocumentVariantActions } = jiti('./variants.ts')
const { createDocumentBulkActions } = jiti('./bulk.ts')
const image = { imageUrl: '/uploads/generated/concurrent.png', thumbnailUrl: '/uploads/generated/concurrent.webp', imageMimeType: 'image/png', imageFileSize: 42, imageWidth: 3, imageHeight: 2, imageHash: 'fixture' }
if (process.argv[2] === 'worker') {
  const db = new Database(process.argv[3])
  const actions = createDocumentBulkActions(createProjectDocumentStore(db))
  for (let i = 0; i < 10; i++) actions.generate(process.argv[4], 'same-id', [{ ratio: '1:1', promptDraft: 'Concurrent', image, generationError: null }], '4K')
  db.close()
} else {
  const root = await mkdtemp(join(tmpdir(), 'document-global-order-'))
  process.env.IMAGE_STUDIO_DB_PATH = join(root, 'normalized.db')
  let db, restored, connection
  try {
    execFileSync('node', ['node_modules/drizzle-kit/bin.cjs', 'migrate'], { env: process.env, stdio: 'pipe' })
    const old = jiti('../../tests/fixtures/normalized/server/utils/studio/repository.ts')
    const oldLibrary = jiti('../../tests/fixtures/library-before.ts')
    connection = jiti('../../tests/fixtures/normalized/server/db/client.ts')
    const { createDocumentLibrary } = jiti('./library.ts')
    const filename = join(root, 'documents.db')
    db = new Database(filename)
    let store = createProjectDocumentStore(db)
    const projects = []
    for (const projectName of ['Alpha', 'Beta']) {
      const brief = { projectName, goal: 'Goal', conceptCount: 1, mediaChannels: ['Web'], aspectRatios: ['1:1'], brand: '', brandId: null }
      const project = await old.createStudioProject(brief)
      const concepts = [{ id: 'same-id', title: 'Concept', subtitle: 'Subtitle', rationale: 'Reason', selectedRatio: '1:1', approvedAt: null,
        formats: [{ ratio: '1:1', promptDraft: 'Draft', isPreviewSource: false, generationError: null, variants: [], activeVariantId: null }] }]
      old.saveStudioConcepts(project.slug, concepts)
      const doc = store.create(brief)
      store.save(doc.project.slug, 1, brief, concepts)
      projects.push(project.slug)
    }
    const beforeFailure = store.get(projects[0])
    assert.throws(() => store.mutate(projects[0], project => {
      const circular = {}; circular.self = circular
      const variant = { id: 'rollback', label: 'Rollback', mode: 'final', prompt: 'Fixture', ...image, createdAt: new Date().toISOString(), circular }
      project.concepts[0].formats[0].variants.push(variant)
    }), /circular/i)
    assert.deepEqual(store.get(projects[0]), beforeFailure)
    assert.equal(db.prepare('SELECT count(*) AS n FROM document_variant_order').get().n, 0)
    await Promise.all([projects[0], projects[1], projects[0]].map(slug => promisify(execFile)(process.execPath, [new URL(import.meta.url).pathname, 'worker', filename, slug])))
    const order = db.prepare('SELECT * FROM document_variant_order ORDER BY ordinal').all()
    assert.equal(order.length, 30)
    assert.equal(new Set(order.map(row => row.ordinal)).size, 30)
    // Replay the observed committed order through the actual normalized repository.
    for (const row of order) old.addStudioConceptVariant(row.project_slug, row.concept_id, row.ratio, 'final', 'Concurrent', image, '4K')
    const normalize = data => ({ ...data, images: data.images.map(({ id, ...rest }) => rest) })
    const compare = library => {
      for (const query of [{}, { pageSize: 1 }, { page: 2, pageSize: 1 }, { sort: 'versions' }, { folder: projects[0] }]) {
        assert.deepEqual(normalize(library.get(query)), normalize(oldLibrary.getLibraryData(query)))
      }
    }
    compare(createDocumentLibrary(store))
    const actions = createDocumentVariantActions(store)
    for (const variant of store.get(projects[0]).project.concepts[0].formats[0].variants) {
      const payload = { conceptId: 'same-id', ratio: '1:1', variantId: variant.id, rating: 'bad' }
      old.reviewStudioVariant(projects[0], payload)
      actions.review(projects[0], payload)
    }
    old.discardBadStudioConcepts(projects[0], ['same-id'])
    createDocumentBulkActions(store).discardBad(projects[0], ['same-id'])
    compare(createDocumentLibrary(store))
    assert.equal(store.get(projects[0]).archivedConcepts[0].formats[0].variants.length, 20)
    const snapshot = join(root, 'snapshot.db')
    await db.backup(snapshot)
    db.close()
    restored = new Database(snapshot)
    store = createProjectDocumentStore(restored)
    compare(createDocumentLibrary(store))
    createDocumentBulkActions(store).generate(projects[1], 'same-id', [{ ratio: '1:1', promptDraft: 'Concurrent', image, generationError: null }], '4K')
    old.addStudioConceptVariant(projects[1], 'same-id', '1:1', 'final', 'Concurrent', image, '4K')
    compare(createDocumentLibrary(store))
    assert.equal(restored.prepare('SELECT max(ordinal) AS value FROM document_variant_order').get().value, 31)
    console.log(JSON.stringify({ workers: 3, concurrentWrites: 30, uniqueOrdinals: 30, normalizedReplay: true, discardedHistory: 20, snapshotOrderPreserved: true, continuedOrdinal: 31 }))
  } finally {
    connection?.closeDbConnection()
    for (const handle of [restored, db]) if (handle?.open) handle.close()
    await rm(root, { recursive: true, force: true })
  }
}

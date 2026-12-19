import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Database from 'better-sqlite3'
import { createJiti } from 'jiti'

Object.assign(globalThis, { createError: input => Object.assign(new Error(input.statusMessage), input) })
const { createProjectDocumentStore } = createJiti(import.meta.url)('./store.ts')
if (process.argv[2] === 'worker') {
  const db = new Database(process.argv[3])
  const store = createProjectDocumentStore(db)
  for (let i = 0; i < 20; i++) store.mutate(process.argv[4], project => {
    project.brief.additionalContext = String(Number(project.brief.additionalContext) + 1)
  })
  db.close()
} else {
  const root = await mkdtemp(join(tmpdir(), 'studio-document-prototype-'))
  const filename = join(root, 'projects.db'), snapshot = join(root, 'snapshot.db')
  let first, second, restored
  try {
    first = new Database(filename)
    const store = createProjectDocumentStore(first)
    const brief = { projectName: 'Mi proyecto', goal: 'Goal', brand: 'Fixture', brandId: null,
      briefMode: 'guided', audienceAction: '', keyMessage: '', additionalContext: '0',
      conceptCount: 1, mediaChannels: ['Web'], aspectRatios: ['1:1'], resolution: '1K' }
    const created = store.create(brief), slug = created.project.slug
    assert.equal(created.revision, 1)
    assert.equal(slug, 'mi-proyecto')
    assert.equal(store.create(brief).project.slug, 'mi-proyecto-2')
    first.close()
    first = new Database(filename)
    const reopened = createProjectDocumentStore(first)
    assert.deepEqual(reopened.get(slug), created)
    const concepts = [{ id: 'c1', title: 'Concept', subtitle: 'Subtitle', rationale: 'Reason', selectedRatio: '1:1', approvedAt: null,
      formats: [{ ratio: '1:1', isPreviewSource: false, promptDraft: 'Fixture', generationError: null, variants: [], activeVariantId: null }] }]
    const saved = reopened.save(slug, 1, { ...brief, keyMessage: 'Saved' }, concepts)
    assert.equal(saved.revision, 2)
    assert.equal(saved.project.concepts[0].title, 'Concept')
    assert.throws(() => reopened.save(slug, 1, brief, []), error => error.statusCode === 409)
    assert.deepEqual(reopened.get(slug), saved)
    assert.throws(() => reopened.mutate(slug, project => { project.brief.goal = ''; }), /objetivo/)
    assert.deepEqual(reopened.get(slug), saved)
    assert.throws(() => reopened.mutate(slug, () => { throw new Error('rollback fixture') }), /rollback fixture/)
    assert.deepEqual(reopened.get(slug), saved)
    assert.throws(() => reopened.mutate(slug, async () => {}), /synchronous/)
    assert.deepEqual(reopened.get(slug), saved)
    assert.throws(() => reopened.get('missing'), error => error.statusCode === 404)
    second = new Database(filename)
    const other = createProjectDocumentStore(second)
    const oldRevision = other.get(slug).revision
    reopened.mutate(slug, project => { project.brief.keyMessage = 'Client A' })
    assert.throws(() => other.save(slug, oldRevision, brief, concepts), error => error.statusCode === 409)
    other.mutate(slug, project => { project.brief.goal = 'Client B' })
    assert.equal(reopened.get(slug).project.brief.keyMessage, 'Client A')
    assert.equal(reopened.get(slug).project.brief.goal, 'Client B')
    const started = performance.now()
    await Promise.all([1, 2].map(() => promisify(execFile)(process.execPath, [new URL(import.meta.url).pathname, 'worker', filename, slug])))
    const elapsed = performance.now() - started
    const latest = reopened.get(slug)
    assert.equal(latest.project.brief.additionalContext, '40')
    assert.equal(latest.revision, 44)
    assert.equal(first.pragma('integrity_check', { simple: true }), 'ok')
    await first.backup(snapshot)
    restored = new Database(snapshot)
    assert.deepEqual(createProjectDocumentStore(restored).get(slug), latest)
    const largeStarted = performance.now()
    const large = reopened.create({ ...brief, projectName: 'Large fixture', additionalContext: 'x'.repeat(1024 * 1024) })
    reopened.save(large.project.slug, large.revision, large.project.brief, concepts)
    assert.equal(reopened.get(large.project.slug).project.brief.additionalContext.length, 1024 * 1024)
    const largeDocumentMs = performance.now() - largeStarted
    console.log(JSON.stringify({ persistentReopen: true, savedConcepts: true, rollback: true, staleWriteRejected: true,
      concurrentWorkers: 2, concurrentMutations: 40, finalRevision: latest.revision, elapsedMs: elapsed,
      sqliteSnapshotRoundTrip: true, documentBytes: Buffer.byteLength(JSON.stringify(latest.project)), largeDocumentBytes: 1024 * 1024, largeDocumentMs }))
  } finally {
    for (const db of [restored, second, first]) if (db?.open) db.close()
    await rm(root, { recursive: true, force: true })
  }
}

import { expect, test } from 'bun:test'
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'

test('document prototype persists, rolls back, rejects stale saves and serializes real concurrent writers', () => {
  const output = execFileSync('node', [resolve('experiments/project-documents/harness.mjs')], { encoding: 'utf8', timeout: 20000 })
  expect(JSON.parse(output)).toMatchObject({ persistentReopen: true, savedConcepts: true, rollback: true,
    staleWriteRejected: true, concurrentWorkers: 2, concurrentMutations: 40, finalRevision: 44, sqliteSnapshotRoundTrip: true })
})

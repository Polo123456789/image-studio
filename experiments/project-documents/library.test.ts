import { expect, test } from 'bun:test'
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
test('document library and batches match real normalized SQLite fixtures', () => {
  const output = execFileSync('node', [resolve('experiments/project-documents/library-parity.mjs')], { encoding: 'utf8', timeout: 20000 })
  expect(JSON.parse(output)).toMatchObject({ queries: 17, details: 46, batchCases: 7, stableScopedIds: true, archivedHistoryPreserved: true, rollback: true, fullLibraryCompared: true, sameTimestampWriteOrderGap: false, tiePaginationCases: 4, orderSnapshotRoundTrip: true })
})

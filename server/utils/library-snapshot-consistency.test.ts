import { expect, test } from 'bun:test'
import { execFileSync } from 'node:child_process'

test('library request holds one SQLite snapshot across a concurrent delete/reinsert and releases failed reads', () => {
  const result = JSON.parse(execFileSync('node', ['scripts/library-snapshot-consistency.mjs'], { encoding: 'utf8', timeout: 20000 }))
  expect(result).toMatchObject({ concurrentSnapshot: true, reinsertedIdentity: true, specialKeys: true,
    failedReadReleased: true, noRequestCache: true, unoptimizedParity: true })
})

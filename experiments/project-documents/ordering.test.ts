import { expect, test } from 'bun:test'
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
test('global order survives concurrent writers, discards, pagination and snapshot restoration', () => {
  const output = execFileSync('node', [resolve('experiments/project-documents/ordering-parity.mjs')], { encoding: 'utf8', timeout: 20000 })
  expect(JSON.parse(output)).toMatchObject({ workers: 3, concurrentWrites: 30, uniqueOrdinals: 30, normalizedReplay: true, discardedHistory: 20, snapshotOrderPreserved: true, continuedOrdinal: 31 })
})

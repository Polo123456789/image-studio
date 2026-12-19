import { expect, test } from 'bun:test'
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'

test('document variant actions match the current real SQLite repository', () => {
  const output = execFileSync('node', [resolve('experiments/project-documents/parity.mjs')], { encoding: 'utf8', timeout: 20000 })
  expect(JSON.parse(output)).toMatchObject({ total: 18, normalizedSqliteCompared: true, historyLength: 5, rollbackAndScoping: true, appendInputOutput: true, duplicateAppendAtomic: true })
})

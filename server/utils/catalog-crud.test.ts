import { expect, test } from 'bun:test'
import { execFileSync } from 'node:child_process'

test('public catalog CRUD preserves native SQLite records, IDs, errors, scopes and failed writes', () => {
  const result = JSON.parse(execFileSync('node', ['scripts/catalog-crud-parity.mjs'], { encoding: 'utf8', timeout: 30000 }))
  expect(result).toMatchObject({ nativeSQLite: true, resultsAndRows: true, validationOrder: true,
    scopedDuplicates: true, identifiers: true, defaultsAndPositions: true, writeFailures: true,
    deleteRollback: true, providerCalls: 0 })
  expect(result.publicCases).toBeGreaterThan(45)
})

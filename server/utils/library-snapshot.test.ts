import { expect, test } from 'bun:test'
import { execFileSync } from 'node:child_process'

test('library snapshot preserves SQLite ordering, filters, IDs and errors for 5000 versions', () => {
  const result = JSON.parse(execFileSync('node', ['scripts/library-snapshot-harness.mjs'], { encoding: 'utf8', timeout: 20000 }))
  expect(result).toMatchObject({ queries: 17, details: 3, errors: 3, variants: 5000, unicodeBinaryOrder: true })
})

import { expect, test } from 'bun:test'
import { spawnSync } from 'node:child_process'

test('public catalog page setups preserve drafts, watchers, requests and arrival-order responses', () => {
  const result = spawnSync(process.execPath, ['scripts/catalog-page-parity.mjs'], { encoding: 'utf8' })
  expect(result.stderr).toBe('')
  expect(result.status).toBe(0)
  expect(JSON.parse(result.stdout)).toMatchObject({ cases: 28, fullPublicSetup: true, reversedResponses: true })
}, 30000)

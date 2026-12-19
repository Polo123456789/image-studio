import { expect, test } from 'bun:test'
import { spawnSync } from 'node:child_process'

test('public file flow setups retain preview lifetimes, payload bytes, errors and late responses', () => {
  const result = spawnSync(process.execPath, ['scripts/file-flow-parity.mjs'], { encoding: 'utf8' })
  expect(result.stderr).toBe('')
  expect(result.status).toBe(0)
  expect(JSON.parse(result.stdout)).toMatchObject({ cases: 26, previewLifetime: true, lateAndOverlappingResponses: true })
}, 30000)

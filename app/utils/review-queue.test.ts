import { expect, test } from 'bun:test'
import { spawnSync } from 'node:child_process'

test('review queue keeps keyboard guards, focus, image reset and dialog lifecycle', () => {
  const result = spawnSync(process.execPath, ['scripts/review-queue-parity.mjs'], { encoding: 'utf8' })
  expect(result.stderr).toBe('')
  expect(result.status).toBe(0)
  expect(JSON.parse(result.stdout)).toMatchObject({ cases: 24, keyboardGuards: true, focusAndImageReset: true })
}, 30000)

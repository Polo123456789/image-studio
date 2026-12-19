import { expect, test } from 'bun:test'
import { spawnSync } from 'node:child_process'

test('reverse panels retain native bindings, handler arguments, draft coercion and mobile state', () => {
  const result = spawnSync(process.execPath, ['scripts/reverse-session-parity.mjs'], { encoding: 'utf8' })
  expect(result.stderr).toBe('')
  expect(result.status).toBe(0)
  expect(JSON.parse(result.stdout)).toMatchObject({ actualTemplateExpressions: true, domBindings: true, numberToString: true, mobileWatcher: true })
}, 30000)

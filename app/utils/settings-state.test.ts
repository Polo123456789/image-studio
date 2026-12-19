import { expect, test } from 'bun:test'
import { execFileSync } from 'node:child_process'

test('public Settings setup preserves drafts, mobile partial saves, refresh, errors and hidden keys', () => {
  const result = JSON.parse(execFileSync('node', ['scripts/settings-state-parity.mjs'], { encoding: 'utf8', timeout: 20000 }))
  expect(result).toMatchObject({ settingsCases: 14, desktopAndMobile: true, partialSave: true,
    unsavedSibling: true, duplicateSaveGuard: true, errors: true, refreshWhileSaving: true,
    nullRetainsSnapshot: true, keyCleared: true, providerCalls: 0 })
})

import { expect, test } from 'bun:test'
import { execFileSync } from 'node:child_process'

test('native Settings upsert preserves whitelisted fields, key masking, timestamps and rollback', () => {
  const result = JSON.parse(execFileSync('node', ['scripts/settings-server-parity.mjs'], { encoding: 'utf8', timeout: 30000 }))
  expect(result).toMatchObject({ nativeSettingsCases: 12, publicKeyMasked: true, blankKeyRetained: true,
    validation: true, creationTimestamp: true, failedWritesAtomic: true, providerCalls: 0 })
})

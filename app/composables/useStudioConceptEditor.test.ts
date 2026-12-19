import { expect, test } from 'bun:test'
import { execFileSync } from 'node:child_process'

test('public editor generation matches baseline through failures, retry, queues, overlap and stale responses', () => {
  const result = JSON.parse(execFileSync('node', ['scripts/editor-generation-parity.mjs'], { encoding: 'utf8', timeout: 20000 }))
  expect(result).toMatchObject({ publicEditorCases: 16, happy: true, failures: true, partial: true,
    retry: true, staleResponses: true, sameConceptBlocked: true, queueOrder: true, overlap: true,
    promptGuard: true, notifications: true, providerCalls: 0 })
})

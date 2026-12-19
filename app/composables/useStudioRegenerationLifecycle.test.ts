import { expect, test } from 'bun:test'
import { execFileSync } from 'node:child_process'

test('public editor and review preserve regeneration, retry identity, queues and review-before-provider ordering', () => {
  const result = JSON.parse(execFileSync('node', ['scripts/editor-regeneration-parity.mjs'], { encoding: 'utf8', timeout: 20000 }))
  expect(result).toMatchObject({ publicRegenerationCases: 15, activeProjectOwner: true, realReviewController: true, success: true,
    failures: true, reviewBeforeProvider: true, failedReviewPreventsProvider: true, retryIdentity: true,
    queueOrder: true, independentOverlap: true, staleResponses: true, oldHistorySemantics: true,
    notifications: true, providerCalls: 0 })
})

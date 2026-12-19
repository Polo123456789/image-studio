import { expect, test } from 'bun:test'
import { execFileSync } from 'node:child_process'

test('document replacement preserves current history, reviews, ordering and rollback through actual SQLite and backups', () => {
  const result = JSON.parse(execFileSync('node', ['experiments/project-documents/replace-parity.mjs'], { encoding: 'utf8', timeout: 20000 }))
  expect(result).toMatchObject({ cases: 14, missingProjectAndValidationOrder: true, normalizedIdentityCollisionRejected: true, reorderedBatchParity: true, historyAndReviewParity: true, secondPrecision: true, relativeGlobalOrderParity: true,
    formatRemovalCleanup: true, archiveReactivation: true, backupsAfterEverySuccessfulSave: true,
    rollbackCases: 4, staleSaveRejected: true, subsequentGeneration: true })
})

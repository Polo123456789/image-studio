import { expect, test } from 'bun:test'
import { execFileSync } from 'node:child_process'

test('public document repository matches all current exports and preserves format lifetime and actual detail guards', () => {
  const result = JSON.parse(execFileSync('node', ['experiments/project-documents/repository-parity.mjs'], { encoding: 'utf8', timeout: 20000 }))
  expect(result).toMatchObject({ publicExports: 14, projectListCases: 21, normalResultsAndErrors: true,
    newIdentityAfterReinsert: true, identityRetainedWhenArchived: true, identityRollback: true,
    identityBackupRoundTrip: true, repositorySurvivesRestore: true, actualUiStaleSuccessAndErrorIgnored: true })
})

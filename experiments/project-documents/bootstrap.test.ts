import { expect, test } from 'bun:test'
import { execFileSync } from 'node:child_process'

test('canonical document workspace initializes atomically and survives reopen, backup and concurrent installation', () => {
  const result = JSON.parse(execFileSync('node', ['experiments/project-documents/bootstrap-parity.mjs'], { encoding: 'utf8', timeout: 20000 }))
  expect(result).toMatchObject({ canonicalTables: 8, noNormalizedTables: true, atomicInitialization: true,
    reopenPersistent: true, staleSaveRejected: true, emptyBackupRoundTrip: true, realSqliteIntegrity: true,
    unknownDatabaseUnchanged: true, concurrentInstallers: 2 })
})

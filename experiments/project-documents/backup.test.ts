import { expect, test } from 'bun:test'
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
test('document ZIP backup validates files and rolls back a failed restore', () => {
  const output = execFileSync('node',[resolve('experiments/project-documents/backup-parity.mjs')],{encoding:'utf8',timeout:20000})
  expect(JSON.parse(output)).toMatchObject({canonicalBootstrap:true,noNormalizedTables:true,invalidDocumentsRejected:7,rollbackAfterReopenFailure:true,newFilesRolledBack:true,manifest:true,currentDocumentRoundTrip:true,archivedHistory:true,ordinalOrder:true,writerBlockedDuringSnapshot:true,rollbackAfterCommitFailure:true,missingEntryRejected:true,corruptImageRejected:true,uploadsRootPreserved:true,maintenanceReleased:true,settingsRestored:true,assetsRestored:true,currentCrudReused:true})
})

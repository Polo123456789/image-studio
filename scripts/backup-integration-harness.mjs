import { readFile, rename, rm, stat } from 'node:fs/promises'
import { writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

import AdmZip from 'adm-zip'
import Database from 'better-sqlite3'
import { createJiti } from 'jiti'

Object.assign(globalThis, {
  createError: input => Object.assign(new Error(input.statusMessage), input)
})

const databasePath = process.env.IMAGE_STUDIO_DB_PATH
const uploadsRoot = process.env.IMAGE_STUDIO_UPLOADS_ROOT
const assetPath = join(uploadsRoot, 'assets', 'asset.png')
const hiddenAssetPath = `${assetPath}.missing`

const jiti = createJiti(import.meta.url, { interopDefault: true })
const backup = jiti('../server/utils/backup.ts')

await rename(assetPath, hiddenAssetPath)
let missingFileRejected = false
try {
  await backup.createFullBackupArchive()
}
catch {
  missingFileRejected = true
}
finally {
  await rename(hiddenAssetPath, assetPath)
}

const archive = await backup.createFullBackupArchive()
const archiveBuffer = await readFile(archive.filePath)
await archive.cleanup()
const corruptedZip = new AdmZip(archiveBuffer)
corruptedZip.deleteFile('uploads/assets/asset.png')
let corruptImportRejected = false
try {
  await backup.importFullBackupArchive(new File([corruptedZip.toBuffer()], 'corrupt.zip', { type: 'application/zip' }))
}
catch {
  corruptImportRejected = true
}

const sqlite = new Database(databasePath)
sqlite.prepare("update studio_projects set project_name = 'mutado' where id = 1").run()
sqlite.close()
await rm(join(uploadsRoot, 'generated'), { recursive: true, force: true })
const rootInodeBefore = (await stat(uploadsRoot)).ino

await backup.importFullBackupArchive(new File([archiveBuffer], archive.fileName, { type: 'application/zip' }))

// A restored legacy backup must not try to add review_rating again on the next deployment.
const { migrate } = jiti('drizzle-orm/better-sqlite3/migrator')
migrate(jiti('../server/db/client.ts').db, { migrationsFolder: resolve('server/db/migrations') })

const restoredSqlite = new Database(databasePath, { readonly: true })
const projectName = restoredSqlite.prepare('select project_name from studio_projects where id = 1').pluck().get()
const reviewExcluded = restoredSqlite.prepare('select review_excluded from studio_variants where id = 1').pluck().get()
const reviewRating = restoredSqlite.prepare('select review_rating from studio_variants where id = 1').pluck().get()
const pausedStyleCount = restoredSqlite.prepare('select count(*) from studio_project_style_pauses').pluck().get()
const dotState = restoredSqlite.prepare('select state from dot_campaigns where project_id=1').pluck().get() ?? null
const dotBudgetDay = restoredSqlite.prepare('select budget_day from dot_campaigns where project_id=1').pluck().get() ?? null
const dotReceiptCount = restoredSqlite.prepare('select count(*) from dot_requests').pluck().get()
restoredSqlite.close()

const result = JSON.stringify({
  dotState, dotReceiptCount, dotBudgetDay,
  missingFileRejected,
  corruptImportRejected,
  projectName,
  reviewRating,
  reviewExcluded,
  pausedStyleCount,
  rootMountPointPreserved: (await stat(uploadsRoot)).ino === rootInodeBefore,
  originalRestored: Boolean(await stat(join(uploadsRoot, 'generated', 'originals', 'aa', 'original.png'))),
  maintenanceReleased: backup.getBackupRestoreState().restoreInProgress === false
})
if (process.env.TEST_RESULT_PATH) writeFileSync(process.env.TEST_RESULT_PATH, result)
else process.stdout.write(`${result}\n`)

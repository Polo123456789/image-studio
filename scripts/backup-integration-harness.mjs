import { execFileSync } from 'node:child_process'
import { readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'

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
const backup = jiti('../tests/fixtures/normalized/server/utils/backup.ts')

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

// Mutate only extracted fixture databases. Every altered schema must be rejected
// before touching the live fixture, even when the narrower old checks would pass.
const schemaMutations = {
  missingColumn: 'ALTER TABLE assets DROP COLUMN description',
  missingIndex: 'DROP INDEX assets_hash_unique',
  extraIndex: 'CREATE INDEX unexpected_index ON assets(name)',
  extraTrigger: "CREATE TRIGGER unexpected_trigger AFTER UPDATE ON assets BEGIN SELECT 1; END",
  missingForeignKey: 'ALTER TABLE brands RENAME TO wrong_brands',
  brokenForeignKey: 'PRAGMA foreign_keys=OFF; UPDATE assets SET brand_id=999999'
}
const schemaRejected = []
for (const [name, sql] of Object.entries(schemaMutations)) {
  const zip = new AdmZip(archiveBuffer)
  const fixturePath = `${databasePath}.schema-fixture`
  await writeFile(fixturePath, zip.readFile('db/local.db'))
  execFileSync('sqlite3', [fixturePath, sql], { stdio: 'pipe' })
  zip.updateFile('db/local.db', await readFile(fixturePath))
  await rm(fixturePath)
  try {
    await backup.importFullBackupArchive(new File([zip.toBuffer()], 'schema.zip', { type: 'application/zip' }))
    throw new Error(`accepted invalid fixture: ${name}`)
  } catch (error) {
    if (error.statusCode !== 400 || error.statusMessage !== 'La base de datos incluida en el backup no es valida.') throw error
    schemaRejected.push(name)
  }
}

const sqlite = new Database(databasePath)
sqlite.prepare("update studio_projects set project_name = 'mutado' where id = 1").run()
sqlite.close()
await rm(join(uploadsRoot, 'generated'), { recursive: true, force: true })
const rootInodeBefore = (await stat(uploadsRoot)).ino

await backup.importFullBackupArchive(new File([archiveBuffer], archive.fileName, { type: 'application/zip' }))

// A restored legacy backup must not try to add review_rating again on the next deployment.
execFileSync('node', ['node_modules/drizzle-kit/bin.cjs', 'migrate'], { env: process.env, stdio: 'pipe' })

const restoredSqlite = new Database(databasePath, { readonly: true })
const projectName = restoredSqlite.prepare('select project_name from studio_projects where id = 1').pluck().get()
const reviewExcluded = restoredSqlite.prepare('select review_excluded from studio_variants where id = 1').pluck().get()
const reviewRating = restoredSqlite.prepare('select review_rating from studio_variants where id = 1').pluck().get()
restoredSqlite.close()

const result = JSON.stringify({
  schemaRejected,
  missingFileRejected,
  corruptImportRejected,
  projectName,
  reviewRating,
  reviewExcluded,
  rootMountPointPreserved: (await stat(uploadsRoot)).ino === rootInodeBefore,
  originalRestored: Boolean(await stat(join(uploadsRoot, 'generated', 'originals', 'aa', 'original.png'))),
  maintenanceReleased: backup.getBackupRestoreState().restoreInProgress === false
})
if (process.env.TEST_RESULT_PATH) writeFileSync(process.env.TEST_RESULT_PATH, result)
else process.stdout.write(`${result}\n`)

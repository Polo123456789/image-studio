import assert from 'node:assert/strict'
import { execFileSync, execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdtemp, mkdir, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import Database from 'better-sqlite3'
import { createJiti } from 'jiti'
import { createError } from 'h3'
globalThis.createError=createError
const {openDocumentWorkspace}=createJiti(import.meta.url)('./bootstrap.ts')
const migrationsFolder=resolve('server/db/migrations')
const brief={projectName:'Canonical fixture',goal:'Goal',conceptCount:1,mediaChannels:['Web'],aspectRatios:['1:1']}
if(process.argv[2]==='worker') {
  const workspace=openDocumentWorkspace(process.argv[3],{migrationsFolder})
  workspace.store.create(brief)
  workspace.close()
} else {
  const root=await mkdtemp(join(tmpdir(),'document-bootstrap-'))
  let first,second
  try {
    const failed=join(root,'failed')
    assert.throws(()=>openDocumentWorkspace(failed,{migrationsFolder,checkpoint:stage=>{if(stage==='initialized')throw Error('atomic initialization fixture')}}),/atomic initialization/)
    const failedDb=join(failed,'db/local.db')
    assert.equal(execFileSync('sqlite3',[failedDb,"SELECT count(*) FROM sqlite_master WHERE name NOT LIKE 'sqlite_%'"],{encoding:'utf8'}).trim(),'0')
    first=openDocumentWorkspace(failed,{migrationsFolder})
    const tables=first.database.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map(row=>row.name)
    assert.deepEqual(tables,['app_settings','assets','brands','creative_styles','document_format_order','document_variant_order','project_documents','style_guides'])
    const created=first.store.create(brief),slug=created.project.slug
    first.close()
    first=openDocumentWorkspace(failed,{migrationsFolder})
    assert.deepEqual(first.store.get(slug),created)
    second=openDocumentWorkspace(failed,{migrationsFolder})
    second.store.mutate(slug,p=>{p.brief.goal='Second writer'})
    assert.throws(()=>first.store.save(slug,created.revision,created.project.brief,[]),e=>e.statusCode===409)
    assert.equal(first.store.get(slug).project.brief.goal,'Second writer')
    second.close();second=null
    const emptyArchive=join(root,'empty-images.zip')
    await first.backups.exportZip(emptyArchive)
    first.store.mutate(slug,p=>{p.brief.goal='After export'})
    await first.backups.restoreZip(emptyArchive)
    assert.equal(first.store.get(slug).project.brief.goal,'Second writer')
    assert.equal(execFileSync('sqlite3',[failedDb,'PRAGMA integrity_check;'],{encoding:'utf8'}).trim(),'ok')
    first.close();first=null
    const unknown=join(root,'unknown');await mkdir(join(unknown,'db'),{recursive:true})
    const unknownDb=join(unknown,'db/local.db'),foreign=new Database(unknownDb)
    foreign.exec("CREATE TABLE unrelated(value TEXT); INSERT INTO unrelated VALUES('fixture only')");foreign.close()
    const before=await readFile(unknownDb)
    assert.throws(()=>openDocumentWorkspace(unknown,{migrationsFolder}),/Unsupported document workspace/)
    assert.deepEqual(await readFile(unknownDb),before)
    const concurrent=join(root,'concurrent')
    await Promise.all([1,2].map(()=>promisify(execFile)(process.execPath,[new URL(import.meta.url).pathname,'worker',concurrent])))
    first=openDocumentWorkspace(concurrent,{migrationsFolder})
    assert.equal(first.store.all().length,2)
    assert.equal(new Set(first.store.all().map(p=>p.slug)).size,2)
    console.log(JSON.stringify({canonicalTables:tables.length,noNormalizedTables:true,atomicInitialization:true,reopenPersistent:true,staleSaveRejected:true,emptyBackupRoundTrip:true,realSqliteIntegrity:true,unknownDatabaseUnchanged:true,concurrentInstallers:2}))
  } finally {
    first?.close();second?.close()
    await rm(root,{recursive:true,force:true})
  }
}

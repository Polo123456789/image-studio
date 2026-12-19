import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, readFile, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createHash } from 'node:crypto'
import Database from 'better-sqlite3'
import AdmZip from 'adm-zip'
import sharp from 'sharp'
import { createJiti } from 'jiti'
import { createError } from 'h3'
import { execFileSync } from 'node:child_process'
globalThis.createError = createError
const root = await mkdtemp(join(tmpdir(),'document-backup-fixture-'))
process.env.IMAGE_STUDIO_DB_PATH = join(root,'db/local.db')
process.env.IMAGE_STUDIO_UPLOADS_ROOT = join(root,'uploads')
const jiti = createJiti(import.meta.url)
const {createProjectDocumentStore}=jiti('./store.ts'),{createDocumentLibrary}=jiti('./library.ts'),{openDocumentWorkspace}=jiti('./bootstrap.ts')
const maintenance=jiti('../../server/utils/maintenance.ts')
let db, store, catalogClient, workspace, checkpoint = () => {}, failure = false, snapshotBlockedWrite = false, failReopen = false
try {
  await mkdir(join(root,'db'));await mkdir(join(root,'uploads/generated'),{recursive:true})
  const original=await sharp({create:{width:4,height:3,channels:3,background:'#456789'}}).png().toBuffer()
  const thumbnail=await sharp(original).webp().toBuffer()
  await writeFile(join(root,'uploads/generated/original.png'),original)
  await writeFile(join(root,'uploads/generated/thumb.webp'),thumbnail)
  workspace=openDocumentWorkspace(root,{
    migrationsFolder:resolve('server/db/migrations'),
    beforeClose:()=>catalogClient?.closeDbConnection(),
    afterOpen:(opened,current)=>{db=opened;store=current;catalogClient?.reopenDbConnection();if(failReopen){failReopen=false;throw Error('injected reopen failure')}},
    checkpoint:stage=>checkpoint(stage)
  })
  assert.equal(db.prepare("SELECT count(*) AS n FROM sqlite_master WHERE name LIKE 'studio_%' OR name='__drizzle_migrations'").get().n,0)
  catalogClient=jiti('../../server/db/client.ts')
  const settings=jiti('../../server/utils/settings.ts')
  const assets=jiti('../../server/utils/assets.ts')
  settings.saveAppSettings({geminiApiKey:'fixture-only-not-a-real-key',conceptGeneratorPrompt:'Fixture concepts',imageGeneratorPrompt:'Fixture images',styleGuideReverseEngineeringPrompt:'Fixture guide'})
  await mkdir(join(root,'uploads/assets'));await mkdir(join(root,'uploads/creative-styles'))
  const asset=Buffer.from('fixture asset bytes'),reference=Buffer.from('fixture reference bytes')
  await writeFile(join(root,'uploads/assets/catalog.png'),asset)
  await writeFile(join(root,'uploads/creative-styles/reference.jpg'),reference)
  db.prepare("INSERT INTO assets(name,original_file_name,file_path,mime_type,file_size,hash,description,tags,created_at,updated_at) VALUES('Fixture','catalog.png','/uploads/assets/catalog.png','image/png',?,?,'Fixture','[]',1,1)").run(asset.length,createHash('sha256').update(asset).digest('hex'))
  db.prepare("INSERT INTO creative_styles(name,reference_image_path,created_at,updated_at) VALUES('Fixture','/uploads/creative-styles/reference.jpg',1,1)").run()
  const expectedSettings=settings.getServerAppSettings(),expectedAssets=assets.getAssets()
  const brief={projectName:'Backup fixture',goal:'Goal',conceptCount:1,mediaChannels:['Web'],aspectRatios:['1:1'],brand:'',brandId:null}
  const created=store.create(brief),slug=created.project.slug
  const image={imageUrl:'/uploads/generated/original.png',thumbnailUrl:'/uploads/generated/thumb.webp',imageMimeType:'image/png',imageFileSize:original.length,imageWidth:4,imageHeight:3,imageHash:createHash('sha256').update(original).digest('hex')}
  const variant=id=>({id,label:id,mode:'final',prompt:'Fixture',createdAt:'2026-12-06T12:00:00.000Z',...image})
  const concept=id=>({id,title:id,subtitle:'Subtitle',rationale:'Reason',selectedRatio:'1:1',approvedAt:null,formats:[{ratio:'1:1',isPreviewSource:false,promptDraft:'Fixture',generationError:null,activeVariantId:id+'2',variants:[variant(id+'1'),variant(id+'2')]}]})
  store.save(slug,1,brief,[concept('active'),concept('archived')])
  store.mutate(slug,(project,archived)=>{archived.push(project.concepts.pop())})
  const expected=store.get(slug),order=createDocumentLibrary(store).get()
  const inode=(await stat(join(root,'uploads'))).ino
  checkpoint=stage=>{
    if(stage==='snapshot') {
      db.pragma('busy_timeout=0')
      assert.throws(()=>store.mutate(slug,p=>{p.brief.goal='racing writer'}),/locked/)
      db.pragma('busy_timeout=5000');snapshotBlockedWrite=true
    }
    if(stage==='replaced'&&failure) throw Error('injected commit failure')
  }
  const backups=workspace.backups
  const archive=join(root,'backup.zip')
  await backups.exportZip(archive)
  assert.equal(snapshotBlockedWrite,true)
  const zip=new AdmZip(await readFile(archive))
  const manifest=JSON.parse(zip.readAsText('manifest.json'))
  assert.equal(manifest.version,1)
  assert.equal(Object.keys(manifest.files).length,5)
  store.mutate(slug,p=>{p.brief.goal='Changed after export'})
  const changed=store.get(slug)
  settings.saveAppSettings({...expectedSettings,conceptGeneratorPrompt:'Changed configuration'})
  const changedSettings=settings.getServerAppSettings()
  await rm(join(root,'uploads/generated/original.png'))
  failure=true
  await assert.rejects(backups.restoreZip(archive),/injected/)
  assert.deepEqual(store.get(slug),changed)
  await assert.rejects(stat(join(root,'uploads/generated/original.png')),error=>error.code==='ENOENT')
  assert.deepEqual(settings.getServerAppSettings(),changedSettings)
  assert.equal(maintenance.getMaintenanceState().maintenanceKind,null)
  failure=false
  failReopen=true
  await assert.rejects(backups.restoreZip(archive),/injected reopen/)
  assert.deepEqual(store.get(slug),changed)
  await assert.rejects(stat(join(root,'uploads/generated/original.png')),error=>error.code==='ENOENT')
  assert.deepEqual(settings.getServerAppSettings(),changedSettings)
  assert.equal(maintenance.getMaintenanceState().maintenanceKind,null)
  await backups.restoreZip(archive)
  assert.deepEqual(store.get(slug),expected)
  assert.deepEqual(createDocumentLibrary(store).get(),order)
  assert.deepEqual(settings.getServerAppSettings(),expectedSettings)
  assert.deepEqual(assets.getAssets(),expectedAssets)
  assert.equal((await stat(join(root,'uploads'))).ino,inode)
  const invalidDocuments = {
    brief: doc => { doc.brief.projectName='' },
    activeVariant: doc => { doc.concepts[0].formats[0].activeVariantId='missing' },
    catalogReference: doc => { doc.archivedConcepts[0].creativeStyleId=999999 },
    duplicateConcept: doc => { doc.archivedConcepts.push(doc.concepts[0]) },
    duplicateFormat: doc => { doc.concepts[0].formats.push(doc.concepts[0].formats[0]) },
    missingFormatIdentity: (_doc, database) => { database.exec('DELETE FROM document_format_order') },
    orphanFormatIdentity: (_doc, database) => { database.prepare("INSERT INTO document_format_order(project_slug,concept_id,ratio) VALUES(?,'missing','1:1')").run(slug) }
  }
  for (const [name, mutate] of Object.entries(invalidDocuments)) {
    const invalid=new AdmZip(await readFile(archive))
    const path=join(root,`invalid-${name}.db`)
    await writeFile(path,invalid.readFile('db/local.db'))
    const database=new Database(path)
    const row=database.prepare('SELECT document FROM project_documents WHERE slug=?').get(slug)
    const document=JSON.parse(row.document);mutate(document,database)
    database.prepare('UPDATE project_documents SET document=? WHERE slug=?').run(JSON.stringify(document),slug)
    database.close()
    const bytes=await readFile(path)
    invalid.updateFile('db/local.db',bytes)
    const incomingManifest=JSON.parse(invalid.readAsText('manifest.json'))
    incomingManifest.files['db/local.db']=createHash('sha256').update(bytes).digest('hex')
    invalid.updateFile('manifest.json',Buffer.from(JSON.stringify(incomingManifest)))
    const incoming=join(root,`invalid-${name}.zip`)
    await writeFile(incoming,invalid.toBuffer())
    await assert.rejects(backups.restoreZip(incoming))
    assert.deepEqual(store.get(slug),expected)
    assert.equal(maintenance.getMaintenanceState().maintenanceKind,null)
  }
  const bad=new AdmZip(await readFile(archive));bad.deleteFile('uploads/generated/original.png')
  const badPath=join(root,'missing.zip');await writeFile(badPath,bad.toBuffer())
  await assert.rejects(backups.restoreZip(badPath),/inventory/)
  assert.deepEqual(store.get(slug),expected)
  const unsafe=join(root,'unsafe.zip')
  execFileSync('python3',['-c','import zipfile,sys; z=zipfile.ZipFile(sys.argv[1],"w"); z.writestr("../escape",b"fixture"); z.close()',unsafe])
  await assert.rejects(backups.restoreZip(unsafe),/Unsafe/)
  assert.deepEqual(store.get(slug),expected)
  await writeFile(join(root,'uploads/assets/catalog.png'),Buffer.from('corrupt catalog fixture'))
  await assert.rejects(backups.exportZip(join(root,'invalid-assets.zip')),/Catalog file hash/)
  await writeFile(join(root,'uploads/assets/catalog.png'),asset)
  await rm(join(root,'uploads/creative-styles/reference.jpg'))
  await assert.rejects(backups.exportZip(join(root,'missing-reference.zip')),/catalog file reference/)
  await writeFile(join(root,'uploads/creative-styles/reference.jpg'),reference)
  await writeFile(join(root,'uploads/generated/original.png'),Buffer.from('corrupt fixture'))
  await assert.rejects(backups.exportZip(join(root,'invalid.zip')),/metadata|image format/)
  await writeFile(join(root,'uploads/generated/original.png'),original)
  assert.equal(maintenance.getMaintenanceState().maintenanceKind,null)
  console.log(JSON.stringify({canonicalBootstrap:true,noNormalizedTables:true,invalidDocumentsRejected:7,rollbackAfterReopenFailure:true,newFilesRolledBack:true,manifest:true,currentDocumentRoundTrip:true,archivedHistory:true,ordinalOrder:true,writerBlockedDuringSnapshot:true,rollbackAfterCommitFailure:true,missingEntryRejected:true,corruptImageRejected:true,uploadsRootPreserved:true,maintenanceReleased:true,settingsRestored:true,assetsRestored:true,currentCrudReused:true}))
} finally {workspace?.close();await rm(root,{recursive:true,force:true})}

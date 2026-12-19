import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, readFile, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { createJiti } from 'jiti'
import { createError } from 'h3'
import sharp from 'sharp'
const root=await mkdtemp(join(tmpdir(),'active-document-runtime-'))
process.env.IMAGE_STUDIO_DB_PATH=join(root,'fixture.db')
process.env.IMAGE_STUDIO_UPLOADS_ROOT=join(root,'uploads')
globalThis.createError=createError
let client
try {
  const jiti=createJiti(import.meta.url)
  const repository=jiti('../server/utils/studio/repository.ts'),backup=jiti('../server/utils/backup.ts'),library=jiti('../server/utils/library.ts'),settings=jiti('../server/utils/settings.ts')
  client=jiti('../server/db/client.ts')
  const original=await sharp({create:{width:4,height:3,channels:3,background:'#456789'}}).png().toBuffer()
  await mkdir(join(root,'uploads/generated'),{recursive:true})
  const originalPath=join(root,'uploads/generated/original.png')
  await writeFile(originalPath,original);await writeFile(join(root,'uploads/generated/thumb.webp'),await sharp(original).webp().toBuffer())
  const brief={projectName:'Active fixture',goal:'Goal',conceptCount:1,mediaChannels:['Web'],aspectRatios:['1:1']}
  const project=await repository.createStudioProject(brief)
  const image={imageUrl:'/uploads/generated/original.png',thumbnailUrl:'/uploads/generated/thumb.webp',imageMimeType:'image/png',imageFileSize:original.length,imageWidth:4,imageHeight:3,imageHash:createHash('sha256').update(original).digest('hex')}
  repository.saveStudioConcepts(project.slug,[{id:'concept',title:'Concept',subtitle:'Subtitle',rationale:'Reason',selectedRatio:'1:1',approvedAt:null,formats:[{ratio:'1:1',isPreviewSource:false,promptDraft:'Draft',generationError:null,activeVariantId:'v1',variants:[{id:'v1',label:'Final',mode:'final',prompt:'Fixture',createdAt:'2026-01-01T00:00:00.000Z',...image}]}]}])
  settings.saveAppSettings(settings.getDefaultSettings())
  const before=repository.getStudioProjectBySlug(project.slug),beforeLibrary=library.getLibraryData(),beforeSettings=settings.getServerAppSettings()
  const archive=await backup.createFullBackupArchive();assert.match(archive.fileName,/^image-studio-backup-.*\.zip$/)
  const buffer=await readFile(archive.filePath);assert.equal(buffer.length,archive.size)
  repository.updateStudioProjectBrief(project.slug,{...before.brief,goal:'Changed'})
  settings.saveAppSettings({...beforeSettings,conceptGeneratorPrompt:'Changed fixture'})
  await rm(originalPath)
  await backup.importFullBackupArchive(new File([buffer],'current.zip'))
  assert.deepEqual(repository.getStudioProjectBySlug(project.slug),before)
  assert.deepEqual(library.getLibraryData(),beforeLibrary)
  assert.deepEqual(settings.getServerAppSettings(),beforeSettings)
  assert.deepEqual(await readFile(originalPath),original)
  await assert.rejects(backup.importFullBackupArchive(new File([Buffer.from('invalid fixture')],'invalid.zip')))
  assert.deepEqual(repository.getStudioProjectBySlug(project.slug),before)
  assert.equal(backup.getBackupRestoreState().restoreInProgress,false)
  assert.equal(client.db.select().from(jiti('../server/db/schema.ts').appSettings).all().length,1)
  await archive.cleanup();await assert.rejects(stat(archive.filePath))
  console.log(JSON.stringify({activeRepository:true,currentArchive:true,briefRestored:true,catalogRestored:true,fileRestored:true,libraryRestored:true,reopenedConnection:true,invalidArchiveAtomic:true,temporaryCleaned:true}))
}finally{client?.closeDbConnection();await rm(root,{recursive:true,force:true})}

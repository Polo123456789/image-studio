import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import Database from 'better-sqlite3'
import { createJiti } from 'jiti'
import { createError } from 'h3'
globalThis.createError = createError

const root = await mkdtemp(join(tmpdir(), 'library-read-snapshot-'))
const jiti = createJiti(import.meta.url)
const { openDocumentWorkspace } = jiti('../server/utils/documents/bootstrap.ts')
const { createProjectDocumentStore } = jiti('../server/utils/documents/store.ts')
const { createDocumentLibrary } = jiti('../server/utils/studio/library.ts')
let workspace, writerDatabase
try {
  workspace = openDocumentWorkspace(root, { migrationsFolder: resolve('server/db/migrations') })
  writerDatabase = new Database(join(root, 'db/local.db'))
  const writer = createProjectDocumentStore(writerDatabase)
  const project = workspace.store.create({ projectName:'Read snapshot', goal:'Fixture', conceptCount:1, mediaChannels:['Web'], aspectRatios:['1:1'] }).project
  const concept = { id:'c,\u0000"𐀀', title:'Concept', subtitle:'Subtitle', rationale:'Fixture', selectedRatio:'1:1', approvedAt:null,
    formats:[{ratio:'1:1',isPreviewSource:false,promptDraft:'Draft',generationError:null,activeVariantId:'__proto__',variants:
      ['v1','__proto__','quote"\u0000\\𐀀'].map((id,index)=>({id,label:'Fixture',mode:'final',prompt:'Fixture',imageUrl:`/uploads/generated/fixture-${index}.png`,thumbnailUrl:`/uploads/generated/fixture-${index}.webp`,createdAt:'2026-01-01T00:00:00.000Z'}))}] }
  workspace.store.replace(project.slug,[concept])
  const library = createDocumentLibrary(workspace.store)
  const before = library.get()
  const oldId = before.images[0].id
  const oldStore = jiti('../tests/fixtures/document-store-before.ts').createProjectDocumentStore(workspace.database)
  const oldLibrary = jiti('../tests/fixtures/document-library-before.ts').createLibrary({ all:oldStore.all, formatId:oldStore.formatId, variantOrder:oldStore.ordinal })
  assert.deepEqual(before,oldLibrary.get())
  const prototype = Object.getPrototypeOf(workspace.database.prepare('SELECT 1'))
  const originalAll = prototype.all
  let injected = false
  prototype.all = function (...args) {
    const result = originalAll.apply(this,args)
    if (!injected && this.source === 'SELECT * FROM project_documents ORDER BY id') {
      injected = true
      assert.equal(workspace.database.inTransaction,true)
      writer.replace(project.slug,[{...concept,formats:concept.formats.map(format=>({...format,ratio:'9:16'}))}])
      writer.replace(project.slug,[concept])
    }
    return result
  }
  try { assert.deepEqual(library.get(),before) }
  finally { prototype.all = originalAll }
  assert.equal(injected,true)
  assert.equal(workspace.database.inTransaction,false)
  const after = library.get()
  assert.notEqual(after.images[0].id,oldId)
  assert.deepEqual(after,oldLibrary.get())
  assert.throws(()=>library.detail(oldId),error=>error.statusCode===404)
  assert.equal(library.detail(after.images[0].id).id,after.images[0].id)

  // A failed metadata read must release the read transaction and retain no maps.
  prototype.all = function (...args) {
    if (this.source.includes('FROM document_format_order f')) throw Error('injected metadata read failure')
    return originalAll.apply(this,args)
  }
  try { assert.throws(()=>library.get(),/injected metadata read failure/) }
  finally { prototype.all = originalAll }
  assert.equal(workspace.database.inTransaction,false)
  assert.deepEqual(library.get(),after)
  writer.mutate(project.slug,project=>{project.brief.projectName='Fresh after previous request'})
  assert.equal(library.get().folders[0].name,'Fresh after previous request')
  assert.deepEqual(library.get(),oldLibrary.get())
  console.log(JSON.stringify({concurrentSnapshot:true,reinsertedIdentity:true,specialKeys:true,failedReadReleased:true,noRequestCache:true,unoptimizedParity:true}))
} finally {
  writerDatabase?.close()
  workspace?.close()
  await rm(root,{recursive:true,force:true})
}

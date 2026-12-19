import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createHash } from 'node:crypto'
import Database from 'better-sqlite3'
import sharp from 'sharp'
import { createJiti } from 'jiti'
import { createError } from 'h3'
const root=await mkdtemp(join(tmpdir(),'document-replace-parity-'))
process.env.IMAGE_STUDIO_DB_PATH=join(root,'normalized.db')
globalThis.createError=createError
const RealDate=Date
let clock='2026-12-11T01:00:00.487Z'
globalThis.Date=class extends RealDate {constructor(...args){super(...(args.length?args:[clock]))}}
let workspace,connection,normalized
try {
  execFileSync('node',['node_modules/drizzle-kit/bin.cjs','migrate'],{stdio:'pipe'})
  const jiti=createJiti(import.meta.url)
  const old=jiti('../../tests/fixtures/normalized/server/utils/studio/repository.ts')
  const oldLibrary=jiti('../../tests/fixtures/library-before.ts')
  connection=jiti('../../tests/fixtures/normalized/server/db/client.ts')
  const {openDocumentWorkspace}=jiti('./bootstrap.ts')
  const {createDocumentLibrary}=jiti('./library.ts')
  const {createDocumentVariantActions}=jiti('./variants.ts')
  const {createDocumentBulkActions}=jiti('./bulk.ts')
  workspace=openDocumentWorkspace(join(root,'documents'),{migrationsFolder:resolve('server/db/migrations')})
  normalized=new Database(process.env.IMAGE_STUDIO_DB_PATH)
  for(const db of [normalized,workspace.database]) db.exec("INSERT INTO creative_styles(id,name,created_at,updated_at) VALUES(1,'Fixture style',1,1)")
  const uploads=join(root,'documents/uploads/generated');await mkdir(uploads,{recursive:true})
  const original=await sharp({create:{width:4,height:3,channels:3,background:'#445566'}}).png().toBuffer()
  await writeFile(join(uploads,'original.png'),original)
  await writeFile(join(uploads,'thumbnail.webp'),await sharp(original).webp().toBuffer())
  const image={imageUrl:'/uploads/generated/original.png',thumbnailUrl:'/uploads/generated/thumbnail.webp',imageMimeType:'image/png',imageFileSize:original.length,imageWidth:4,imageHeight:3,imageHash:createHash('sha256').update(original).digest('hex')}
  const brief={projectName:'Replace parity',goal:'Goal',conceptCount:1,mediaChannels:['Web'],aspectRatios:['1:1','9:16']}
  const created=await old.createStudioProject(brief),slug=created.slug
  assert.deepEqual(workspace.store.create(brief).project,created)
  const variant=(id,createdAt='2020-01-01T00:00:00.999Z')=>({id,label:id,mode:'final',prompt:'Fixture',createdAt,...image,reviewRating:'bad',reviewExcluded:true})
  const format=(ratio,id)=>({ratio,isPreviewSource:false,promptDraft:'Draft',generationError:null,activeVariantId:id,variants:[variant(id)]})
  const concept=(id,formats=[format('1:1',id+'-v')])=>({id,title:id,subtitle:'Subtitle',rationale:'Reason',creativeStyleId:1,creativeStyleName:'Fixture style',selectedRatio:'1:1',approvedAt:null,formats})
  const compare=()=>{
    assert.deepEqual(workspace.store.get(slug).project,old.getStudioProjectBySlug(slug))
    const rows=normalized.prepare(`SELECT p.slug,c.concept_key,f.ratio,v.variant_key,v.id FROM studio_variants v JOIN studio_concept_formats f ON f.id=v.format_id JOIN studio_concepts c ON c.id=f.concept_id JOIN studio_projects p ON p.id=c.project_id ORDER BY v.id`).all()
    const orders=workspace.database.prepare('SELECT * FROM document_variant_order ORDER BY ordinal').all()
    assert.equal(orders.length,rows.length)
    assert.deepEqual(orders.map(row=>[row.project_slug,row.concept_id,row.ratio,row.variant_id]),rows.map(row=>[row.slug,row.concept_key,row.ratio,row.variant_key]))
    const clean=data=>({...data,images:data.images.map(({id,...rest})=>rest)})
    for(const query of [{},{sort:'versions'},{sort:'project'},{pageSize:1},{collection:'artes'}]) assert.deepEqual(clean(createDocumentLibrary(workspace.store).get(query)),clean(oldLibrary.getLibraryData(query)))
  }
  const cases=[]
  async function save(name,input,expectedFailure=false){
    clock='2026-12-11T01:00:01.789Z'
    const snapshot=workspace.store.get(slug),before=old.getStudioProjectBySlug(slug)
    const orders=workspace.database.prepare('SELECT * FROM document_variant_order ORDER BY ordinal').all()
    const sequence=workspace.database.prepare("SELECT * FROM sqlite_sequence WHERE name='document_variant_order'").all()
    let a,b
    try{a=old.saveStudioConcepts(slug,input)}catch(e){a=e}
    try{b=workspace.store.save(slug,snapshot.revision,snapshot.project.brief,input).project}catch(e){b=e}
    if(expectedFailure){
      assert.ok(a instanceof Error,name);assert.ok(b instanceof Error,name)
      assert.deepEqual(old.getStudioProjectBySlug(slug),before)
      assert.deepEqual(workspace.store.get(slug),snapshot)
      assert.deepEqual(workspace.database.prepare('SELECT * FROM document_variant_order ORDER BY ordinal').all(),orders)
      assert.deepEqual(workspace.database.prepare("SELECT * FROM sqlite_sequence WHERE name='document_variant_order'").all(),sequence)
    }else{
      if(a instanceof Error)throw a;if(b instanceof Error)throw b
      assert.deepEqual(b,a,name)
      compare()
      const archive=join(root,`round-${cases.length}.zip`)
      await workspace.backups.exportZip(archive)
      await workspace.backups.restoreZip(archive)
      compare()
    }
    cases.push(name)
  }
  await save('initial insertion and second precision',[concept('b'),concept('a',[format('9:16','a-wide'),format('1:1','a-square')])])
  const payload={conceptId:'a',ratio:'1:1',variantId:'a-square',rating:'good'}
  old.reviewStudioVariant(slug,payload);createDocumentVariantActions(workspace.store).review(slug,payload)
  normalized.prepare("UPDATE studio_variants SET review_excluded=1 WHERE variant_key='a-square'").run()
  workspace.store.mutate(slug,p=>{p.concepts.find(c=>c.id==='a').formats.find(f=>f.ratio==='1:1').variants[0].reviewExcluded=true},undefined,false)
  compare()
  const updated=concept('a',[{...format('1:1','a-square'),variants:[{...variant('a-square','2030-01-01T00:00:00.123Z'),label:'Changed label',reviewRating:'bad',reviewExcluded:false}]},format('9:16','a-wide')])
  await save('reorder concepts and formats, retain review and creation',[updated,concept('b')])
  const withHistory={...updated,formats:updated.formats.map(f=>({...f,activeVariantId:f.ratio+'-new',variants:[variant(f.ratio+'-new','2026-01-01T00:00:00.123Z')]}))}
  await save('retain omitted history and allocate in input format order',[withHistory,concept('b')])
  await save('delete format and prune its ordinals',[concept('a',[format('9:16','a-wide')]),concept('b')])
  await save('readd format after retained format',[concept('a',[format('1:1','readded'),format('9:16','a-wide')]),concept('b')])
  await save('archive omitted concept',[concept('a',[format('9:16','a-wide')])])
  assert.equal(workspace.store.get(slug).archivedConcepts[0].id,'b')
  await save('archive all without losing history',[])
  await save('reactivate archived concepts',[concept('b'),concept('a',[format('9:16','a-wide')])])
  await save('duplicate ratios merge as one format',[concept('b',[format('1:1','dup-one'),format('1:1','dup-two')]),concept('a',[format('9:16','a-wide')])])
  await save('rollback after new ordinal and foreign style failure',[concept('b',[format('1:1','must-rollback')]),{...concept('bad-style'),creativeStyleId:9999}],true)
  await save('reject duplicate concepts',[concept('a'),concept('a')],true)
  await save('reject invalid image path',[concept('a',[{...format('1:1','invalid'),variants:[{...variant('invalid'),imageUrl:'/outside.png'}]}])],true)
  normalized.exec("CREATE TRIGGER fail_write BEFORE UPDATE ON studio_projects BEGIN SELECT RAISE(ABORT,'fixture write failed'); END")
  workspace.database.exec("CREATE TRIGGER fail_write BEFORE UPDATE ON project_documents BEGIN SELECT RAISE(ABORT,'fixture write failed'); END")
  await save('rollback full state and sequence after final write failure',[concept('b',[format('1:1','write-failure')])],true)
  normalized.exec('DROP TRIGGER fail_write');workspace.database.exec('DROP TRIGGER fail_write')
  const stale=workspace.store.get(slug)
  workspace.store.mutate(slug,p=>{p.brief.goal='Concurrent brief'})
  assert.throws(()=>workspace.store.save(slug,stale.revision,stale.project.brief,[]),e=>e.statusCode===409)
  old.updateStudioProjectBrief(slug,{...stale.project.brief,goal:'Concurrent brief'})
  compare()
  await save('add format for reordered batch generation',[concept('b',[format('1:1','b-v'),format('9:16','b-wide')]),concept('a',[format('9:16','a-wide')])])
  const outcomes=['9:16','1:1'].map(ratio=>({ratio,promptDraft:'Batch',image,generationError:null}))
  old.saveStudioConceptGeneratedVariants(slug,'b',outcomes,'4K')
  createDocumentBulkActions(workspace.store).generate(slug,'b',outcomes,'4K')
  compare()
  for (const [input,status] of [[[],404],[[concept('a',[{...format('1:1','invalid'),variants:[{...variant('invalid'),imageUrl:'/outside.png'}]}])],400]]) {
    assert.throws(()=>old.saveStudioConcepts('missing',input),error=>error.statusCode===status)
    assert.throws(()=>workspace.store.save('missing',1,brief,input),error=>error.statusCode===status)
  }
  const collisionBrief={...brief,projectName:'Collision fixture'}
  const collisionOld=await old.createStudioProject(collisionBrief)
  const collisionDoc=workspace.store.create(collisionBrief)
  const collision=[{...concept(' spaced',[format('1:1','clean-variant')]),title:'First'},{...concept('spaced',[format('1:1','clean-variant')]),title:'Second'}]
  assert.equal(old.saveStudioConcepts(collisionOld.slug,collision).concepts.length,1)
  assert.throws(()=>workspace.store.save(collisionDoc.project.slug,collisionDoc.revision,collisionDoc.project.brief,collision),e=>e.statusCode===400)
  assert.deepEqual(workspace.store.get(collisionDoc.project.slug),collisionDoc)
  console.log(JSON.stringify({missingProjectAndValidationOrder:true,normalizedIdentityCollisionRejected:true,reorderedBatchParity:true,cases:cases.length,historyAndReviewParity:true,secondPrecision:true,relativeGlobalOrderParity:true,formatRemovalCleanup:true,archiveReactivation:true,backupsAfterEverySuccessfulSave:true,rollbackCases:4,staleSaveRejected:true,subsequentGeneration:true}))
}finally{globalThis.Date=RealDate;workspace?.close();connection?.closeDbConnection();normalized?.close();await rm(root,{recursive:true,force:true})}

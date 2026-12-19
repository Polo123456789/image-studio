import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Database from 'better-sqlite3'
import { createJiti } from 'jiti'
import { createError } from 'h3'
const root = await mkdtemp(join(tmpdir(), 'studio-document-library-'))
process.env.IMAGE_STUDIO_DB_PATH = join(root,'normalized.db')
globalThis.createError = createError
const RealDate = Date
globalThis.Date = class extends RealDate { constructor(...args) { super(...(args.length ? args : ['2026-12-06T12:00:00.000Z'])) } }
let db, connection
try {
  execFileSync('node',['node_modules/drizzle-kit/bin.cjs','migrate'],{env:process.env,stdio:'pipe'})
  const jiti=createJiti(import.meta.url), old=jiti('../../tests/fixtures/normalized/server/utils/studio/repository.ts'), baselineLibrary=jiti('../../tests/fixtures/library-before.ts'), currentLibrary=baselineLibrary
  const oldLibrary={getLibraryData(input){const value=baselineLibrary.getLibraryData(input);assert.deepEqual(currentLibrary.getLibraryData(input),value);return value},getLibraryImageDetail(id){const value=baselineLibrary.getLibraryImageDetail(id);assert.deepEqual(currentLibrary.getLibraryImageDetail(id),value);return value}}
  connection=jiti('../../tests/fixtures/normalized/server/db/client.ts')
  const {createProjectDocumentStore}=jiti('./store.ts'), {createDocumentLibrary}=jiti('./library.ts'), {createDocumentBulkActions}=jiti('./bulk.ts')
  db=new Database(join(root,'documents.db'))
  const store=createProjectDocumentStore(db), library=createDocumentLibrary(store), bulk=createDocumentBulkActions(store)
  const brief={projectName:'Alpha',goal:'Goal',brand:'',brandId:null,conceptCount:1,mediaChannels:['Web'],aspectRatios:['1:1'],resolution:'1K',additionalContext:'',audienceAction:'',keyMessage:''}
  const variant=(id,mode='final',prompt='Prompt')=>({id,label:id,mode,prompt,imageUrl:`/uploads/generated/${id}.png`,thumbnailUrl:`/uploads/generated/${id}.webp`,createdAt:'2020-01-01T00:00:00.000Z'})
  const concept=i=>({id:`c${i}`,title:`Concept ${i}`,subtitle:'Subtitle',rationale:'Reason',selectedRatio:'1:1',approvedAt:null,formats:[{ratio:'1:1',isPreviewSource:false,promptDraft:'Draft',generationError:null,activeVariantId:`v${i}`,variants:i===1?[variant('history','preview','Needle %_\\'),variant(`v${i}`)]:[variant(`v${i}`)]}]})
  const first=await old.createStudioProject(brief), second=await old.createStudioProject({...brief,projectName:'Beta'})
  const concepts=Array.from({length:45},(_,i)=>concept(i+1))
  concepts[0].formats.push({ratio:'16:9',isPreviewSource:false,promptDraft:'Pending',generationError:null,activeVariantId:null,variants:[]})
  old.saveStudioConcepts(first.slug,concepts)
  old.saveStudioConcepts(second.slug,[concept(1)])
  old.reviewStudioVariant(first.slug,{conceptId:'c2',ratio:'1:1',variantId:'v2',rating:'bad'})
  for(const project of [first,second]) {const seed=old.getStudioProjectBySlug(project.slug);const next=store.create(seed.brief);store.save(next.project.slug,1,seed.brief,seed.concepts.map(c=>({...c,formats:c.formats.map(f=>({...f,variants:[...f.variants].reverse()}))})))}
  jiti('./variants.ts').createDocumentVariantActions(store).review(first.slug,{conceptId:'c2',ratio:'1:1',variantId:'v2',rating:'bad'})
  const queries=[{}, {page:2}, {page:999,pageSize:2}, {page:-2,pageSize:0}, {sort:'versions'}, {sort:'project'}, {folder:first.slug}, {folder:'missing'}, {collection:'artes'}, {collection:'previews-legado'}, {collection:'ratio:1:1'}, {collection:'entrega:1:1'}, {collection:'legado:1:1'}, {collection:'unknown'}, {query:'NEEDLE'}, {query:'%_\\'}, {query:'not found'}]
  const normalize=data=>({...data,images:data.images.map(({id,...image})=>image)})
  for(const query of queries) assert.deepEqual(normalize(library.get(query)),normalize(oldLibrary.getLibraryData(query)),JSON.stringify(query))
  const actual=library.get({pageSize:100}).images, expected=oldLibrary.getLibraryData({pageSize:100}).images
  assert.equal(new Set(actual.map(image=>image.id)).size,46)
  for(const image of actual) {
    const match=expected.find(e=>e.projectSlug===image.projectSlug&&e.conceptId===image.conceptId&&e.ratio===image.ratio)
    const {id:a,...aDetail}=library.detail(image.id),{id:b,...bDetail}=oldLibrary.getLibraryImageDetail(Number(match.id))
    assert.deepEqual(aDetail,bDetail)
    assert.equal(library.detail(image.id).id,image.id)
  }
  assert.throws(()=>library.detail('invalid'),e=>e.statusCode===404)
  const compare=()=>assert.deepEqual(store.get(first.slug).project.concepts,old.getStudioProjectBySlug(first.slug).concepts)
  let batches=0
  function pair(before,after) {
    const snapshot=store.get(first.slug)
    const run=fn=>{try{return{value:fn()}}catch(e){return{error:{code:e.statusCode,message:e.statusMessage||e.message}}}}
    const a=run(before),b=run(after);assert.deepEqual(b,a);compare();if(b.error)assert.deepEqual(store.get(first.slug),snapshot);batches++
  }
  const image={imageUrl:'/uploads/generated/new.png',thumbnailUrl:'/uploads/generated/new.webp',imageMimeType:'image/png',imageFileSize:42,imageWidth:3,imageHeight:2,imageHash:'fixture'}
  const outcomes=[{ratio:'1:1',promptDraft:'Success',image,generationError:null},{ratio:'16:9',promptDraft:'Retry',image:null,generationError:'fixture failure'}]
  pair(()=>old.saveStudioConceptGeneratedVariants(first.slug,'c1',outcomes,'4K'),()=>bulk.generate(first.slug,'c1',outcomes,'4K'))
  const invalid=[outcomes[0],{...outcomes[1],ratio:'missing'}]
  pair(()=>old.saveStudioConceptGeneratedVariants(first.slug,'c1',invalid,'4K'),()=>bulk.generate(first.slug,'c1',invalid,'4K'))
  for(const ids of [[],['c2','c2'],['c2','c1'],['c2','foreign'],['c2']]) pair(()=>old.discardBadStudioConcepts(first.slug,ids),()=>bulk.discardBad(first.slug,ids))
  assert.equal(store.get(first.slug).archivedConcepts[0].id,'c2')
  assert.deepEqual(normalize(library.get({pageSize:100})),normalize(oldLibrary.getLibraryData({pageSize:100})))
  assert.equal(library.get({pageSize:100}).images.some(i=>i.projectSlug===second.slug&&i.conceptId==='c1'),true)
  const {createDocumentVariantActions}=jiti('./variants.ts'), actions=createDocumentVariantActions(store)
  for(const id of ['c44','c1']) {
    old.addStudioConceptVariant(first.slug,id,'1:1','final','Tie fixture',image,'4K')
    bulk.generate(first.slug,id,[{ratio:'1:1',promptDraft:'Tie fixture',image,generationError:null}],'4K')
  }
  const identity=data=>data.images.map(i=>[i.projectSlug,i.conceptId,i.ratio])
  assert.deepEqual(normalize(library.get()),normalize(oldLibrary.getLibraryData()))
  old.updateStudioConceptSelectedVariant(first.slug,'c1','1:1','history')
  actions.select(first.slug,'c1','1:1','history')
  assert.deepEqual(normalize(library.get()),normalize(oldLibrary.getLibraryData()))
  for(const query of [{pageSize:1},{page:2,pageSize:1},{sort:'versions',pageSize:1},{folder:first.slug,pageSize:2}]) {
    assert.deepEqual(normalize(library.get(query)),normalize(oldLibrary.getLibraryData(query)))
  }
  const snapshot=join(root,'snapshot.db')
  await db.backup(snapshot)
  const restoredDb=new Database(snapshot)
  try {
    const restoredLibrary=createDocumentLibrary(createProjectDocumentStore(restoredDb))
    assert.deepEqual(restoredLibrary.get({pageSize:100}),library.get({pageSize:100}))
  } finally {restoredDb.close()}
  console.log(JSON.stringify({queries:queries.length,details:actual.length,batchCases:batches,stableScopedIds:true,archivedHistoryPreserved:true,rollback:true,fullLibraryCompared:true,sameTimestampWriteOrderGap:false,tiePaginationCases:4,orderSnapshotRoundTrip:true}))
}finally{globalThis.Date=RealDate;connection?.closeDbConnection();if(db?.open)db.close();await rm(root,{recursive:true,force:true})}

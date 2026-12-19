import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, mkdir, writeFile, rm, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createHash } from 'node:crypto'
import sharp from 'sharp'
import Database from 'better-sqlite3'
import { createJiti } from 'jiti'
import { createError } from 'h3'
import ts from 'typescript'
const root=await mkdtemp(join(tmpdir(),'document-public-repository-'))
process.env.IMAGE_STUDIO_DB_PATH=join(root,'normalized.db')
globalThis.createError=createError
const RealDate=Date
globalThis.Date=class extends RealDate{constructor(...args){super(...(args.length?args:['2026-12-11T02:00:00.789Z']))}}
let workspace,connection,raw
try {
  execFileSync('node',['node_modules/drizzle-kit/bin.cjs','migrate'],{stdio:'pipe'})
  const jiti=createJiti(import.meta.url),old=jiti('../../tests/fixtures/normalized/server/utils/studio/repository.ts')
  connection=jiti('../../tests/fixtures/normalized/server/db/client.ts');raw=new Database(process.env.IMAGE_STUDIO_DB_PATH)
  const {openDocumentWorkspace}=jiti('./bootstrap.ts'),{createDocumentRepository}=jiti('./repository.ts'),{createDocumentLibrary}=jiti('./library.ts')
  workspace=openDocumentWorkspace(join(root,'document'),{migrationsFolder:resolve('server/db/migrations')})
  const current=createDocumentRepository(workspace)
  assert.deepEqual(Object.keys(current).sort(),Object.keys(old).filter(key=>typeof old[key]==='function' && !['addStudioConceptVariant','markStudioConceptFormatGenerationFailed'].includes(key)).sort())
  const brief={projectName:'Alpha',goal:'Goal',conceptCount:1,mediaChannels:['Web'],aspectRatios:['1:1','9:16']}
  const slugs=[]
  for(const projectName of ['Alpha','Beta','Béta','Empty','Zeta','Gamma','Delta','Last']) {
    const expected=await old.createStudioProject({...brief,projectName})
    assert.deepEqual(await current.createStudioProject({...brief,projectName}),expected)
    slugs.push(expected.slug)
  }
  const slug=slugs[0],uploads=join(root,'document/uploads/generated');await mkdir(uploads,{recursive:true})
  const bytes=await sharp({create:{width:4,height:3,channels:3,background:'#56789a'}}).png().toBuffer()
  await writeFile(join(uploads,'original.png'),bytes);await writeFile(join(uploads,'thumb.webp'),await sharp(bytes).webp().toBuffer())
  const image={imageUrl:'/uploads/generated/original.png',thumbnailUrl:'/uploads/generated/thumb.webp',imageMimeType:'image/png',imageFileSize:bytes.length,imageWidth:4,imageHeight:3,imageHash:createHash('sha256').update(bytes).digest('hex')}
  const variant=(id,mode='final')=>({id,label:id,mode,prompt:'Fixture',createdAt:'2020-01-01T00:00:00.333Z',...image})
  const format=(ratio,id,mode='final')=>({ratio,isPreviewSource:false,promptDraft:'Draft',generationError:null,activeVariantId:id,variants:[variant(id,mode)]})
  const concept=(id,formats=[format('1:1',id+'-v')])=>({id,title:id,subtitle:'Subtitle',rationale:'Reason',selectedRatio:'1:1',approvedAt:null,formats})
  const calls=[]
  function compare(){
    for(const s of slugs) assert.deepEqual(current.getStudioProjectBySlug(s),old.getStudioProjectBySlug(s))
    assert.deepEqual(current.listStudioProjects(),old.listStudioProjects())
    for(const page of [1,2,999,0,-1,1.5,NaN]) for(const size of [1,2,6]) assert.deepEqual(current.listPaginatedStudioProjects(page,size),old.listPaginatedStudioProjects(page,size))
  }
  function pair(name,args,error=false){
    const before=current.getStudioProjectBySlug(slug)
    const run=fn=>{try{return{value:fn(...args)}}catch(e){return{error:{status:e.statusCode,message:e.statusMessage||e.message}}}}
    // Compare both retired single-result calls against the current batch API.
    let actual = current[name]
    if (name === 'addStudioConceptVariant') {
      actual = (slug, id, ratio, mode, promptDraft, image, resolution, reviewSourceId) =>
        current.saveStudioConceptGeneratedVariants(slug, id, [{ratio, promptDraft, image, reviewSourceId, generationError:null}], resolution, mode)
    }
    if (name === 'markStudioConceptFormatGenerationFailed') {
      actual = (slug, id, ratio, promptDraft, generationError) =>
        current.saveStudioConceptGeneratedVariants(slug, id, [{ratio, promptDraft, image:null, generationError}], '4K')
    }
    assert.deepEqual(run(actual),run(old[name]),name)
    compare();if(error)assert.deepEqual(current.getStudioProjectBySlug(slug),before)
    calls.push(name)
  }
  pair('saveStudioConcepts',[slug,[concept('first',[format('9:16','wide','preview'),format('1:1','square')]),concept('second')]])
  for(const s of slugs.slice(1,3)) pair('saveStudioConcepts',[s,[concept('fixture',[format('1:1','only-preview','preview')])]])
  pair('getStudioConceptById',[slug,'first'])
  pair('updateStudioProjectBrief',[slug,{...brief,projectName:'Renamed',goal:'New goal'}])
  pair('updateStudioConceptSelectedVariant',[slug,'first','1:1','square'])
  pair('updateStudioConceptFormatPrompt',[slug,'first','1:1','  raw prompt  '])
  pair('markStudioConceptFormatGenerationFailed',[slug,'first','1:1','Retry','Fixture failure'])
  pair('addStudioConceptVariant',[slug,'first','1:1','final','Final',image,'4K','square'])
  pair('saveStudioConceptGeneratedVariants',[slug,'first',[{ratio:'1:1',promptDraft:'Again',image,generationError:null},{ratio:'9:16',promptDraft:'Failed',image:null,generationError:'Fixture failure'}],'4K'])
  pair('reviewStudioVariant',[slug,{conceptId:'first',ratio:'1:1',variantId:'square',rating:'good'}])
  pair('appendStudioConcepts',[slug,[concept('appended')]])
  pair('appendStudioConcepts',['missing',[]])
  pair('discardStudioConcept',[slug,'appended'])
  pair('reviewStudioVariant',[slug,{conceptId:'second',ratio:'1:1',variantId:'second-v',rating:'bad'}])
  pair('discardBadStudioConcepts',[slug,['second']])
  for(const [name,args] of [['getStudioProjectBySlug',['missing']],['getStudioConceptById',[slug,'missing']],['updateStudioProjectBrief',['missing',{}]],['updateStudioConceptSelectedVariant',[slug,'first','4:5','square']],['addStudioConceptVariant',[slug,'first','1:1','final','Prompt',image,'4K','missing']],['discardStudioConcept',[slug,'missing']],['discardBadStudioConcepts',[slug,[]]]]) pair(name,args,true)
  const library=()=>createDocumentLibrary(workspace.store)
  const before=library().get({pageSize:100}).images.find(i=>i.projectSlug===slug&&i.conceptId==='first'&&i.ratio==='1:1')
  pair('saveStudioConcepts',[slug,[concept('first',[format('9:16','wide')])]])
  assert.throws(()=>library().detail(before.id),e=>e.statusCode===404)
  pair('saveStudioConcepts',[slug,[concept('first',[format('1:1','reborn'),format('9:16','wide')])]])
  const after=library().get({pageSize:100}).images.find(i=>i.projectSlug===slug&&i.conceptId==='first'&&i.ratio==='1:1')
  assert.notEqual(after.id,before.id)
  assert.throws(()=>library().detail(before.id),e=>e.statusCode===404)
  const rebound=workspace.store.formatId(slug,'first','1:1')
  pair('discardStudioConcept',[slug,'first'])
  pair('saveStudioConcepts',[slug,[concept('first',[format('1:1','reborn'),format('9:16','wide')])]])
  assert.equal(workspace.store.formatId(slug,'first','1:1'),rebound)
  const oldOrders=workspace.database.prepare('SELECT * FROM document_format_order ORDER BY id').all()
  const sequence=workspace.database.prepare("SELECT * FROM sqlite_sequence WHERE name='document_format_order'").all()
  workspace.database.exec("CREATE TRIGGER fail_identity BEFORE UPDATE ON project_documents BEGIN SELECT RAISE(ABORT,'identity rollback'); END")
  assert.throws(()=>current.saveStudioConcepts(slug,[concept('must-rollback')]),/identity rollback/)
  assert.deepEqual(workspace.database.prepare('SELECT * FROM document_format_order ORDER BY id').all(),oldOrders)
  assert.deepEqual(workspace.database.prepare("SELECT * FROM sqlite_sequence WHERE name='document_format_order'").all(),sequence)
  workspace.database.exec('DROP TRIGGER fail_identity')
  compare()
  const archive=join(root,'roundtrip.zip');await workspace.backups.exportZip(archive);await workspace.backups.restoreZip(archive)
  assert.equal(workspace.store.formatId(slug,'first','1:1'),rebound)
  pair('updateStudioConceptFormatPrompt',[slug,'first','1:1','After restore'])
  // Exercise the actual page guard with delayed success and error responses.
  const page=await readFile('app/pages/library.vue','utf8'),script=page.match(/<script setup[^>]*>([\s\S]*?)<\/script>/)[1]
  const ast=ts.createSourceFile('library.ts',script,ts.ScriptTarget.Latest,true)
  const declaration=ast.statements.find(node=>ts.isFunctionDeclaration(node)&&node.name?.text==='openDetail')
  const code=ts.transpileModule(declaration.getText(ast),{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText
  const selectedVersionId={value:null},selectedImage={value:null},detailErrorMessage={value:''},pending=[]
  const fetch=()=>new Promise((resolve,reject)=>pending.push({resolve,reject}))
  const openDetail=new Function('selectedVersionId','selectedImage','detailErrorMessage','$fetch','getRequestErrorMessage',code+';return openDetail')(selectedVersionId,selectedImage,detailErrorMessage,fetch,()=> 'stale error')
  const oldRequest=openDetail(before),newRequest=openDetail(after)
  pending[1].resolve({image:after});await newRequest;pending[0].resolve({image:before});await oldRequest
  assert.equal(selectedImage.value.id,after.id)
  const oldError=openDetail(before),newSuccess=openDetail(after)
  pending[3].resolve({image:after});await newSuccess;pending[2].reject(Error('late failure'));await oldError
  assert.equal(detailErrorMessage.value,'');assert.equal(selectedImage.value.id,after.id)
  console.log(JSON.stringify({publicExports:Object.keys(current).length,pairedCalls:calls.length,projectListCases:21,normalResultsAndErrors:true,newIdentityAfterReinsert:true,identityRetainedWhenArchived:true,identityRollback:true,identityBackupRoundTrip:true,repositorySurvivesRestore:true,actualUiStaleSuccessAndErrorIgnored:true}))
}finally{globalThis.Date=RealDate;workspace?.close();connection?.closeDbConnection();raw?.close();await rm(root,{recursive:true,force:true})}

import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { writeFile } from 'node:fs/promises'
import { createJiti } from 'jiti'
import { ref, computed, reactive, watch, nextTick } from 'vue'
const jiti=createJiti(import.meta.url,{alias:{'#shared':resolve('shared')}})
const {createRegenerationRunner}=jiti('../app/utils/studio-regenerations.ts')
const {useStudioReview}=jiti('../app/composables/useStudioReview.ts')
const errors=jiti('../app/utils/http-errors.ts')
const clone=value=>JSON.parse(JSON.stringify(value))
const pause=async()=>{for(let i=0;i<40;i++)await Promise.resolve();await nextTick()}
const variant=id=>({id,label:id,mode:'final',prompt:'Draft',imageUrl:'/uploads/generated/fixture.png',thumbnailUrl:'/uploads/generated/fixture.webp',createdAt:'2026-01-01T00:00:00.000Z',reviewRating:null})
const concept=id=>({id,title:`Concept ${id}`,subtitle:'Subtitle',rationale:'Fixture',selectedRatio:'1:1',approvedAt:null,formats:[{ratio:'1:1',isPreviewSource:false,promptDraft:'Draft',generationError:null,activeVariantId:'old',variants:[variant('old'),variant('known')]}]})
const result=(id='c1',existing=false)=>{const c=concept(id);if(!existing)c.formats[0].variants.push(variant('new'));c.formats[0].activeVariantId=existing?'known':'new';return{concept:c}}
async function run(module,scenario){
 const stops=[],trace=[],pending=[],snapshots=[]
 const seed={id:1,slug:'fixture',brief:{projectName:'Fixture',resolution:'1K rapido',goal:'Goal',conceptCount:2,mediaChannels:['Web'],aspectRatios:['1:1']},concepts:[concept('c1'),concept('c2')],createdAt:'2026-01-01T00:00:00.000Z',updatedAt:'2026-01-01T00:00:00.000Z'}
 const route=reactive({params:{slug:'fixture'},query:{}}),tasks=ref([])
 const session={projectSlug:ref('fixture'),brief:ref(seed.brief),concepts:ref(seed.concepts),confirmedReviewRatings:ref({}),isGeneratingConcepts:ref(false),generationMessage:ref('')}
 session.setProject=p=>{session.projectSlug.value=p.slug;session.brief.value=p.brief;session.concepts.value=p.concepts}
 const fetcher=async(path,options)=>{trace.push(['fetch',path,clone(options||{})]);if(!options?.method)return{project:clone(seed)};return new Promise((resolve,reject)=>pending.push({path,resolve,reject}))}
 Object.assign(globalThis,{ref,computed,nextTick,watch:(...args)=>{const stop=watch(...args);stops.push(stop);return stop},useRoute:()=>route,useRouter:()=>({replace:async to=>{trace.push(['navigate',clone(to)]);if(to.query)route.query=to.query}}),useStudioSession:()=>session,useStudioReview,useNotifications:()=>({requestPermission:async()=>trace.push(['permission']),notify:async(...args)=>trace.push(['notify',...args])}),useStudioRegenerations:()=>({regenerationTasks:tasks,runRegeneration:createRegenerationRunner(tasks,request=>fetcher('/api/studio/regenerate-variant',{method:'POST',body:request})).run}),$fetch:fetcher,...errors})
 const editor=await module.useStudioConceptEditor();await pause()
 const state=()=>({concepts:clone(editor.concepts.value),tasks:clone(tasks.value).map(({id,startedAt,...rest})=>rest),loading:editor.isVariantLoading('c1','1:1'),error:editor.generationError('c1','1:1'),sessionError:editor.sessionError.value,reviewError:editor.reviewError.value,reviewMessage:editor.reviewMessage.value,reviewRegenerationError:editor.reviewRegenerationError.value,reviewRegeneratingCount:editor.reviewRegeneratingCount.value,confirmed:clone(session.confirmedReviewRatings.value)})
 const capture=()=>snapshots.push(state())
 const stale=()=>{route.params.slug='other';session.concepts.value=[concept('other')]}
 try{
  if (scenario.bulk) {
   editor.selectVariant('c1','1:1','known')
   editor.selectVariant('c1','1:1','old')
   await pause()
   pending.shift().resolve({ok:true})
   await pause()
   const discard = editor.discardBadConcepts(['c1'])
   await pause()
   assert.equal(pending.length,1)
   assert.match(pending[0].path,/select-variant$/)
   if (scenario.fail) pending.shift().reject(new Error('selection offline'))
   else pending.shift().resolve({ok:true})
   await pause()
   if (!scenario.fail) {
    assert.match(pending[0].path,/discard-bad$/)
    pending.shift().resolve({discardedConceptIds:['c1']})
   }
   assert.equal(await discard,!scenario.fail)
   assert.equal(pending.length,0)
   assert.equal(editor.discardingBadConcepts.value,false)
   assert.equal(Boolean(editor.discardBadError.value),!!scenario.fail)
   capture()
   return {trace,snapshots}
  }
  if (scenario.background) {
   editor.selectVariant('c1','1:1','known')
   editor.openPromptModal('c1')
   editor.modalPromptDraft.value = 'Edited fixture'
   editor.savePromptModal()
   editor.discardConcept('c2')
   await pause()
   assert.deepEqual(pending.map(item=>item.path.split('/').pop()), ['select-variant','discard'])
   capture()
   const [selection, discard] = pending.splice(0)
   discard.resolve({concepts: [concept('unrelated')]})
   if (scenario.fail) selection.reject(new Error('selection offline'))
   else selection.resolve({ok:true})
   await pause()
   assert.equal(pending.length,1)
   assert.match(pending[0].path,/concepts\/prompt$/)
   assert.deepEqual(editor.concepts.value.map(item=>item.id),['c1'])
   capture()
   const saved = result('c1',true)
   saved.concept.title = 'Saved fixture'
   if (scenario.fail) pending.shift().reject(new Error('prompt offline'))
   else pending.shift().resolve(saved)
   await pause()
   assert.equal(editor.concepts.value[0].title,scenario.fail?'Concept c1':'Saved fixture')
   if (scenario.fail) assert.ok(editor.sessionError.value)
   capture()
   return {trace,snapshots}
  }
  if(scenario.queue){editor.selectVariant('c1','1:1','old');await pause()}
  const execute=()=>scenario.review?editor.reviewRegenerateInline('c1','1:1','old'):editor.regenerateVariant('c1','2K')
  const work=execute();await pause();capture()
  const count=pending.length;execute();await pause();assert.equal(pending.length,count)
  if(scenario.review){
   assert.match(pending[0].path,/\/review$/)
   if(scenario.markFail||scenario.staleMark){if(scenario.staleMark)stale();const request=pending.shift();scenario.markFail?request.reject(new Error('Fixture mark offline')):request.resolve({rating:'bad'});await pause();assert.equal(pending.length,0);assert.equal(tasks.value.length,0);capture();return{trace,snapshots}}
   pending.shift().resolve({rating:'bad'});await pause();capture()
  }
  if(scenario.queue){assert.match(pending[0].path,/select-variant/);pending.shift().resolve({ok:true});await pause()}
  assert.equal(pending.length,1);assert.equal(pending[0].path,'/api/studio/regenerate-variant')
  if(scenario.overlap){const extra=editor.regenerateVariant('c2','1K');await pause();assert.equal(pending.length,2);pending[1].resolve(result('c2'));pending.splice(1,1);await extra;await pause();capture()}
  if(scenario.stale)stale()
  if(scenario.frozenOwner){session.projectSlug.value='other';session.concepts.value=[concept('c1')]}
  const request=pending.shift();scenario.fail?request.reject(new Error('Fixture offline')):request.resolve(result('c1',scenario.existing))
  await work;await pause();capture()
  if(scenario.retry){
   const task=tasks.value[0],id=task.id;assert.equal(task.status,'error')
   if(scenario.retryMarkFail){const undo=editor.reviewInline('c1','1:1','old','bad');await pause();pending.shift().resolve({rating:null});await undo;await pause()}
   route.query={taskFocus:'retry',retryRegeneration:id};await pause();capture()
   assert.equal(pending.length,1)
   if(scenario.retryMarkFail){assert.match(pending[0].path,/\/review$/);pending.shift().reject(new Error('Fixture retry mark offline'));await pause();assert.equal(pending.length,0);assert.equal(tasks.value[0].status,'error')}
   else {assert.equal(pending[0].path,'/api/studio/regenerate-variant');pending.shift().resolve(result());await pause();assert.equal(tasks.value[0].status,'ready')}
   assert.equal(tasks.value[0].id,id);capture()
  }
  return{trace,snapshots}
 }finally{for(const stop of stops)stop()}
}
const scenarios=[{}, {fail:true},{stale:true},{existing:true},{queue:true},{overlap:true},
 {review:true},{review:true,fail:true},{review:true,stale:true},{review:true,existing:true},{review:true,markFail:true},{review:true,staleMark:true},
 {fail:true,retry:true},{review:true,fail:true,retry:true},{review:true,fail:true,retry:true,retryMarkFail:true}]
const before=jiti('../tests/fixtures/editor-before.ts'),after=jiti('../app/composables/useStudioConceptEditor.ts'),results=[]
for(const scenario of [...scenarios,{bulk:true},{bulk:true,fail:true},{background:true},{background:true,fail:true}]){const expected=await run(before,scenario),actual=await run(after,scenario);assert.deepEqual(actual,expected,JSON.stringify(scenario));results.push({scenario,...actual})}
const ownerBefore=jiti('../tests/fixtures/editor-owner-before.ts')
for(const scenario of [{frozenOwner:true},{review:true,frozenOwner:true}]){
 const legacy=await run(ownerBefore,scenario),fixed=await run(after,scenario)
 assert.equal(legacy.snapshots.at(-1).concepts[0].formats[0].activeVariantId,'new','checkpoint reproduces wrong-owner application')
 assert.equal(fixed.snapshots.at(-1).concepts[0].formats[0].activeVariantId,'old','foreign response leaves destination unchanged')
 results.push({scenario,...fixed})
}
if(process.env.EDITOR_REGENERATION_PATH)await writeFile(process.env.EDITOR_REGENERATION_PATH,JSON.stringify(results,null,2))
console.log(JSON.stringify({publicRegenerationCases:scenarios.length,backgroundCases:2,bulkCases:2,activeProjectOwner:true,realReviewController:true,success:true,failures:true,reviewBeforeProvider:true,failedReviewPreventsProvider:true,retryIdentity:true,queueOrder:true,independentOverlap:true,staleResponses:true,oldHistorySemantics:true,notifications:true,providerCalls:0}))

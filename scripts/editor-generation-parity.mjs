import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { writeFile } from 'node:fs/promises'
import { createJiti } from 'jiti'
import { ref, computed, reactive, watch, nextTick } from 'vue'
const jiti = createJiti(import.meta.url,{alias:{'#shared':resolve('shared')}})
const {createRegenerationRunner}=jiti('../app/utils/studio-regenerations.ts')
const errors=jiti('../app/utils/http-errors.ts')
const clone=value=>JSON.parse(JSON.stringify(value))
const pause=async()=>{for(let i=0;i<20;i++)await Promise.resolve();await nextTick()}
const variant=(id,mode='preview')=>({id,label:id,mode,prompt:'Draft',imageUrl:'/uploads/generated/fixture.png',thumbnailUrl:'/uploads/generated/fixture.webp',createdAt:'2026-01-01T00:00:00.000Z'})
const concept=(id='c1')=>({id,title:`Concept ${id}`,subtitle:'Subtitle',rationale:'Fixture',selectedRatio:'1:1',approvedAt:null,formats:[{ratio:'1:1',isPreviewSource:false,promptDraft:'Draft',generationError:null,activeVariantId:'old',variants:[variant('old')]},{ratio:'9:16',isPreviewSource:false,promptDraft:'Draft',generationError:null,activeVariantId:null,variants:[]}]})
const project=()=>({id:1,slug:'fixture',brief:{projectName:'Fixture',goal:'Goal',resolution:'1K rapido',conceptCount:1,mediaChannels:['Web'],aspectRatios:['1:1','9:16']},concepts:[concept()],createdAt:'2026-01-01T00:00:00.000Z',updatedAt:'2026-01-01T00:00:00.000Z'})
function response(operation,partial=false){const c=concept();const index=operation==='formats'?1:0;const format=c.formats[index];format.activeVariantId='new';format.variants.push(variant('new',operation==='formats'?'preview':'final'));if(partial)c.formats[1].generationError='Fixture partial failure';return operation==='concepts'?{concepts:[{...c,id:'c2',title:'Concept c2'}]}:{concept:c}}
async function run(module,scenario){
 const stops=[],trace=[],pending=[];const seed=project();const route=reactive({params:{slug:'fixture'},query:{}})
 const tasks=ref([]);const session={projectSlug:ref('fixture'),brief:ref(seed.brief),concepts:ref(seed.concepts),confirmedReviewRatings:ref({}),isGeneratingConcepts:ref(false),generationMessage:ref(''),setProject(p){this.projectSlug.value=p.slug;this.brief.value=p.brief;this.concepts.value=p.concepts}}
 // setProject is destructured by the editor.
 session.setProject=p=>{session.projectSlug.value=p.slug;session.brief.value=p.brief;session.concepts.value=p.concepts}
 const fetcher=async(url,options)=>{trace.push(['fetch',url,clone(options||{})]);if(!options?.method)return{project:clone(seed)};return new Promise((resolve,reject)=>pending.push({url,resolve,reject}))}
 Object.assign(globalThis,{ref,computed,nextTick,watch:(...args)=>{const stop=watch(...args);stops.push(stop);return stop},useRoute:()=>route,useRouter:()=>({replace:async to=>{trace.push(['navigate',clone(to)]);if(to.query)route.query=to.query}}),useStudioSession:()=>session,useNotifications:()=>({requestPermission:async()=>{trace.push(['permission'])},notify:async(...args)=>{trace.push(['notify',...args])}}),useStudioRegenerations:()=>({regenerationTasks:tasks,runRegeneration:createRegenerationRunner(tasks,request=>fetcher('/api/studio/regenerate-variant',{method:'POST',body:request})).run}),useStudioReview:()=>({recordReviewBatch:items=>trace.push(['reviewBatch',items.map(x=>x.id)]),mergeReviewConcept:x=>x,reviewSaving:ref(false),reviewError:ref(''),clearRegenerationError:(...args)=>trace.push(['clearReviewError',...args]),reviewMarkRegenerationSourceBad:async()=>true}),$fetch:fetcher,...errors})
 const editor=await module.useStudioConceptEditor();await pause()
 const state=()=>({concepts:clone(editor.concepts.value),tasks:clone(tasks.value).map(({id,startedAt,...rest})=>rest),loading:editor.isVariantLoading('c1','1:1'),finalizing:editor.isFinalizing('c1','1:1'),pending:editor.isPendingFormatsLoading('c1'),more:editor.loadingMoreConcepts.value,error:editor.generationError('c1','1:1'),moreError:editor.moreConceptError.value})
 const snapshots=[]
 try{
  if (scenario.exports) {
   const format = editor.concepts.value[0].formats[0]
   let reads = 0
   format.variants = Array.from({length:5000}, (_,i)=>({
    ...variant(String(i),'final'), get id() { reads++; return String(i) }
   }))
   format.activeVariantId = '4999'
   reads = 0
   const counts = () => ({...editor.exportCounts.value, reviewed:editor.exportHasReviews.value})
   const initial = counts()
   const visits = reads
   format.variants.at(-1).reviewRating = 'bad'
   const bad = counts()
   format.variants.at(-1).reviewRating = 'good'
   const good = counts()
   format.activeVariantId = 'missing'
   return {visits, initial, bad, good, missing:counts()}
  }
  if(scenario.queue){editor.selectVariant('c1','1:1','old');await pause();assert.equal(pending.length,1)}
  const operation=scenario.operation
  const execute=()=>operation==='final'?editor.finalizeVariant('c1'):operation==='formats'?editor.generatePendingFormats('c1'):editor.generateMoreConcepts()
  if(scenario.guard)editor.promptDrafts.value.c1='Edited prompt'
  const work=execute();await pause();snapshots.push(state())
  if(scenario.guard){await work;assert.equal(pending.length,0);return{trace,snapshots}}
  if(scenario.overlap){const extra=execute();await pause();assert.equal(pending.length,2);const result=response('concepts');result.concepts[0].id='c3';pending[1].resolve(result);pending.splice(1,1);await extra;await pause();snapshots.push(state())}
  if(operation!=='concepts'){const count=pending.length;await execute();await pause();assert.equal(pending.length,count)}
  if(scenario.queue){assert.match(pending[0].url,/select-variant/);pending.shift().resolve({ok:true});await pause();assert.equal(pending.length,1)}
  assert.equal(pending.length,1)
  if(scenario.stale){route.params.slug='other';session.concepts.value=[concept('other')];await pause()}
  if(scenario.fail)pending.shift().reject(new Error('Fixture offline'));else pending.shift().resolve(response(operation,scenario.partial))
  await work;await pause();snapshots.push(state())
  if(scenario.retry){const task=tasks.value[0];assert.equal(task.status,'error');route.query={taskFocus:'retry',retryRegeneration:task.id};await pause();assert.equal(pending.length,1);assert.equal(pending[0].url,'/api/studio/regenerate-variant');pending.shift().resolve(response('final'));await pause();assert.equal(tasks.value[0].status,'ready');snapshots.push(state());for(const event of trace)if(event[0]==='navigate'&&event[1]?.query)delete event[1].query.retryRegeneration}
  return{trace,snapshots}
 }finally{for(const stop of stops)stop()}
}
const before=jiti('../tests/fixtures/editor-before.ts'),after=jiti('../app/composables/useStudioConceptEditor.ts')
const {visits:baselineReads,...expected} = await run(before,{exports:true})
const {visits:currentReads,...actual} = await run(after,{exports:true})
assert.deepEqual(actual,expected)
assert.equal(baselineReads,20000)
assert.equal(currentReads,5000)
const scenarios=[]
for(const operation of ['final','formats','concepts'])for(const kind of ['happy','fail','partial','stale'])scenarios.push({operation,[kind]:true})
scenarios.push({operation:'final',queue:true},{operation:'final',fail:true,retry:true},{operation:'concepts',overlap:true},{operation:'final',guard:true})
const results=[]
for(const scenario of scenarios){const a=await run(before,scenario);const b=await run(after,scenario);assert.deepEqual(b,a,JSON.stringify(scenario));results.push({scenario,...b})}
if(process.env.EDITOR_PARITY_PATH)await writeFile(process.env.EDITOR_PARITY_PATH,JSON.stringify(results,null,2))
console.log(JSON.stringify({baselineReads,currentReads,publicEditorCases:scenarios.length,happy:true,failures:true,partial:true,retry:true,staleResponses:true,sameConceptBlocked:true,queueOrder:true,overlap:true,promptGuard:true,notifications:true,providerCalls:0}))

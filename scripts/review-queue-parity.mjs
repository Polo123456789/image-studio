import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { parse } from '@vue/compiler-sfc'
import ts from 'typescript'
import { computed,ref,reactive,watch,nextTick,effectScope } from 'vue'
const mapping={scope:'reviewScope',hasLatestBatch:'reviewHasLatestBatch',projectName:'brief',entries:'reviewEntries',pending:'reviewPending',available:'reviewAvailable',current:'reviewCurrent',saving:'reviewSaving',message:'reviewMessage',canUndo:'reviewCanUndo',regeneratingCount:'reviewRegeneratingCount',canRegenerate:'reviewCanRegenerate'}
async function compile(path){const d=parse(await readFile(path,'utf8')).descriptor;const ast=ts.createSourceFile(path,d.scriptSetup.content,ts.ScriptTarget.Latest,true);return ts.transpileModule(ast.statements.filter(n=>!ts.isImportDeclaration(n)).map(n=>n.getText(ast)).join('\n')+'\nreturn {onKeydown,dialog,imageReady,imageFailed,mobileOptions,queuePreview,stats,errorValue:()=>'+(d.scriptSetup.content.includes('const error = computed')?'error.value':'props.error')+'}',{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText}
const parent=parse(await readFile('tests/fixtures/review-queue-before/page.vue','utf8')).descriptor.template.content
const parentError=parent.slice(parent.indexOf('<StudioReviewQueue')).match(/:error="([^"]+)"/)[1]
const handlers=Object.fromEntries([...parent.slice(parent.indexOf('<StudioReviewQueue'),parent.indexOf('/>',parent.indexOf('<StudioReviewQueue'))).matchAll(/@([\w-]+)="([^"]+)"/g)].map(x=>[x[1],x[2]]))
async function run(code,after,scenario){
 const scope=effectScope(),events=[],stops=[],mount=[],unmount=[]
 const entry={key:'one',conceptTitle:'Concept',conceptIndex:0,ratio:'1:1',variant:{id:'one',label:'Current',imageUrl:'/fixture.png',createdAt:'2026-01-01T00:00:00Z'}}
 const raw={brief:{projectName:'Fixture'},reviewScope:ref('all'),reviewHasLatestBatch:ref(true),reviewEntries:ref([entry]),reviewPending:ref([entry]),reviewAvailable:ref([entry]),reviewCurrent:ref(scenario.complete?undefined:entry),reviewSaving:ref(Boolean(scenario.saving)),reviewError:ref(''),reviewRegenerationError:ref(''),reviewMessage:ref(''),reviewCanUndo:ref(true),reviewRegeneratingCount:ref(0),reviewCanRegenerate:ref(!scenario.noRegenerate)}
 for(const name of ['closeReview','openReview','reviewUndo','reviewSkip','reviewRegenerate','reviewRate','setReviewScope'])raw[name]=(...args)=>{events.push([name,...args]);return Promise.resolve()}
 const session=reactive(raw),legacy=reactive({})
 function sync(){for(const[k,v]of Object.entries(mapping))legacy[k]=k==='projectName'?session.brief.projectName:session[v];legacy.error=new Function('ctx',`with(ctx){return (${parentError})}`)(session)}
 sync()
 const props=after?{session}:legacy
 const emit=(name,...args)=>{const expression=handlers[name];assert.ok(expression,name);const result=new Function('ctx','$event',`with(ctx){return (${expression})}`)(session,args[0]);if(typeof result==='function')result(...args)}
 const context={ref,computed,watch:(...args)=>{const stop=watch(...args);stops.push(stop);return stop},nextTick,defineProps:()=>props,defineEmits:()=>emit,useBodyScrollLock:fn=>events.push(['lock',fn()]),onMounted:fn=>mount.push(fn),onBeforeUnmount:fn=>unmount.push(fn),document:{activeElement:{}}}
 const api=scope.run(()=>new Function(...Object.keys(context),code)(...Object.values(context)))
 api.dialog.value={showModal:()=>events.push(['showModal']),focus:()=>events.push(['focus']),close:()=>events.push(['closeDialog']),contains:()=>Boolean(scenario.inside)}
 for(const fn of mount)fn();api.imageReady.value=!scenario.notReady
 let prevented=0
 const event={key:scenario.key||'ArrowRight',code:scenario.space?'Space':'',repeat:Boolean(scenario.repeat),defaultPrevented:Boolean(scenario.prevented),ctrlKey:Boolean(scenario.ctrl),metaKey:Boolean(scenario.meta),shiftKey:Boolean(scenario.shift),altKey:Boolean(scenario.alt),target:{closest:selector=>selector.startsWith('input')?Boolean(scenario.editable):Boolean(scenario.button)},preventDefault:()=>prevented++}
 await api.onKeydown(event);await nextTick()
 if(scenario.lifecycle){raw.reviewCurrent.value={...entry,key:'two'};sync();await nextTick();await nextTick();raw.reviewSaving.value=true;sync();await nextTick();raw.reviewSaving.value=false;sync();await nextTick();await nextTick()}
 const errors=[]
 for(const [saved,generated]of [['Storage failure','Generation failure'],['','Generation failure'],['','']]){raw.reviewError.value=saved;raw.reviewRegenerationError.value=generated;sync();await nextTick();errors.push(api.errorValue())}
 const result={errors,events,prevented,ready:api.imageReady.value,failed:api.imageFailed.value,queue:api.queuePreview.value,stats:api.stats.value}
 for(const fn of unmount)fn();for(const stop of stops)stop();scope.stop();return JSON.parse(JSON.stringify(result))
}
const cases=[{},{key:'ArrowLeft'},{key:'r'},{key:'R'},{key:' ',space:true},{key:'z',ctrl:true},{key:'z',meta:true},{key:'z',ctrl:true,shift:true},{key:'ArrowRight',saving:true},{key:'r',noRegenerate:true},{key:'ArrowRight',notReady:true},{key:'r',notReady:true},{key:' ',space:true,notReady:true},{editable:true},{button:true,key:' ',space:true},{repeat:true},{prevented:true},{alt:true},{ctrl:true},{key:'Enter',complete:true},{key:'Enter',complete:true,button:true},{key:'z',ctrl:true,saving:true},{lifecycle:true},{lifecycle:true,inside:true}]
const before=await compile('tests/fixtures/review-queue-before/queue.vue'),after=await compile('app/components/studio/StudioReviewQueue.vue'),results=[]
for(const scenario of cases){const original=await run(before,false,scenario),current=await run(after,true,scenario);assert.deepEqual(current,original,JSON.stringify(scenario));results.push({scenario,...current})}
if(process.env.REVIEW_QUEUE_PARITY_PATH)await writeFile(process.env.REVIEW_QUEUE_PARITY_PATH,JSON.stringify(results,null,2))
console.log(JSON.stringify({cases:results.length,actualQueueSetup:true,actualParentForwarders:true,keyboardGuards:true,focusAndImageReset:true,scrollAndDialogLifecycle:true,providerCalls:0}))

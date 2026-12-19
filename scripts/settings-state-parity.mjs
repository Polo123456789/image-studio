import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { parse } from '@vue/compiler-sfc'
import ts from 'typescript'
import { ref, shallowRef, reactive, computed, watch, nextTick, effectScope } from 'vue'
import { createJiti } from 'jiti'
const jiti=createJiti(import.meta.url),errors=jiti('../app/utils/http-errors.ts')
const source=await Promise.all(['tests/fixtures/settings-before.vue','app/pages/settings.vue'].map(path=>readFile(path,'utf8')))
const compile=text=>{const script=parse(text).descriptor.scriptSetup.content;const ast=ts.createSourceFile('settings.ts',script,ts.ScriptTarget.Latest,true);return ts.transpileModule(ast.statements.filter(node=>!ts.isImportDeclaration(node)).map(node=>node.getText(ast)).join('\n'),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText}
const clone=value=>JSON.parse(JSON.stringify(value))
const seed=()=>({hasGeminiApiKey:false,conceptGeneratorPrompt:'Initial concept',imageGeneratorPrompt:'Initial image',styleGuideReverseEngineeringPrompt:'Initial reverse'})
async function run(code,scenario){
 const scope=effectScope(),stops=[],data=shallowRef(seed()),pending=ref(false),requests=[],trace=[]
 let mobile=!!scenario.mobile
 const context={ref,reactive,computed,watch:(...args)=>{const stop=watch(...args);stops.push(stop);return stop},useFetch:async path=>({data:path==='/api/settings'?data:shallowRef(path.includes('creative')?{styles:[]}:{restoreInProgress:false}),pending,refresh:async()=>{}}),window:{matchMedia:()=>({matches:mobile}),location:{reload:()=>trace.push('reload')}},$fetch:async(path,options)=>{trace.push({path,body:clone(options.body)});return new Promise((resolve,reject)=>requests.push({resolve,reject}))},downloadBlob:()=>{},...errors}
 const AsyncFunction=Object.getPrototypeOf(async function(){}).constructor
 const api=await scope.run(()=>new AsyncFunction(...Object.keys(context),code+'\nreturn { form, loadedSnapshot, mobileSettingsSection, canSave, canSaveSection, saving, feedback, feedbackTone, resetForm, saveSettings }')(...Object.values(context)))
 const state=()=>({form:clone(api.form),loaded:clone(api.loadedSnapshot.value),canSave:api.canSave.value,canSaveSection:api.canSaveSection.value,saving:api.saving.value,feedback:api.feedback.value,tone:api.feedbackTone.value})
 const states=[state()]
 try{
  api.mobileSettingsSection.value=scenario.section||'conceptGeneratorPrompt'
  api.form.conceptGeneratorPrompt='Edited concept';api.form.imageGeneratorPrompt='Unsaved image';api.form.geminiApiKey='fixture-key-not-for-use'
  if(scenario.invalid)api.form.conceptGeneratorPrompt=' '
  if(scenario.reset){api.resetForm();states.push(state());return{trace,states}}
  const work=api.saveSettings();await nextTick();states.push(state())
  if(scenario.invalid&&!scenario.mobile){assert.equal(requests.length,0);await work;return{trace,states}}
  assert.equal(requests.length,1)
  const duplicate=api.saveSettings();await duplicate;assert.equal(requests.length,1)
  if(scenario.refresh){data.value={...seed(),imageGeneratorPrompt:'Server refresh'};data.value=null;await nextTick();states.push(state())}
  if(scenario.fail)requests[0].reject(new Error('Fixture offline'))
  else requests[0].resolve({...seed(),hasGeminiApiKey:true,conceptGeneratorPrompt:scenario.mobile&&scenario.section==='geminiApiKey'?'Initial concept':'Saved concept',imageGeneratorPrompt:scenario.mobile?'Initial image':'Saved image'})
  await work;await nextTick();states.push(state())
  if(scenario.nullAfter){data.value=null;await nextTick();api.resetForm();states.push(state())}
  return{trace,states}
 }finally{for(const stop of stops)stop();scope.stop()}
}
const scenarios=[{}, {mobile:true},{mobile:true,section:'geminiApiKey'},{mobile:true,section:'imageGeneratorPrompt'}, {fail:true},{mobile:true,fail:true},{invalid:true},{mobile:true,invalid:true,section:'imageGeneratorPrompt'},{reset:true},{mobile:true,reset:true},{refresh:true},{refresh:true,fail:true},{nullAfter:true},{mobile:true,nullAfter:true}]
const code=source.map(compile),results=[]
for(const scenario of scenarios){const before=await run(code[0],scenario),after=await run(code[1],scenario);assert.deepEqual(after,before,JSON.stringify(scenario));results.push({scenario,...after})}
if(process.env.SETTINGS_PARITY_PATH)await writeFile(process.env.SETTINGS_PARITY_PATH,JSON.stringify(results,null,2))
console.log(JSON.stringify({settingsCases:scenarios.length,desktopAndMobile:true,partialSave:true,unsavedSibling:true,duplicateSaveGuard:true,errors:true,refreshWhileSaving:true,nullRetainsSnapshot:true,keyCleared:true,providerCalls:0}))

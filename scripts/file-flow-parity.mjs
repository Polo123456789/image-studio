import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { parse } from '@vue/compiler-sfc'
import ts from 'typescript'
import { computed, ref, reactive, watch, nextTick, effectScope } from 'vue'
import { createCrudActionRunner } from '../app/utils/crud-action.ts'
import { getRequestErrorMessage } from '../app/utils/http-errors.ts'
import { formatAssetFileSize, prettifyAssetFilename } from '../app/utils/assets.ts'
const clone = x => JSON.parse(JSON.stringify(x))
const file = (name='a.png', type='image/png') => new File(['fixture-'+name], name, { type, lastModified: 123 })
const meta = x => ({ name:x.name, type:x.type, size:x.size, lastModified:x.lastModified })
async function compile(path, kind) {
  const raw = await readFile(path,'utf8'), source=path.endsWith('.vue') ? parse(raw).descriptor.scriptSetup.content : raw
  const ast=ts.createSourceFile(path,source,ts.ScriptTarget.Latest,true)
  const body=ast.statements.filter(n=>!ts.isImportDeclaration(n)&&!ts.isTypeAliasDeclaration(n)).map(n=>n.getText(ast)).join('\n').replace('export function useReverseEngineerStyleGuide','function useReverseEngineerStyleGuide')
  const result=kind==='reverse' ? 'useReverseEngineerStyleGuide()' : '{uploadName,uploadBrandId,selectedUploadFiles,uploading,isDragging,uploadModalError,fileInputRef,filePreviewUrl,resetUploadForm,handleClose,onFileChange,onDrop,submitUpload}'
  return ts.transpileModule(body+'\nreturn '+result,{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText
}
async function run(code,kind,scenario) {
  const events=[],requests=[],stops=[],unmount=[],prefetch=[],scope=effectScope();let urlIndex=0
  const props=reactive({open:false,brands:[]})
  const context={ref,reactive,computed,createCrudActionRunner,getRequestErrorMessage,formatAssetFileSize,prettifyAssetFilename,
    watch:(...args)=>{const stop=watch(...args);stops.push(stop);return stop},
    onBeforeUnmount:fn=>unmount.push(fn),onUnmounted:fn=>unmount.push(fn),onServerPrefetch:fn=>prefetch.push(fn),
    defineProps:()=>props,defineEmits:()=>((...args)=>events.push(['emit',...args])),
    useFetch:path=>({data:ref(path==='/api/settings'?{styleGuideReverseEngineeringPrompt:'Fixture master'}:{brands:[]})}),
    Date:{now:()=>1000},URL:{createObjectURL:f=>{const url='blob:fixture-'+(++urlIndex);events.push(['allocate',url,meta(f)]);return url},revokeObjectURL:url=>events.push(['revoke',url])},
    $fetch:(path,options)=>{events.push(['request',path,options]);return new Promise((resolve,reject)=>requests.push({resolve,reject}))},
    navigator:{clipboard:{writeText:async text=>events.push(['copy',text])}},setTimeout:()=>0
  }
  const api=scope.run(()=>new Function(...Object.keys(context),code)(...Object.values(context)))
  if(kind==='assets')api.fileInputRef.value={value:'chosen-file'}
  for(const fn of prefetch)await fn()
  const selected=()=>kind==='reverse'?api.selectedFiles.value.map(x=>({key:x.key,file:meta(x.file),url:x.previewUrl})):api.selectedUploadFiles.value.map(meta)
  const states=[]
  async function capture(){await nextTick();const values={};for(const [key,value]of Object.entries(api))if(value?.__v_isRef && !['selectedFiles','selectedUploadFiles','fileInputRef'].includes(key))values[key]=value.value;states.push(clone({values,selected:selected(),form:api.saveForm,input:api.fileInputRef?.value?.value}))}
  const choose=files=>{const input={files,value:'native-choice'};(kind==='reverse'?api.handleFileSelection:api.onFileChange)({target:input});events.push(['native-input-after',input.value])}
  const drop=files=>(kind==='reverse'?api.handleDrop:api.onDrop)({dataTransfer:{files}})
  const settle=(i,fail=false)=>fail?requests[i].reject(new Error('Fixture network failure')):requests[i].resolve(kind==='reverse'?{content:'Fixture generated '+i,name:'Fixture guide'}:{uploads:[]})
  const generate=()=>kind==='reverse'?api.generateGuide():api.submitUpload()
  try{
    await capture()
    if(scenario==='empty'){await generate();if(kind==='reverse')await api.saveGuide();await capture()}
    else if(scenario==='selection'){
      choose([file()]);await capture();choose([file('new.jpg','image/jpeg')]);await capture();drop([file('vector.svg','image/svg+xml'),file('plain.txt','text/plain')]);await capture();choose([file('bad.txt','text/plain')]);await capture();drop([]);await capture()
    }else if(scenario==='multiple'){
      choose([file(),file('b.webp','image/webp'),file('c.gif','image/gif')]);await capture()
      if(kind==='reverse'){for(let i=0;i<10;i++)drop([file('more'+i+'.png')]);await capture();api.removeFile(api.selectedFiles.value[0].key);await capture();api.clearFiles();await capture()}
      else{choose([file()]);await capture();props.open=true;await capture()}
    }else if(scenario==='duplicates'){
      choose([file()]);choose([file()]);await capture();if(kind==='reverse'){api.removeFile(api.selectedFiles.value[0].key);await capture()}
    }else if(scenario==='unmount'){
      choose([file()]);await capture();for(const fn of unmount)fn();await capture()
    }else{
      choose([file()]);await capture()
      if(kind==='reverse'){api.description.value='  Fixture context ';api.brandSelection.value='7'}else{api.uploadName.value='  Fixture name ';api.uploadBrandId.value='7'}
      const first=generate();await capture()
      if(scenario==='close-pending'&&kind==='assets'){api.handleClose();await capture()}
      if(scenario==='reset-pending'){(kind==='reverse'?api.resetInput:api.resetUploadForm)();await capture()}
      if(scenario==='replace-pending'){choose([file('replacement.jpg','image/jpeg')]);await capture()}
      if(scenario==='unmount-pending'){for(const fn of unmount)fn();await capture()}
      if(scenario==='overlap'){const second=generate();await capture();settle(1);await second;await capture()}
      settle(0,scenario==='failure'||scenario==='retry');await first;await capture()
      if(scenario==='retry'){const retry=generate();await capture();settle(1);await retry;await capture()}
      if(scenario==='save'&&kind==='reverse'){
        const save=api.saveGuide();await capture();requests[1].resolve({name:'Saved fixture'});await save;await capture()
      }
    }
    const normalized=[]
    for(const event of events){if(event[0]!=='request'){normalized.push(event);continue}const options=event[2];let body=options.body;if(body instanceof FormData){body=[];for(const[k,v]of options.body.entries())body.push([k,typeof v==='string'?v:{...meta(v),bytes:Buffer.from(await v.arrayBuffer()).toString('hex')}])}normalized.push(['request',event[1],{...options,body}])}
    return{events:normalized,states}
  }finally{for(const stop of stops)stop();scope.stop()}
}
const results=[]
for(const kind of ['assets','reverse']){
 const before=await compile('tests/fixtures/file-flows-before/'+(kind==='assets'?'upload.vue':'reverse.ts'),kind)
 const after=await compile(kind==='assets'?'app/components/assets/AssetUploadModal.vue':'app/composables/useReverseEngineerStyleGuide.ts',kind)
 const scenarios=['empty','selection','multiple','duplicates','unmount','success','failure','retry','reset-pending','replace-pending','unmount-pending','overlap',...(kind==='assets'?['close-pending']:['save'])]
 for(const scenario of scenarios){const expected=await run(before,kind,scenario),actual=await run(after,kind,scenario);assert.deepEqual(actual,expected,kind+': '+scenario);results.push({kind,scenario,...actual})}
}
if(process.env.FILE_FLOW_PARITY_PATH)await writeFile(process.env.FILE_FLOW_PARITY_PATH,JSON.stringify(results,null,2))
console.log(JSON.stringify({cases:results.length,realVueSetup:true,formDataBytes:true,previewLifetime:true,inputResetTiming:true,lateAndOverlappingResponses:true,providerCalls:0}))

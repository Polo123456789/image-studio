import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { parse } from '@vue/compiler-sfc'
import { baseParse, parserOptions, NodeTypes } from '@vue/compiler-dom'
import ts from 'typescript'
import { ref, reactive, watch, effectScope, nextTick } from 'vue'
const clone=x=>JSON.parse(JSON.stringify(x))
async function source(path){const raw=await readFile(path,'utf8');return parse(raw).descriptor}
function walk(node,fn){fn(node);for(const child of node.children||[])walk(child,fn)}
function events(template){const rows=[];walk(baseParse(template,parserOptions),node=>{if(node.type===NodeTypes.ELEMENT)for(const p of node.props)if(p.type===NodeTypes.DIRECTIVE&&p.name==='on')rows.push({tag:node.tag,event:p.arg.content,modifiers:p.modifiers.map(x=>typeof x==='string'?x:x.content),expression:p.exp.content})});return rows}
function execute(expression,scope,args=[]){const value=new Function('scope','$event','file','brand',`with(scope){return (${expression})}`)(scope,args[0],{key:'reference-key',file:{name:'reference.png',size:10},previewUrl:'blob:reference'},{id:7,name:'Fixture brand'});if(/^[\w.]+$/.test(expression)&&typeof value==='function')return value(...args);return value}
function session(trace){
 const initial={brandSelection:'7',description:'Initial context',promptDraft:'Initial prompt',selectedFiles:[{key:'reference-key',file:{name:'reference.png',size:10},previewUrl:'blob:reference'}],generatedContent:'Initial guide',isGenerating:false,isSavingGuide:false,generationFeedback:'Initial feedback',generationFeedbackTone:'success',saveFeedback:'Saved',isDragging:false,showPrompt:false,justCopied:false,brandOptions:[{id:7,name:'Fixture brand'}],canGenerate:true,canSaveGuide:true,isPromptModified:true,generationFeedbackClass:'text-accent',saveFeedbackClass:'text-accent'}
 const raw=Object.fromEntries(Object.entries(initial).map(([k,v])=>[k,ref(v)]));raw.maxFiles=8;raw.saveForm=reactive({name:'Initial name'})
 for(const name of ['restorePrompt','clearFiles','resetInput','removeFile','handleFileSelection','handleDrop','copyContent','generateGuide','saveGuide'])raw[name]=(...args)=>{trace.push([name,...args])}
 raw.formatFileSize=size=>`${size} B`
 return raw
}
function state(raw){return clone(Object.fromEntries(Object.entries(raw).filter(([,v])=>typeof v!=='function').map(([k,v])=>[k,v?.__v_isRef?v.value:v])))}
function dom(template,scope){const result=[];walk(baseParse(template,parserOptions),node=>{if(node.type===NodeTypes.ELEMENT){const props=node.props.filter(p=>!(p.type===NodeTypes.DIRECTIVE&&p.name==='on')).map(p=>p.type===NodeTypes.ATTRIBUTE?[p.name,p.value?.content]:[p.name,p.arg?.content,p.name==='for'||!p.exp?null:execute(p.exp.content,scope)]);result.push([node.tag,props])}else if(node.type===NodeTypes.INTERPOLATION)result.push(['text',execute(node.content.content,scope)])});return clone(result)}
const beforePage=await source('tests/fixtures/reverse-session-before/page.vue')
const parent={};walk(baseParse(beforePage.template.content,parserOptions),node=>{if(node.type===NodeTypes.ELEMENT&&node.tag.startsWith('ReverseEngineer'))parent[node.tag]=Object.fromEntries(node.props.filter(p=>p.type===NodeTypes.DIRECTIVE&&p.name==='on').map(p=>[p.arg.content,p.exp.content]))})
const results=[]
for(const [name,component]of [['input','ReverseEngineerInputPanel'],['output','ReverseEngineerOutputPanel']]){
 const before=await source(`tests/fixtures/reverse-session-before/${name}.vue`),after=await source(`app/components/styles/${component}.vue`)
 const old=events(before.template.content),current=events(after.template.content)
 assert.deepEqual(current.map(({expression,...shape})=>shape),old.map(({expression,...shape})=>shape))
 for(let i=0;i<old.length;i++)for(const arg of old[i].event.startsWith('update:')?['Edited text',42]:[{target:{files:[],value:'chosen'},dataTransfer:{files:[]}}]){
  const traces=[[],[]],raw=[session(traces[0]),session(traces[1])],oldScope=reactive(raw[0]),newScope={session:reactive(raw[1])}
  oldScope.$emit=(event,...args)=>{assert.ok(parent[component][event],event);execute(parent[component][event],oldScope,args)}
  execute(old[i].expression,oldScope,[arg]);execute(current[i].expression,newScope,[arg])
  assert.deepEqual(traces[1],traces[0],`${name} ${i}: calls`);assert.deepEqual(state(raw[1]),state(raw[0]),`${name} ${i}: state`)
  assert.deepEqual(dom(after.template.content,newScope),dom(before.template.content,oldScope),`${name} ${i}: DOM bindings`)
  results.push({panel:name,event:old[i].event,index:i,argument:arg,state:state(raw[1]),calls:traces[1]})
 }
}
async function mobile(descriptor){
 const ast=ts.createSourceFile('page.ts',descriptor.scriptSetup.content,ts.ScriptTarget.Latest,true)
 const body=ast.statements.filter(n=>!ts.isImportDeclaration(n)).map(n=>n.getText(ast)).join('\n')+'\nreturn {showResult}'
 const js=ts.transpileModule(body,{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText,scope=effectScope(),raw=session([])
 const api=scope.run(()=>new Function('ref','reactive','watch','useReverseEngineerStyleGuide',js)(ref,reactive,watch,()=>raw))
 const states=[];const capture=async()=>{await nextTick();states.push(api.showResult.value)}
 try{await capture();raw.generatedContent.value='Changed guide';await capture();api.showResult.value=false;raw.isGenerating.value=true;await capture();raw.generatedContent.value='';await capture();raw.generationFeedback.value='Rejected';raw.generationFeedbackTone.value='error';await capture();raw.generatedContent.value='Late guide';await capture();raw.generatedContent.value='';await capture();return states}finally{scope.stop()}
}
const oldMobile=await mobile(beforePage),currentMobile=await mobile(await source('app/pages/styles/reverse-engineer.vue'));assert.deepEqual(currentMobile,oldMobile)
if(process.env.REVERSE_SESSION_PARITY_PATH)await writeFile(process.env.REVERSE_SESSION_PARITY_PATH,JSON.stringify({events:results,mobile:currentMobile},null,2))
console.log(JSON.stringify({eventCases:results.length,actualTemplateExpressions:true,numberToString:true,domBindings:true,mobileWatcher:true,providerCalls:0}))

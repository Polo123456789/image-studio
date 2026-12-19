import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const [url,output] = process.argv.slice(2)
if(!url?.startsWith('http://127.0.0.1:') || !output) throw new Error('Local fixture URL and output directory required')
await mkdir(output,{recursive:true})
const profile=await mkdtemp(join(tmpdir(),'library-browser-'))
const browser=spawn('/usr/bin/chromium',['--headless','--disable-gpu','--disable-lcd-text','--force-color-profile=srgb','--no-sandbox','--disable-dev-shm-usage','--hide-scrollbars','--remote-debugging-port=9333',`--user-data-dir=${profile}`,'about:blank'],{stdio:'ignore'})
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms))
let ws
try {
  let version
  for(let i=0;i<100;i++){try{version=await (await fetch('http://127.0.0.1:9333/json/version')).json();break}catch{await delay(100)}}
  assert.ok(version)
  ws=new WebSocket(version.webSocketDebuggerUrl)
  await new Promise((resolve,reject)=>{ws.onopen=resolve;ws.onerror=reject})
  let next=0
  const pending=new Map()
  let onEvent=()=>{}
  ws.onmessage=event=>{const message=JSON.parse(event.data);if(message.id){const promise=pending.get(message.id);pending.delete(message.id);message.error?promise.reject(new Error(JSON.stringify(message.error))):promise.resolve(message.result)}else onEvent(message)}
  const send=(method,params={},sessionId)=>new Promise((resolve,reject)=>{const id=++next;pending.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params,sessionId}))})
  const {targetId}=await send('Target.createTarget',{url:'about:blank'})
  const {sessionId}=await send('Target.attachToTarget',{targetId,flatten:true})
  const command=(method,params)=>send(method,params,sessionId)
  const evaluate=async expression=>{const result=await command('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(result.exceptionDetails)throw new Error(JSON.stringify(result.exceptionDetails));return result.result.value}
  const wait=async expression=>{for(let i=0;i<150;i++){if(await evaluate(expression))return;await delay(100)}await writeFile(join(output,'failure.html'),await evaluate('document.documentElement.outerHTML'));throw new Error(`Timed out: ${expression}`)}
  await command('Page.enable')
  await command('Network.enable')
  await command('Network.setBlockedURLs',{urls:['https://*']})
  await command('Emulation.setDeviceMetricsOverride',{width:1280,height:900,deviceScaleFactor:1,mobile:false})
  const origin=new URL(url).origin,requests=[];let failNext=false
  onEvent=message=>{
    if(message.method==='Fetch.requestPaused'){const {requestId,request}=message.params;if(failNext&&request.method==='POST'){failNext=false;void command('Fetch.fulfillRequest',{requestId,responseCode:503,responseHeaders:[{name:'content-type',value:'application/json'}],body:Buffer.from(JSON.stringify({statusMessage:'Fixture settings failure'})).toString('base64')})}else void command('Fetch.continueRequest',{requestId});return}
    if(message.method!=='Network.requestWillBeSent')return
    const request=message.params.request
    if(!request.url.startsWith(origin+'/api/')||request.method==='GET')return
    requests.push({path:new URL(request.url).pathname,method:request.method,body:request.postData?JSON.parse(request.postData):null})
  }
  await command('Fetch.enable',{patterns:[{urlPattern:'*/api/settings',requestStage:'Request'}]})
  await command('Page.addScriptToEvaluateOnNewDocument',{source:"window.__confirmMessages=[];window.confirm=message=>{window.__confirmMessages.push(message);return true}"})
  const navigate=async path=>{await command('Page.navigate',{url:origin+path});await wait("!!document.querySelector('#__nuxt')?.__vue_app__?.$nuxt && !document.querySelector('#__nuxt').__vue_app__.$nuxt.isHydrating")}
  const fill=async(selector,value)=>evaluate(`(()=>{const input=document.querySelector(${JSON.stringify(selector)});if(!input)throw Error('Missing field');input.value=${JSON.stringify(value)};input.dispatchEvent(new Event('input',{bubbles:true}))})()`)
  const click=async text=>evaluate(`(()=>{const button=[...document.querySelectorAll('button')].find(button=>button.textContent.trim().startsWith(${JSON.stringify(text)}) && button.getBoundingClientRect().width);if(!button||button.disabled)throw Error('Missing/enabled '+${JSON.stringify(text)});button.click()})()`)
  const submit=async selector=>{await wait(`!!document.querySelector(${JSON.stringify(selector)})?.closest('form')?.querySelector('button[type=submit]') && !document.querySelector(${JSON.stringify(selector)}).closest('form').querySelector('button[type=submit]').disabled`);return evaluate(`(()=>{const button=document.querySelector(${JSON.stringify(selector)}).closest('form').querySelector('button[type=submit]');if(!button||button.disabled)throw Error('Disabled submit');button.click()})()`)}
  const message=text=>wait(`document.body.innerText.includes(${JSON.stringify(text)})`)
  const results=[]
  const capture=async name=>{
    await evaluate("document.head.insertAdjacentHTML('beforeend','<style>*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}</style>')")
    await delay(1000)
    await evaluate('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))')
    const {data}=await command('Page.captureScreenshot',{format:'png'})
    await writeFile(join(output,`${name}.png`),Buffer.from(data,'base64'))
    const layout = await evaluate(`
      Array.from(document.body.querySelectorAll('*'))
        .filter(element => element.getBoundingClientRect().width && element.getBoundingClientRect().height)
        .map(element => {
          const rect = element.getBoundingClientRect()
          const style = getComputedStyle(element)
          return {
            tag: element.tagName,
            rect: [rect.x, rect.y, rect.width, rect.height],
            style: [style.color, style.backgroundColor, style.borderRadius, style.fontFamily,
              style.fontSize, style.fontWeight, style.opacity, style.transform, style.objectFit]
          }
        })
    `)
    results.push({name,fields:await evaluate("Array.from(document.querySelectorAll('input,textarea,select')).map(e=>({tag:e.tagName,type:e.type,value:e.value,checked:e.checked,disabled:e.disabled}))"),confirms:await evaluate('window.__confirmMessages'),layout,text:await evaluate('document.body.innerText'),cards:await evaluate("document.querySelectorAll('form').length")})
  }
  const concept='textarea[placeholder="Define el rol, tono y criterios del generador de conceptos."]'
  const image='textarea[placeholder="Define el marco base para la generacion visual."]'
  const reverse='textarea[placeholder="Define la estructura y criterios para reconstruir una guia de estilo desde imagenes de referencia."]'
  await navigate('/settings');await wait(`!!document.querySelector(${JSON.stringify(concept)})`)
  await capture('desktop-initial')
  await fill(concept,'Fixture concept prompt');await fill(image,'Fixture image prompt');await fill(reverse,'Fixture reverse prompt')
  await click('Guardar cambios');await message('Configuracion guardada.')
  await capture('desktop-saved')
  await fill(concept,'Unsaved failure draft');failNext=true;await click('Guardar cambios');await message('Fixture settings failure')
  await capture('desktop-failed')
  await click('Restaurar cargado');await wait(`document.querySelector(${JSON.stringify(concept)}).value==='Fixture concept prompt'`)
  await capture('desktop-reset')
  await command('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true})
  await navigate('/settings');await capture('mobile-index')
  await click('Prompt de imágenes');await fill(image,'Mobile image draft');await capture('mobile-image-draft')
  await click('← Todas las secciones');await click('Prompt de conceptos');await fill(concept,'Mobile concept saved')
  await click('Guardar cambios');await message('Configuracion guardada.')
  const saved=await evaluate("fetch('/api/settings').then(r=>r.json())")
  assert.equal(saved.conceptGeneratorPrompt,'Mobile concept saved');assert.equal(saved.imageGeneratorPrompt,'Fixture image prompt')
  await capture('mobile-concept-saved')
  await click('← Todas las secciones');await click('Prompt de imágenes')
  assert.equal(await evaluate(`document.querySelector(${JSON.stringify(image)}).value`),'Mobile image draft')
  await capture('mobile-sibling-draft')
  await click('Restaurar cargado');assert.equal(await evaluate(`document.querySelector(${JSON.stringify(image)}).value`),'Fixture image prompt')
  await capture('mobile-reset')
  await click('← Todas las secciones');await click('Proveedor Gemini');await capture('mobile-key-panel')
  await click('← Todas las secciones')
  await click('Copias de seguridad')
  for (const name of ['first.zip', 'replacement.zip']) {
    await evaluate(`(() => {
      const input = document.querySelector('input[type=file][accept*="zip"]')
      const files = new DataTransfer()
      files.items.add(new File(['fixture'], '${name}', {type:'application/zip'}))
      input.files = files.files
      input.dispatchEvent(new Event('change', {bubbles:true}))
    })()`)
    await message(name)
    await click('Importar y sobreescribir')
    await wait(`document.querySelector('dialog[open]')?.textContent.includes('${name}')`)
    await capture('mobile-restore-' + name)
    await evaluate("document.querySelector('dialog[open] button[aria-label]').click()")
    await wait("!document.querySelector('dialog[open]')")
  }
  assert.ok(requests.every(request=>request.path==='/api/settings'))
  await writeFile(join(output,'requests.json'),JSON.stringify(requests,null,2))
  await writeFile(join(output,'states.json'),JSON.stringify(results,null,2))
  console.log(JSON.stringify({states:results.map(state=>({name:state.name,cards:state.cards})),localFixture:true,externalHttpsBlocked:true,actualSettingsWrites:true,mobilePartialSave:true,unsavedSiblingPreserved:true,simulatedFailure:true,providerCalls:0}))
}finally{ws?.close();browser.kill('SIGTERM');await delay(200);await rm(profile,{recursive:true,force:true})}

import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const [url,output,fixtures] = process.argv.slice(2)
if(!/^\/workspace\/image-studio-bold-\d+(?:\/|$)/.test(fixtures||'')) throw Error('Explicit fake file directory required')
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
  const mobile = process.argv.includes('--mobile')
  await command('Emulation.setDeviceMetricsOverride',{width:mobile ? 390 : 1280,height:mobile ? 844 : 900,deviceScaleFactor:1,mobile})
  const origin=new URL(url).origin,requests=[]
  onEvent=message=>{
    if(message.method!=='Network.requestWillBeSent')return
    const request=message.params.request
    if(!request.url.startsWith(origin+'/api/')||request.method==='GET')return
    requests.push({path:new URL(request.url).pathname,method:request.method})
  }
  await command('Page.addScriptToEvaluateOnNewDocument',{source:"window.__blobEvents=[];const allocate=URL.createObjectURL.bind(URL),revoke=URL.revokeObjectURL.bind(URL);const ids=new Map();URL.createObjectURL=file=>{const url=allocate(file);ids.set(url,ids.size+1);window.__blobEvents.push(['allocate',ids.get(url),file.name,file.size,file.type]);return url};URL.revokeObjectURL=url=>{window.__blobEvents.push(['revoke',ids.get(url)]);return revoke(url)};window.__confirmMessages=[];window.confirm=message=>{window.__confirmMessages.push(message);return true}"})
  const navigate=async path=>{await command('Page.navigate',{url:origin+path});await wait("!!document.querySelector('#__nuxt')?.__vue_app__?.$nuxt && !document.querySelector('#__nuxt').__vue_app__.$nuxt.isHydrating")}
  const fill=async(selector,value)=>evaluate(`(()=>{const input=document.querySelector(${JSON.stringify(selector)});if(!input)throw Error('Missing field');input.value=${JSON.stringify(value)};input.dispatchEvent(new Event('input',{bubbles:true}))})()`)
  const click=async text=>evaluate(`(()=>{const button=[...document.querySelectorAll('button')].find(button=>button.textContent.trim()===${JSON.stringify(text)});if(!button||button.disabled)throw Error('Missing/enabled '+${JSON.stringify(text)});button.click()})()`)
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
    results.push({name,fields:await evaluate("Array.from(document.querySelectorAll('input,textarea,select')).map(e=>({tag:e.tagName,type:e.type,value:e.value,checked:e.checked,disabled:e.disabled}))"),blobEvents:await evaluate('window.__blobEvents'),images:await evaluate("[...document.querySelectorAll('img')].map(image=>({alt:image.alt,complete:image.complete,width:image.naturalWidth,height:image.naturalHeight}))"),confirms:await evaluate('window.__confirmMessages'),layout,text:await evaluate('document.body.innerText'),cards:await evaluate("document.querySelectorAll('form').length")})
  }
  const choose=async names=>{
    const {root}=await command('DOM.getDocument')
    const {nodeId}=await command('DOM.querySelector',{nodeId:root.nodeId,selector:process.argv.includes('--reference-only') ? 'input[type=file][accept^=image]' : 'input[type=file]'})
    assert.ok(nodeId)
    await command('DOM.setFileInputFiles',{nodeId,files:names.map(name=>join(fixtures,name))})
    await delay(150)
  }
  const focusTrace=[]
  async function key(key) {
    const windowsVirtualKeyCode=key==='Enter'?13:9
    for(const type of ['keyDown','keyUp'])await command('Input.dispatchKeyEvent',{type,key,code:key,windowsVirtualKeyCode,text:type==='keyDown' && key==='Enter'?String.fromCharCode(13):''})
    await delay(100)
  }
  async function focus(label) {
    await evaluate(`[...document.querySelectorAll('form button')].find(b=>b.textContent.trim()===${JSON.stringify(label)} && b.offsetWidth).focus()`)
    assert.equal(await evaluate('document.activeElement.textContent.trim()'),label)
  }
  async function traceFocus(){
    focusTrace.push(await evaluate(`({active:document.activeElement.tagName,label:document.activeElement.tagName==='BUTTON'?document.activeElement.textContent.trim():document.activeElement.placeholder,step:document.querySelector('form [aria-current=step]')?.textContent})`))
  }
  async function checkKeyboard(){
    await evaluate("document.querySelector('input[placeholder^=\"Ej. Lanzamiento\"]').focus()")
    await traceFocus()
    await key('Tab')
    await traceFocus()
    if(!mobile)return
    await focus('1. Brief')
    await key('Tab')
    assert.equal(await evaluate('document.activeElement.textContent.trim()'),'2. Referencias')
    await key('Enter')
    await traceFocus()
    await focus('← Anterior')
    await key('Enter')
    await traceFocus()
    await focus('Continuar →')
    await key('Enter')
    await traceFocus()
    assert.equal(await evaluate("document.querySelector('form [aria-current=step]').textContent"),'2. Referencias')
  }
  if (process.argv.includes('--brief-enter')) {
    const submitRequests=[]
    await navigate('/studio/alpha/brief')
    const record=onEvent
    onEvent=event=>{
      if(event.method!=='Fetch.requestPaused')return record(event)
      submitRequests.push(JSON.parse(event.params.request.postData))
      void command('Fetch.fulfillRequest',{requestId:event.params.requestId,responseCode:400,
        responseHeaders:[{name:'content-type',value:'application/json'}],
        body:Buffer.from(JSON.stringify({statusMessage:'Fixture edit error'})).toString('base64')})
    }
    await command('Fetch.enable',{patterns:[{urlPattern:'*/api/studio/projects/alpha/brief',requestStage:'Request'}]})
    await evaluate("document.querySelector('input[placeholder^=\"Ej. Lanzamiento\"]').focus()")
    await key('Enter')
    await traceFocus()
    if(mobile){
      assert.equal(submitRequests.length,0)
      assert.equal(focusTrace.at(-1).step,'2. Referencias')
      await focus('Continuar →')
      await key('Enter')
      await focus('Guardar brief')
      await key('Enter')
    }
    await message('Fixture edit error')
    assert.equal(submitRequests.length,1)
    await traceFocus()
    await capture('edit-error')
  } else if (process.argv.includes('--brief-race')) {
    await navigate('/studio/new?from=alpha')
    if(mobile)await click('2. Referencias')
    await click('Editar seleccion')
    await wait("!!document.querySelector('input[type=file]')")
    const paused=[]
    const record=onEvent
    onEvent=event=>event.method==='Fetch.requestPaused'?paused.push(event.params):record(event)
    const nextRequest=async()=>{
      for(let i=0;i<100&&!paused.length;i++)await delay(50)
      assert.ok(paused.length)
      return paused.shift()
    }
    await command('Fetch.enable',{patterns:[{urlPattern:'*/api/assets',requestStage:'Response'}]})
    await choose(['a.png'])
    const upload=await nextRequest()
    assert.equal(upload.responseStatusCode,200)
    await click('Cancelar')
    await wait("!document.querySelector('input[type=file]')")
    await command('Fetch.continueRequest',{requestId:upload.requestId})
    const refresh=await nextRequest()
    assert.equal(refresh.request.method,'GET')
    await command('Fetch.continueRequest',{requestId:refresh.requestId})
    await command('Fetch.disable')
    await capture('closed-upload')
    if(mobile)await click('3. Salida')
    await command('Browser.setPermission',{permission:{name:'notifications'},setting:'denied',origin})
    await command('Fetch.enable',{patterns:[{urlPattern:'*/api/studio/projects',requestStage:'Request'}]})
    const submit=async(status,payload)=>{
      await focus('Crear y generar conceptos')
      await traceFocus()
      await key('Enter')
      const req=await nextRequest()
      assert.equal(req.request.method,'POST')
      await command('Fetch.fulfillRequest',{requestId:req.requestId,responseCode:status,responseHeaders:[{name:'content-type',value:'application/json'}],body:Buffer.from(JSON.stringify(payload)).toString('base64')})
      return JSON.parse(req.request.postData)
    }
    const first=await submit(400,{statusMessage:'Fixture rejected'})
    await message('Fixture rejected')
    await capture('create-error')
    const fixture=await evaluate("fetch('/api/studio/projects/alpha').then(r=>r.json())")
    const retry=await submit(200,fixture)
    assert.deepEqual(first,retry)
    assert.deepEqual(first.brief.assetIds,[2,1])
    await wait("location.pathname==='/studio/alpha/concepts'")
    await writeFile(join(output,'create.json'),JSON.stringify(first))
  } else if (process.argv.includes('--brief')) {
    const references=async()=>{if(mobile)await click('2. Referencias')}
    const picker=async()=>{
      await evaluate("[...document.querySelectorAll('button')].find(b=>b.textContent.includes('Seleccionar assets') && b.offsetWidth).click()")
      await wait("!!document.querySelector('img[alt=Flower]')")
    }
    const toggle=name=>evaluate(`document.querySelector('img[alt=${name}]').closest('button').click()`)
    const selected="!!document.querySelector('button[title=\"Quitar Flower\"]')"
    await navigate('/studio/new?from=alpha')
    await checkKeyboard()
    await capture('copy')
    await picker()
    await choose(['empty.png'])
    await message('Asset file is empty')
    await capture('failed-upload')
    await choose(['a.png'])
    await message('Ese asset ya existia')
    await toggle('Flower')
    await capture('retry')
    await click('Confirmar')
    await wait(selected)
    await capture('both')
    await evaluate("document.querySelector('button[title=\"Quitar Ocean\"]').click()")
    await click('Guardar borrador en este navegador')
    await message('Borrador guardado')
    const draft=await evaluate("JSON.parse(localStorage.getItem('image-studio:brief-draft:v1'))")
    assert.deepEqual(draft.assetIds,[2])
    await navigate('/studio/new')
    await click('Ver brief pendiente')
    await references()
    await wait(selected)
    await capture('restored')
    await navigate('/studio/alpha/brief')
    await checkKeyboard()
    await picker()
    await toggle('Flower')
    await toggle('Ocean')
    await click('Confirmar')
    await wait(selected)
    await capture('edit')
    if(mobile)await click('3. Salida')
    await focus('Guardar brief')
    await traceFocus()
    await key('Enter')
    await message('Brief guardado correctamente.')
    const saved=await evaluate("fetch('/api/studio/projects/alpha').then(r=>r.json()).then(r=>r.project.brief)")
    assert.deepEqual(saved.assetIds,[2,1])
    await writeFile(join(output,'payloads.json'),JSON.stringify({draft,saved}))
    await capture('saved')
    await navigate('/studio/alpha/brief')
    await references()
    await wait(selected)
    await capture('reopened')
  } else if (process.argv.includes('--filters')) {
    const search='input[placeholder="Buscar por nombre, descripcion o tags..."]'
    const button=text=>evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent.trim().startsWith(${JSON.stringify(text)}) && b.offsetWidth).click()`)
    for(const mode of ['assets','studio']) {
      await navigate(mode==='assets'?'/assets':'/studio/new')
      if(mode==='studio'){
        if(mobile)await click('2. Referencias')
        await button('Seleccionar assets')
      }
      await wait("!!document.querySelector('img[alt=Flower]') && !!document.querySelector('img[alt=Ocean]')")
      await capture(mode+'-all')
      await button('Global')
      await wait("!document.querySelector('img[alt=Flower]')")
      await capture(mode+'-global')
      await button('Orchid')
      await wait("!document.querySelector('img[alt=Ocean]')")
      await capture(mode+'-brand')
      await button('Todos')
      await fill(search,'  oCeAn  ')
      await wait("!document.querySelector('img[alt=Flower]')")
      await capture(mode+'-search')
      await fill(search,'zzzz-no-such-item')
      await capture(mode+'-empty')
      await fill(search,'blue')
      await wait("!!document.querySelector('img[alt=Flower]') && !!document.querySelector('img[alt=Ocean]')")
      await capture(mode+'-tags')
      if(mode==='studio'){
        await evaluate("document.querySelector('img[alt=Flower]').closest('button').click()")
        await capture('selected')
        await click('Confirmar')
        await wait("!!document.querySelector('button[title=\"Quitar Flower\"]')")
        await capture('confirmed')
      }
    }
  } else if (process.argv.includes('--reference-only')) {
    const selectStyle = async () => {
      await navigate('/settings')
      if(mobile)await click('Estilos creativos →')
      await wait("[...document.querySelectorAll('button')].some(b=>b.textContent.includes('Packshot'))")
      await evaluate("[...document.querySelectorAll('button')].find(b=>b.textContent.includes('Packshot')).click()")
      await wait("!!document.querySelector('input[type=file][accept^=image]')")
      await evaluate("document.querySelector('input[type=file][accept^=image]').parentElement.scrollIntoView({block:'center'})")
    }
    await selectStyle()
    await choose(['empty.png'])
    await message('La imagen de referencia esta vacia.')
    await wait("document.querySelector('input[type=file][accept^=image]').value===''")
    await capture('reference-error')
    for (const [file,state] of [['a.png','upload'],['b.webp','replaced']]) {
      await choose([file])
      await message('Referencia actualizada.')
      await selectStyle()
      await message('Quitar imagen')
      await capture('reference-' + state)
    }
    await click('Quitar imagen')
    await message('Referencia eliminada.')
    await selectStyle()
    await message('Subir imagen')
    await capture('reference-removed')
  } else if(process.argv.includes('--draft-only')) {
    await navigate('/styles/reverse-engineer');await wait("!!document.querySelector('input[type=file]')")
    await choose(['a.png'])
    await fill('input[placeholder="Ej. Campana editorial premium"]','Edited draft fixture')
    await click('Generar guia')
    await wait("document.querySelector('textarea[placeholder=\"La guia tecnica aparecera aqui.\"]')?.value?.includes('# Fixture guide')")
    const edited='# Edited fixture guide\n\n- Draft preserved'
    await fill('textarea[placeholder="La guia tecnica aparecera aqui."]',edited)
    await capture('references-edited-draft')
    await click('Guardar guia');await message('Guia guardada como "Edited draft fixture".')
    assert.equal(await evaluate("fetch('/api/style-guides').then(r=>r.json()).then(data=>data.guides.find(guide=>guide.name==='Edited draft fixture').content)"),edited)
    await capture('references-edited-saved')
  } else {
  await navigate('/assets');await click('Nuevo asset');await wait("!!document.querySelector('input[type=file]')")
  await capture('assets-empty')
  await choose(['rejected.txt']);await message('Solo se permiten archivos de imagen.');await capture('assets-invalid-type')
  await choose(['empty.png']);await click('Subir asset');await message('Asset file is empty');await capture('assets-server-error')
  await choose(['HOLD_FIXTURE.png']);await fill('input[placeholder="Ej. Packshot botella frontal"]','Fixture asset')
  await click('Subir asset');await message('Subiendo...')
  assert.ok(await evaluate("[...document.querySelectorAll('button')].find(button=>button.textContent.trim()==='Cancelar').disabled"))
  await capture('assets-busy')
  await wait("!document.querySelector('input[placeholder=\"Ej. Packshot botella frontal\"]')")
  await message('Fixture asset');await capture('assets-uploaded')
  await click('Nuevo asset');await choose(['a.png','b.webp']);await message('2 archivos listos para subir');await capture('assets-multiple')
  await click('Cancelar');await wait("!document.querySelector('input[placeholder=\"Ej. Packshot botella frontal\"]')");await capture('assets-cancelled')
  await navigate('/styles/reverse-engineer');await wait("!!document.querySelector('input[type=file]')")
  await capture('references-empty')
  await choose(['rejected.txt']);await message('Solo se aceptan imagenes JPG, PNG o WEBP.');await capture('references-invalid-type')
  await choose(['a.png']);await wait("document.querySelectorAll('img[src^=blob]').length===1");await capture('references-single')
  await choose(['b.webp']);await wait("document.querySelectorAll('img[src^=blob]').length===2");await capture('references-appended')
  const context='textarea[placeholder^="Ej. Marca de skincare"]'
  await fill('input[placeholder="Ej. Campana editorial premium"]','Fixture reference')
  await fill(context,'FAIL_FIXTURE');await click('Generar guia')
  await wait("[...document.querySelectorAll('p')].some(element=>element.classList.contains('text-danger')&&element.textContent.trim())")
  await capture('references-provider-error')
  await fill(context,'Fixture context');await click('Generar guia');await wait("document.querySelector('textarea[placeholder=\"La guia tecnica aparecera aqui.\"]')?.value?.includes('# Fixture guide')");await capture('references-generated')
  await click('Guardar guia');await message('Guia guardada como "Fixture reference".');await capture('references-saved')
  if(mobile)await click('1. Referencias')
  await click('Quitar todas');await wait("document.querySelectorAll('img[src^=blob]').length===0");await capture('references-cleared')
  await choose(['a.png']);await fill(context,'HOLD_FIXTURE');await click('Generar guia');await message('Analizando...')
  await click('Limpiar todo');await capture('references-reset-pending')
  await wait("document.querySelector('textarea[placeholder=\"La guia tecnica aparecera aqui.\"]')?.value?.includes('# Fixture guide')");await capture('references-late-result')
  }
  if(focusTrace.length)await writeFile(join(output,'focus.json'),JSON.stringify(focusTrace))
  await writeFile(join(output,'requests.json'),JSON.stringify(requests,null,2))
  await writeFile(join(output,'states.json'),JSON.stringify(results,null,2))
  const actualAssetWrites=requests.some(request=>request.path==='/api/assets' && request.method==='POST')
  const actualGuideSave=requests.some(request=>request.path==='/api/style-guides' && request.method==='POST')
  console.log(JSON.stringify({states:results.length,mobile,actualAssetWrites,actualGuideSave,localFakeProvider:true,externalHttpsBlocked:true}))
}finally{ws?.close();browser.kill('SIGTERM');await delay(200);await rm(profile,{recursive:true,force:true})}

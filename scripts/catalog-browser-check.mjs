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
  const mobile = process.argv.includes('--mobile')
  await command('Emulation.setDeviceMetricsOverride',{width:mobile ? 390 : 1280,height:mobile ? 844 : 900,deviceScaleFactor:1,mobile})
  const origin=new URL(url).origin,requests=[]
  onEvent=message=>{
    if(message.method!=='Network.requestWillBeSent')return
    const request=message.params.request
    if(!request.url.startsWith(origin+'/api/')||request.method==='GET')return
    requests.push({path:new URL(request.url).pathname,method:request.method,body:request.postData?JSON.parse(request.postData):null})
  }
  await command('Page.addScriptToEvaluateOnNewDocument',{source:"window.__confirmMessages=[];window.confirm=message=>{window.__confirmMessages.push(message);return true}"})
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
    results.push({name,fields:await evaluate("Array.from(document.querySelectorAll('input,textarea,select')).map(e=>({tag:e.tagName,type:e.type,value:e.value,checked:e.checked,disabled:e.disabled}))"),confirms:await evaluate('window.__confirmMessages'),layout,text:await evaluate('document.body.innerText'),cards:await evaluate("document.querySelectorAll('form').length")})
  }
  const brandName='input[placeholder="Ej. Verda, Orbit, Casa Atlas"]'
  const guideName='input[placeholder="Ej. Estilo editorial producto premium"]'
  const creativeName='input[placeholder="Ej. Editorial minimalista"]'
  await navigate('/brands');await wait(`!!document.querySelector(${JSON.stringify(brandName)})`)
  await capture('brands-initial')
  if(process.argv.includes('--drafts')) {
    await click('Nueva');await fill(brandName,'Unsaved brand');await fill('textarea','Unsaved description');await capture('brands-dirty-new')
    await click('Limpiar');await wait(`document.querySelector(${JSON.stringify(brandName)}).value==='' && document.querySelector('textarea').value===''`);await capture('brands-cleared-new')
  }
  await fill(brandName,'Fixture Brand');await fill('textarea','Fixture description');await submit(brandName);await message('Marca creada.')
  await capture('brands-created')
  if(mobile) {
    await click('← Cambiar marca')
    await wait(`document.querySelector(${JSON.stringify(brandName)}).getBoundingClientRect().width===0`)
    await capture('brands-mobile-list')
    await evaluate("[...document.querySelectorAll('button')].find(button=>button.textContent.includes('Fixture Brand') && button.getBoundingClientRect().width).click()")
    await wait(`document.querySelector(${JSON.stringify(brandName)}).getBoundingClientRect().width>0`)
    await capture('brands-mobile-editor')
  }
  if(process.argv.includes('--drafts')) {
    await fill(brandName,'Unsaved replacement');await fill('textarea','Unsaved replacement description');await click('Descartar cambios');await wait(`document.querySelector(${JSON.stringify(brandName)}).value==='Fixture Brand' && document.querySelector('textarea').value==='Fixture description'`);await capture('brands-discarded-edit')
  }
  await click('Nueva');await fill(brandName,'Fixture Brand');await submit(brandName);await message('A brand with that name already exists')
  await capture('brands-duplicate')
  await fill(brandName,'Other Brand');await submit(brandName);await message('Marca creada.')
  await fill(brandName,'Other Brand edited');await submit(brandName);await message('Marca actualizada.')
  await capture('brands-updated')
  await click('Eliminar');await wait(`document.querySelector(${JSON.stringify(brandName)}).value==='Fixture Brand' && !document.body.innerText.includes('Other Brand edited')`);await capture('brands-deleted')
  const invalid=await evaluate(`fetch('/api/brands/0',{method:'PUT',headers:{'content-type':'application/json'},body:JSON.stringify({name:'Invalid',description:'',defaultStyleGuideId:null})}).then(response=>response.status)`)
  assert.equal(invalid,400)
  await navigate('/styles');await wait(`!!document.querySelector(${JSON.stringify(guideName)})`)
  if(process.argv.includes('--drafts')) {
    await click('Nueva');await fill(guideName,'Unsaved guide');await fill('textarea','Unsaved content');await capture('guide-dirty-new')
    await click('Limpiar');await wait(`document.querySelector(${JSON.stringify(guideName)}).value==='' && document.querySelector('textarea').value===''`);await capture('guide-cleared-new')
  }
  await fill(guideName,'Fixture Guide');await fill('textarea','Fixture content');await submit(guideName);await message('Guia creada.')
  await capture('guide-created')
  if(mobile) {
    await click('← Cambiar guía')
    await wait(`document.querySelector(${JSON.stringify(guideName)}).getBoundingClientRect().width===0`)
    await capture('guide-mobile-list')
    await evaluate("[...document.querySelectorAll('button')].find(button=>button.textContent.includes('Fixture Guide') && button.getBoundingClientRect().width).click()")
    await wait(`document.querySelector(${JSON.stringify(guideName)}).getBoundingClientRect().width>0`)
    await capture('guide-mobile-editor')
  }
  if(process.argv.includes('--drafts')) {
    await fill(guideName,'Unsaved guide replacement');await fill('textarea','Unsaved guide replacement content');await click('Descartar cambios');await wait(`document.querySelector(${JSON.stringify(guideName)}).value==='Fixture Guide' && document.querySelector('textarea').value==='Fixture content'`);await capture('guide-discarded-edit')
  }
  await fill('textarea','Edited fixture content');await submit(guideName);await message('Guia actualizada.')
  await capture('guide-updated')
  await click('Eliminar');await message('Guia eliminada.');await capture('guide-deleted')
  await navigate('/settings');await wait(`!!document.querySelector(${JSON.stringify(creativeName)})`)
  await click('Nuevo');await fill(creativeName,'Fixture Creative');await fill('textarea[placeholder^="Describe la atmosfera"]','Fixture atmosphere');await submit(creativeName);await wait("fetch('/api/creative-styles').then(r=>r.json()).then(data=>data.styles.some(style=>style.name==='Fixture Creative'))");await navigate('/settings');await wait("[...document.querySelectorAll('button')].some(button=>button.textContent.includes('Fixture Creative'))");await evaluate("[...document.querySelectorAll('button')].find(button=>button.textContent.includes('Fixture Creative')).click()");await wait(`document.querySelector(${JSON.stringify(creativeName)}).value==='Fixture Creative'`)
  await evaluate(`document.querySelector(${JSON.stringify(creativeName)}).scrollIntoView({block:'center'})`)
  await capture('creative-created')
  await fill('input[type=number]','0');await fill('textarea[placeholder^="Describe la atmosfera"]','Edited atmosphere');await submit(creativeName);await wait("fetch('/api/creative-styles').then(r=>r.json()).then(data=>data.styles.some(style=>style.name==='Fixture Creative'&&style.description==='Edited atmosphere'&&style.position===0))")
  await navigate('/settings');await wait("[...document.querySelectorAll('button')].some(button=>button.textContent.includes('Fixture Creative'))");await evaluate("[...document.querySelectorAll('button')].find(button=>button.textContent.includes('Fixture Creative')).click()");await wait(`document.querySelector(${JSON.stringify(creativeName)})?.value==='Fixture Creative'`);await evaluate(`document.querySelector(${JSON.stringify(creativeName)}).scrollIntoView({block:'center'})`);await capture('creative-updated')
  await click('Eliminar');await wait("fetch('/api/creative-styles').then(r=>r.json()).then(data=>!data.styles.some(style=>style.name==='Fixture Creative'))");await navigate('/settings');await wait(`!!document.querySelector(${JSON.stringify(creativeName)})`);await evaluate(`document.querySelector(${JSON.stringify(creativeName)}).scrollIntoView({block:'center'})`);await capture('creative-deleted')
  if (process.argv.includes('--filters')) {
    const filter = 'input[placeholder^="Filtrar por nombre"]'
    for (const [page, api, fields] of [
      ['brands', 'brands', { description: 'Synthetic', defaultStyleGuideId: null }],
      ['styles', 'style-guides', { content: 'Synthetic', brandId: null }],
      ['settings', 'creative-styles', { description: 'Synthetic', position: 12, isActive: true }],
    ]) {
      for (let i = 1; i <= 4; i++) {
        const response = await fetch(origin + '/api/' + api, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...fields, name: 'Synthetic ' + i }),
        })
        assert.ok(response.ok, api + ' fixture ' + i)
      }
      await navigate('/' + page)
      await wait(`!!document.querySelector('${filter}')`)
      const panel = `document.querySelector('${filter}').closest('section')`
      await fill(filter, ' SYNTHETIC 3 ')
      await wait(`${panel}.textContent.includes('Synthetic 3') && !${panel}.textContent.includes('Synthetic 2')`)
      await capture(page + '-filtered')
      await fill(filter, 'missing')
      await wait(`${panel}.textContent.includes('Sin resultados')`)
      await capture(page + '-missing')
      await fill(filter, '')
      await wait(`${panel}.textContent.includes('Synthetic 2')`)
      await capture(page + '-cleared')
    }
  }
  assert.ok(requests.every(request=>!request.path.includes('reverse-engineer')&&!request.path.includes('/studio/')))
  await writeFile(join(output,'requests.json'),JSON.stringify(requests,null,2))
  await writeFile(join(output,'states.json'),JSON.stringify(results,null,2))
  console.log(JSON.stringify({states:results.map(state=>({name:state.name,cards:state.cards})),localFixture:true,externalHttpsBlocked:true,actualCatalogWrites:true,invalidId400:true,providerCalls:0}))
}finally{ws?.close();browser.kill('SIGTERM');await delay(200);await rm(profile,{recursive:true,force:true})}

import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const [url,output,seedFile] = process.argv.slice(2)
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
  const paused=[],generation=[],responses=[];let holdReview=false
  onEvent=message=>{
    if(message.method!=='Fetch.requestPaused')return
    const {requestId,request}=message.params,path=new URL(request.url).pathname
    if(request.method==='GET'){void command('Fetch.continueRequest',{requestId});return}
    requests.push({path,method:request.method,body:JSON.parse(request.postData||'{}')})
    if(path.endsWith('/regenerate-variant')){generation.push({requestId,path});return}
    if(path.endsWith('/review')&&holdReview){holdReview=false;paused.push({requestId,path});return}
    void command('Fetch.continueRequest',{requestId})
  }
  await command('Fetch.enable',{patterns:[{urlPattern:'*/api/studio/*',requestStage:'Request'}]})
  await command('Browser.setPermission',{permission:{name:'notifications'},setting:'denied',origin})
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
    results.push({name,fields:await evaluate("Array.from(document.querySelectorAll('input,textarea,select')).map(e=>({tag:e.tagName,type:e.type,value:e.value,checked:e.checked,disabled:e.disabled}))"),focus:await evaluate("({tag:document.activeElement?.tagName,text:['BODY','HTML','DIALOG'].includes(document.activeElement?.tagName)?document.activeElement.tagName.toLowerCase():document.activeElement?.textContent?.trim()||'',bodyOverflow:document.body.style.overflow,htmlOverflow:document.documentElement.style.overflow})"),confirms:await evaluate('window.__confirmMessages'),layout,text:await evaluate('document.body.innerText'),cards:await evaluate("document.querySelectorAll('form').length")})
  }
  const seed=JSON.parse(await readFile(seedFile,'utf8'))[0]
  const ready=()=>wait("!!document.querySelector('dialog[open] img')?.complete && !!document.querySelector('dialog[open] img')?.naturalWidth && !document.querySelector('dialog[open] button[aria-label=\"Marcar imagen como buena\"]').disabled")
  const count=()=>evaluate("Number(document.querySelector('[role=progressbar]').getAttribute('aria-valuenow'))")
  const key=async(key,code=key,mods=0)=>{const virtual={Escape:27,ArrowRight:39,ArrowLeft:37,z:90,r:82,' ':32}[key]||0;await command('Input.dispatchKeyEvent',{type:'keyDown',key,code,modifiers:mods,windowsVirtualKeyCode:virtual,nativeVirtualKeyCode:virtual});await command('Input.dispatchKeyEvent',{type:'keyUp',key,code,modifiers:mods,windowsVirtualKeyCode:virtual,nativeVirtualKeyCode:virtual})}
  const open=async()=>{await evaluate("[...document.querySelectorAll('button')].find(b=>b.textContent.includes('Revisar pendientes')&&b.getBoundingClientRect().width).click()");await wait("!!document.querySelector('dialog[open]')");await ready()}
  const choose=async value=>{if(mobile)await click('Filtros');await evaluate(`(()=>{const e=document.querySelector('#review-scope');e.value=${JSON.stringify(value)};e.dispatchEvent(new Event('change',{bubbles:true}))})()`);await ready()}
  await navigate('/studio/fixture/concepts');await wait("!!document.querySelector('#concept-c1')")
  if (process.argv.includes('--export')) {
    const toggle = "document.querySelector('[aria-controls=export-options]')"
    await evaluate(toggle + '.click()')
    await wait("!!document.querySelector('#export-options')")
    assert.deepEqual(await evaluate("Array.from(document.querySelectorAll('#export-options button'), b=>b.lastElementChild.textContent)"), ['2','2','2'])
    await capture('export-options')
    await evaluate(toggle + '.focus()')
    await key('Escape')
    await wait("!document.querySelector('#export-options')")
    assert.ok(await evaluate('document.activeElement === ' + toggle))
    await evaluate(toggle + '.click()')
    await wait("!!document.querySelector('#export-options')")
    await evaluate("document.body.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true}))")
    await wait("!document.querySelector('#export-options')")
  }
  if (process.argv.includes('--card')) {
    if (mobile) await evaluate("document.querySelector('[aria-controls=details-c1]').click()")
    const toggle = "document.querySelector('#concept-c1 [aria-controls=size-options-c1]')"
    await evaluate(toggle + '.scrollIntoView({block:"center"})')
    await evaluate(toggle + '.click()')
    await wait("!!document.querySelector('#size-options-c1')")
    await capture('card-sizes')
    await evaluate(toggle + '.focus()')
    await key('Escape')
    await wait("!document.querySelector('#size-options-c1')")
    assert.ok(await evaluate('document.activeElement === ' + toggle))
    await evaluate(toggle + '.click()')
    await wait("!!document.querySelector('#size-options-c1')")
    await evaluate("document.body.dispatchEvent(new PointerEvent('pointerdown', {bubbles:true}))")
    await wait("!document.querySelector('#size-options-c1')")
    await evaluate('window.scrollTo(0,0)')
    await capture('card-closed')
  }
  await open();await capture('review-initial')
  await key('ArrowRight');await wait("document.querySelector('[role=progressbar]').getAttribute('aria-valuenow')==='1'");await ready();await capture('review-rated')
  await key('z','KeyZ',2);await wait("document.querySelector('[role=progressbar]').getAttribute('aria-valuenow')==='0'");await ready();await capture('review-undone')
  const image=await evaluate("document.querySelector('dialog img').alt")
  await key(' ','Space');await wait(`document.querySelector('dialog img').alt!==${JSON.stringify(image)}`);await ready();await capture('review-deferred')
  await choose('current');await wait("document.querySelector('[role=progressbar]').getAttribute('aria-valuemax')==='2'");await capture('review-current-scope')
  await choose('all');await wait("document.querySelector('[role=progressbar]').getAttribute('aria-valuemax')==='3'");await ready()
  holdReview=true;await key('ArrowLeft');await wait("document.querySelector('dialog button[aria-label=\"Marcar imagen como buena\"]').disabled")
  for(let i=0;i<100&&!paused.length;i++)await delay(50)
  assert.equal(paused.length,1);await capture('review-saving')
  await command('Fetch.fulfillRequest',{requestId:paused.shift().requestId,responseCode:503,responseHeaders:[{name:'content-type',value:'application/json'}],body:Buffer.from(JSON.stringify({statusMessage:'Fixture review offline'})).toString('base64')})
  await message('Fixture review offline');await ready();await capture('review-error')
  await key('ArrowLeft');await wait("document.querySelector('[role=progressbar]').getAttribute('aria-valuenow')==='1'");await ready();await capture('review-retry')
  await key('r','KeyR');for(let i=0;i<100&&!generation.length;i++)await delay(50)
  assert.equal(generation.length,1);await ready();await capture('review-regenerating')
  await key('Escape');await wait("!document.querySelector('dialog[open]')");await capture('review-closed-pending')
  await evaluate("document.querySelector('#__nuxt').__vue_app__.$nuxt.$router.push('/studio/fixture-other/concepts')")
  await wait("document.querySelector('h1')?.textContent.trim()==='Fixture other'")
  const stale=structuredClone(seed.concepts[0]);stale.title='STALE SHOULD NOT APPEAR'
  const format=stale.formats[0];format.variants.push({...format.variants[0],id:'stale-new',label:'Stale'});format.activeVariantId='stale-new'
  await command('Fetch.fulfillRequest',{requestId:generation.shift().requestId,responseCode:200,responseHeaders:[{name:'content-type',value:'application/json'}],body:Buffer.from(JSON.stringify({concept:stale})).toString('base64')})
  await delay(200)
  const leaked=await evaluate("document.body.innerText.includes('STALE SHOULD NOT APPEAR')")
  if(leaked){
    await capture('stale-cross-project')
    const evidence=await evaluate("Promise.all([Promise.resolve(location.pathname),fetch('/api/studio/projects/fixture-other').then(r=>r.json()).then(data=>data.project.concepts[0].title)]).then(([route,persistedTitle])=>({route,persistedTitle,staleVisible:document.body.innerText.includes('STALE SHOULD NOT APPEAR')}))")
    await writeFile(join(output,'isolation-failure.json'),JSON.stringify(evidence,null,2))
  }
  assert.ok(!leaked,'Late response from fixture must not overwrite fixture-other');await open();assert.equal(await count(),0);await capture('review-other-session')
  await evaluate("document.querySelector('dialog img').src='/uploads/generated/missing-fixture.png'");await message('No se pudo cargar la imagen.');await capture('review-image-error')
  const before=requests.length;await key('ArrowRight');await key('r','KeyR');await delay(100);assert.equal(requests.length,before)
  await evaluate("document.querySelector('dialog img').src='/uploads/generated/fixture.png'");await ready();await capture('review-image-recovered')
  await key('Escape');await wait("!document.querySelector('dialog[open]')");await capture('review-closed')
  if (process.argv.includes('--mutations')) {
    const readProject = async () => (await (await fetch(origin + '/api/studio/projects/fixture-other')).json()).project
    const first = requests.length
    if (mobile) await evaluate("document.querySelector('[aria-controls=details-c1][aria-expanded=false]')?.click()")
    await evaluate("[...document.querySelectorAll('#concept-c1 button')].find(b=>b.innerText.includes('Historical')).click()")
    await click('Editar prompt')
    await wait("!!document.querySelector('textarea')")
    await fill('textarea', 'Reset fixture')
    await click('Restaurar original')
    await wait("document.querySelector('textarea')?.value === 'Draft'")
    await capture('prompt-reset')
    await fill('textarea', 'Cancelled fixture')
    await click('Cancelar')
    await wait("!document.querySelector('textarea')")
    await click('Editar prompt')
    await wait("document.querySelector('textarea')?.value === 'Draft'")
    await capture('prompt-reopened')
    await fill('textarea', 'Edited fixture')
    await capture('prompt-edit')
    await click('Guardar prompt')
    await capture('prompt-saved')
    const format = (await readProject()).concepts[0].formats[0]
    assert.equal(format.activeVariantId, 'history1')
    assert.equal(format.promptDraft, 'Edited fixture')
    await evaluate("[...document.querySelectorAll('#concept-c1 button')].find(b=>b.innerText.trim()==='Descartar concepto'&&b.offsetWidth).click()")
    await wait("!document.querySelector('#concept-c1')")
    await capture('discarded')
    assert.deepEqual((await readProject()).concepts, [])
    assert.deepEqual(requests.slice(first).map(r=>r.path.split('/').pop()), ['select-variant','prompt','discard'])
  }
  await writeFile(join(output,'requests.json'),JSON.stringify(requests,null,2))
  await writeFile(join(output,'states.json'),JSON.stringify(results,null,2))
  console.log(JSON.stringify({states:results.length,mobile,realReviewWrites:true,simulatedGeneration:true,staleResponseIgnored:true,imageFailureGuards:true,providerCalls:0}))
}finally{ws?.close();browser.kill('SIGTERM');await delay(200);await rm(profile,{recursive:true,force:true})}

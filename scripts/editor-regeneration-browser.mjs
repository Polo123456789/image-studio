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
  let onEvent = () => {}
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
  const seed = JSON.parse(await readFile(seedFile,'utf8'))
  const requests = [], trace = []
  onEvent = event => {
    if(event.method !== 'Fetch.requestPaused')return
    const {requestId,request} = event.params
    const path = new URL(request.url).pathname
    if(request.method === 'GET') { void command('Fetch.continueRequest',{requestId}); return }
    trace.push({path,body:JSON.parse(request.postData || '{}')})
    requests.push({requestId,path})
  }
  await command('Fetch.enable',{patterns:[{urlPattern:'*/api/studio/*',requestStage:'Request'}]})
  await command('Browser.setPermission',{permission:{name:'notifications'},setting:'denied',origin:new URL(url).origin})
  await command('Page.navigate',{url})
  await wait("!!document.querySelector('#concept-c1')")
  await evaluate("Promise.all([...document.images].map(image=>image.decode().catch(()=>{})))")
  await evaluate("document.head.insertAdjacentHTML('beforeend','<style>*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}</style>')")
  const results=[]
  const capture=async name=>{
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
    results.push({name,layout,text:await evaluate('document.body.innerText'),cards:await evaluate("document.querySelectorAll('article[id^=concept-]').length")})
  }
  const click = text => evaluate(`(()=>{const button=[...document.querySelectorAll('button')].find(button=>button.textContent.trim()===${JSON.stringify(text)});if(!button||button.disabled)throw Error('Missing/enabled button: '+${JSON.stringify(text)});button.click()})()`)
  const waitRequest = async path => {
    for(let i=0;i<100;i++){if(requests.length){const request=requests.shift();assert.equal(request.path,path);return request}await delay(50)}
    throw Error('No intercepted request: '+path)
  }
  const respond = async (request,payload,status=200) => command('Fetch.fulfillRequest',{requestId:request.requestId,responseCode:status,responseHeaders:[{name:'content-type',value:'application/json'}],body:Buffer.from(JSON.stringify(payload)).toString('base64')})
  const result = structuredClone(seed.concepts[0])
  const clickMatching = predicate => evaluate(`(()=>{const button=[...document.querySelectorAll('button')].find(button=>${predicate});if(!button||button.disabled)throw Error('Missing/enabled matching button');button.click()})()`)
  await capture('initial')
  await click('Regenerar imagen')
  const first=await waitRequest('/api/studio/regenerate-variant')
  await wait("document.body.innerText.includes('Regenerando...')")
  await capture('manual-running')
  await respond(first,{statusMessage:'Fixture offline'},503)
  await wait("document.body.innerText.includes('Fixture offline')")
  await capture('manual-failed')
  await clickMatching("button.textContent.includes('Generaciones') && button.hasAttribute('aria-expanded')")
  await click('Reintentar')
  const retry=await waitRequest('/api/studio/regenerate-variant')
  const retried={...result.formats[0].variants[0],id:'retry-new',label:'Retry fixture'}
  result.formats[0].variants[0].reviewExcluded=true
  result.formats[0].variants.push(retried);result.formats[0].activeVariantId=retried.id
  await respond(retry,{concept:result})
  await wait("document.body.innerText.includes('Retry fixture') && !document.body.innerText.includes('Fixture offline')")
  await capture('retry-ready')
  await clickMatching("button.textContent.trim().startsWith('Revisar pendientes')")
  await wait("!!document.querySelector('[aria-label=\"Marcar imagen como mala y regenerar\"]:not(:disabled)')")
  await evaluate("document.querySelector('[aria-label=\"Marcar imagen como mala y regenerar\"]').click()")
  const failedMark=await waitRequest('/api/studio/projects/fixture/review')
  await respond(failedMark,{statusMessage:'Fixture mark offline'},503)
  await wait("document.body.innerText.includes('Fixture mark offline')")
  assert.equal(requests.length,0)
  await capture('review-mark-failed')
  await evaluate("document.querySelector('[aria-label=\"Marcar imagen como mala y regenerar\"]').click()")
  const mark=await waitRequest('/api/studio/projects/fixture/review')
  await respond(mark,{projectSlug:'fixture',conceptId:'c1',ratio:'1:1',variantId:retried.id,rating:'bad'})
  const reviewed=await waitRequest('/api/studio/regenerate-variant')
  await capture('review-running')
  retried.reviewRating='bad'
  const reviewedVariant={...retried,id:'review-new',label:'Review fixture',reviewRating:null}
  result.formats[0].variants.push(reviewedVariant);result.formats[0].activeVariantId=reviewedVariant.id
  await respond(reviewed,{concept:result})
  await wait("document.body.innerText.includes('Nueva versión lista') || document.body.innerText.includes('Nueva versión añadida')")
  await clickMatching("button.getAttribute('aria-label')==='Salir de revisión'")
  await wait("document.body.innerText.includes('Review fixture')")
  await capture('review-ready')
  await writeFile(join(output,'requests.json'),JSON.stringify(trace,null,2))
  await writeFile(join(output,'states.json'),JSON.stringify(results,null,2))
  console.log(JSON.stringify({states:results.map(state=>({name:state.name,cards:state.cards})),localFixture:true,externalHttpsBlocked:true,providerRequestsIntercepted:trace.length,providerCalls:0}))
}finally{ws?.close();browser.kill('SIGTERM');await delay(200);await rm(profile,{recursive:true,force:true})}

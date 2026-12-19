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
  const paused=[]
  const pending=new Map()
  ws.onmessage=event=>{const message=JSON.parse(event.data);if(message.method==="Fetch.requestPaused")paused.push(message.params);if(message.id){const promise=pending.get(message.id);pending.delete(message.id);message.error?promise.reject(new Error(JSON.stringify(message.error))):promise.resolve(message.result)}}
  const send=(method,params={},sessionId)=>new Promise((resolve,reject)=>{const id=++next;pending.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params,sessionId}))})
  const {targetId}=await send('Target.createTarget',{url:'about:blank'})
  const {sessionId}=await send('Target.attachToTarget',{targetId,flatten:true})
  const command=(method,params)=>send(method,params,sessionId)
  const evaluate=async expression=>{const result=await command('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(result.exceptionDetails)throw new Error(JSON.stringify(result.exceptionDetails));return result.result.value}
  const wait=async expression=>{for(let i=0;i<150;i++){if(await evaluate(expression))return;await delay(100)}await writeFile(join(output,'failure.html'),await evaluate('document.documentElement.outerHTML'));throw new Error(`Timed out: ${expression}`)}
  await command('Page.enable')
  await command('Network.enable')
  await command('Network.setBlockedURLs',{urls:['https://*']})
  const mobile=process.argv.includes('--mobile')
  await command('Emulation.setDeviceMetricsOverride',{width:mobile?390:1280,height:mobile?844:900,deviceScaleFactor:1,mobile})
  await command('Page.navigate',{url})
  await wait("document.querySelectorAll('button.group.overflow-hidden').length===40")
  await evaluate(`Promise.all([...document.images].filter(image=>!${mobile} || image.complete).map(image=>image.decode().catch(()=>{})))`)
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
    results.push({name,layout,text:await evaluate('document.body.innerText'),cards:await evaluate("document.querySelectorAll('button.group.overflow-hidden').length")})
  }
  if (process.argv.includes('--combobox')) {
    const trigger = "document.querySelector('button[aria-haspopup=listbox]')"
    const search = "document.querySelector('[role=listbox] input')"
    const key = async key => {
      await command('Input.dispatchKeyEvent', { type:'keyDown', key })
      await command('Input.dispatchKeyEvent', { type:'keyUp', key })
    }
    const open = async () => {
      if (mobile && !await evaluate(trigger + '.offsetWidth')) {
        await evaluate("document.querySelector('nav[aria-label=\"Secciones del brief\"] button:nth-child(2)').click()")
      }
      await evaluate(trigger + ".scrollIntoView({block:'center'})")
      await evaluate(trigger + '.click()')
      await wait(search + ' && document.activeElement === ' + search)
    }
    await open()
    await command('Input.insertText', { text:'Beta' })
    await capture('project-filter')
    await key('Enter')
    await wait(trigger + "?.innerText.includes('Beta')")
    await wait("document.querySelectorAll('button.group.overflow-hidden').length===2")
    await capture('project-selected')
    await command('Page.navigate',{url:new URL('/studio/new', url).href})
    await wait(trigger + "?.innerText.includes('Sin guia')")
    if (mobile) await evaluate("document.querySelector('nav[aria-label=\"Secciones del brief\"] button:nth-child(2)').click()")
    await evaluate("document.head.insertAdjacentHTML('beforeend','<style>*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}</style>')")
    await open()
    await wait("document.querySelector('[role=listbox]').innerText.includes('Cedar')")
    await capture('groups')
    await key('ArrowDown')
    await key('ArrowDown')
    await capture('cross-group')
    await key('Enter')
    await wait(trigger + "?.innerText.includes('Cedar')")
    results.push({ name: 'focus', target: await evaluate("document.activeElement.outerHTML.split('>')[0]") })
    await capture('selected')
    await open()
    await command('Input.insertText', { text:'Amber' })
    await capture('group-search')
    await evaluate("document.querySelector('[role=listbox] .cursor-pointer').dispatchEvent(new MouseEvent('mouseenter'))")
    await key('Enter')
    await wait(trigger + "?.innerText.includes('Bravo')")
    await open()
    await key('ArrowUp')
    await key('Enter')
    await wait(trigger + "?.innerText.includes('Sin guia')")
    await open()
    await command('Input.insertText', { text:'zzzzzz' })
    await capture('empty')
    await key('Escape')
    results.push({ name: 'focus', target: await evaluate("document.activeElement.outerHTML.split('>')[0]") })
    await writeFile(join(output,'states.json'),JSON.stringify(results,null,2))
    console.log(JSON.stringify({mobile,states:results.length}))
  } else await checkLibrary()

  async function checkLibrary() {
  await capture('initial')
  await evaluate("[...document.querySelectorAll('button')].find(button=>button.textContent.includes('Cargar mas imagenes')).click()")
  await wait("document.querySelectorAll('button.group.overflow-hidden').length===47")
  await capture('pagination')
  await evaluate("(()=>{const input=document.querySelector('input[placeholder=\"Buscar...\"]');input.value='Concept 44';input.dispatchEvent(new Event('input',{bubbles:true}))})()")
  await wait("document.querySelectorAll('button.group.overflow-hidden').length===1")
  await capture('search')
  await evaluate("document.querySelector('button.group.overflow-hidden').click()")
  await wait("document.body.innerText.includes('Historical preview')")
  await capture('detail')
  await evaluate("[...document.querySelectorAll('button')].find(button=>button.textContent.includes('Historical preview')).click()")
  await capture('history')
  const link = () => evaluate("[...document.links].find(a=>a.textContent.includes('Abrir en estudio'))?.getAttribute('href')")
  assert.match(await link(), /variant=history44/)
  const close = async () => {
    await evaluate("document.querySelector('[aria-label=\"Cerrar detalle de imagen\"]').click()")
    await wait("!document.body.innerText.includes('Detalle de imagen')")
  }
  await close()
  await evaluate(`(()=>{const input=document.querySelector('input[placeholder="Buscar..."]');input.value='';input.dispatchEvent(new Event('input',{bubbles:true}))})()`)
  await wait("document.querySelectorAll('button.group.overflow-hidden').length===40")
  await command('Fetch.enable',{patterns:[{urlPattern:'*/api/library/images/*',requestStage:'Response'}]})
  const open = async index => {
    await evaluate(`document.querySelectorAll('button.group.overflow-hidden')[${index}].click()`)
    for(let i=0;i<100 && !paused.length;i++)await delay(50)
    const request=paused.shift()
    assert.equal(request?.responseStatusCode,200)
    return request.requestId
  }
  const old=await open(0)
  await close()
  const current=await open(1)
  await command('Fetch.continueRequest',{requestId:current})
  await wait("document.body.innerText.includes('Historical preview')")
  const target=await link()
  await command('Fetch.continueRequest',{requestId:old})
  await delay(400)
  assert.equal(await link(),target)
  await capture('late-selection')
  await close()
  const closed=await open(0)
  await close()
  await command('Fetch.fulfillRequest',{requestId:closed,responseCode:400,body:Buffer.from('{"statusMessage":"Late fixture error"}').toString('base64')})
  await delay(400)
  assert.equal(await link(),undefined)
  assert.equal(await evaluate("document.body.innerText.includes('Late fixture error')"),false)
  await capture('late-close')
  await command('Fetch.disable')
  await command('Fetch.enable',{patterns:[{urlPattern:'*/api/library*page=2*',requestStage:'Response'}]})
  await evaluate("[...document.querySelectorAll('button')].find(button=>button.textContent.includes('Cargar mas imagenes')).click()")
  for(let i=0;i<100 && !paused.length;i++)await delay(50)
  const page=paused.shift()
  assert.equal(page?.responseStatusCode,200)
  await evaluate(`(()=>{const input=document.querySelector('input[placeholder="Buscar..."]');input.value='Concept 44';input.dispatchEvent(new Event('input',{bubbles:true}))})()`)
  await wait("document.querySelectorAll('button.group.overflow-hidden').length===1")
  await command('Fetch.continueRequest',{requestId:page.requestId})
  await delay(400)
  assert.equal(await evaluate("document.querySelectorAll('button.group.overflow-hidden').length"),1)
  await capture('late-page')
  await writeFile(join(output,'states.json'),JSON.stringify(results,null,2))
  console.log(JSON.stringify({states:results.map(state=>({name:state.name,cards:state.cards})),localFixture:true,externalHttpsBlocked:true}))
  }
}finally{ws?.close();browser.kill('SIGTERM');await delay(200);await rm(profile,{recursive:true,force:true})}

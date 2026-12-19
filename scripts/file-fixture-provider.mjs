// Test-process provider boundary: Google-shaped responses; no external request is sent.
import { appendFileSync, readFileSync } from 'node:fs'
if(!process.env.FILE_FIXTURE_PROVIDER_LOG || !/^\/workspace\/image-studio-bold-\d+\//.test(process.env.IMAGE_STUDIO_DB_PATH||'')) throw Error('Explicit isolated file fixture paths required')
if (process.env.SIMULATE_CONCEPT_BATCH === '1' && process.env.SIMULATE_STUDIO_IMAGE === '1') {
  appendFileSync(process.env.FILE_FIXTURE_PROVIDER_LOG + '.fixture', process.env.PORT, { flag: 'wx' })
}
const originalFetch=globalThis.fetch
globalThis.fetch=async(input,...args)=>{
  const url=new URL(typeof input==='string'||input instanceof URL?input:input.url)
  if(url.hostname==='generativelanguage.googleapis.com'){
    const body=typeof input==='object'&&'text'in input?await input.clone().text():args[0]?.body||''
    if (process.env.SIMULATE_CONCEPT_BATCH === '1' && String(body).includes('STYLE_SNAPSHOT_')) {
      appendFileSync(process.env.FILE_FIXTURE_PROVIDER_LOG + '.styles', JSON.stringify({
        original: String(body).includes('SnapshotOriginal'),
        edited: String(body).includes('SnapshotEdited')
      }) + '\n')
    }
    appendFileSync(process.env.FILE_FIXTURE_PROVIDER_LOG,JSON.stringify({path:url.pathname,simulated:true,failed:String(body).includes('FAIL_FIXTURE')})+'\n')
    if(String(body).includes('FAIL_FIXTURE'))throw Error('Simulated fixture provider failure')
    await new Promise(resolve=>setTimeout(resolve,String(body).includes('HOLD_FIXTURE')?5000:30))
    const text=String(body).includes('responseSchema')?JSON.stringify({description:'Fixture image description',tags:['fixture','blue','test']}):'# Fixture guide\n\n- Blue palette\n- Studio lighting'
    const conceptBatch = process.env.SIMULATE_CONCEPT_BATCH === '1' && String(body).includes('variantPrompts')
    const parts = conceptBatch ? [{ text: seedResponse(String(body)) }] : process.env.SIMULATE_STUDIO_IMAGE==='1'
      ? [{inlineData:{mimeType:'image/png',data:readFileSync(process.env.IMAGE_STUDIO_UPLOADS_ROOT+'/generated/fixture.png','base64')}}]
      : [{text}]
    return new Response(JSON.stringify({candidates:[{content:{role:'model',parts},finishReason:'STOP'}]}),{status:200,headers:{'content-type':'application/json'}})
  }
  if(!['127.0.0.1','localhost'].includes(url.hostname))throw Error('External network blocked by fixture preload')
  return originalFetch(input,...args)
}

function seedResponse(body) {
  if (body.includes('EMPTY_BATCH')) return '[]'
  if (body.includes('BROKEN_BATCH')) return '{'
  const styleId = Number(body.match(/STYLE_SNAPSHOT_(\d+)/)?.[1] || 0)
  const count = Number(body.match(/Genera (\d+) conceptos visuales/)?.[1])
  if (!count || count > 5) throw Error('Unexpected fixture count')
  return JSON.stringify(Array.from({length: count + 1}, (_, i) => ({
    title: 'Seed ' + i, subtitle: 'Fixture', rationale: 'Fixture',
    creativeStyleId: styleId, creativeStyleName: styleId ? 'Fixture suggestion' : '',
    variantPrompts: {
      '1:1': i === 1 ? 'FAIL_FIXTURE' : 'Square ' + i,
      '9:16': 'Portrait ' + i,
      '4:5': 'FAIL_FIXTURE'
    }
  })))
}

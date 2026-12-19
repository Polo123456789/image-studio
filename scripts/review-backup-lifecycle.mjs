import assert from 'node:assert/strict'
import { readFile, writeFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
const [origin,folder]=process.argv.slice(2),root=process.env.IMAGE_STUDIO_UPLOADS_ROOT
if(!origin?.startsWith('http://127.0.0.1:')||!/^\/workspace\/image-studio-bold-\d+\//.test(root||'')||!folder)throw Error('Explicit isolated review fixture paths required')
const get=async slug=>{const response=await fetch(origin+'/api/studio/projects/'+slug);assert.ok(response.ok);return response.json()}
const slugs=['fixture','fixture-other'],before=await Promise.all(slugs.map(get))
const exported=await fetch(origin+'/api/backup/export',{headers:{origin}});assert.ok(exported.ok);const bytes=Buffer.from(await exported.arrayBuffer())
const c=before[0].project.concepts[0],f=c.formats[0],v=f.variants[0]
const changed=await fetch(origin+'/api/studio/projects/fixture/review',{method:'PUT',headers:{origin,'content-type':'application/json'},body:JSON.stringify({conceptId:c.id,ratio:f.ratio,variantId:v.id,rating:v.reviewRating==='good'?'bad':'good'})});assert.ok(changed.ok);assert.notDeepEqual(await get('fixture'),before[0])
const file=join(root,'generated/fixture.png'),original=await readFile(file);await rm(file)
const form=new FormData();form.append('backup',new Blob([bytes],{type:'application/zip'}),'fixture.zip')
const restored=await fetch(origin+'/api/backup/import',{method:'POST',headers:{origin},body:form});assert.ok(restored.ok,await restored.text())
assert.deepEqual(await Promise.all(slugs.map(get)),before);assert.deepEqual(await readFile(file),original)
const result={bothProjectsRestored:true,ratingMutationRestored:true,fileBytesRestored:true,bytes:bytes.length}
await writeFile(join(folder,'backup-acceptance.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result))

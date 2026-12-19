import assert from 'node:assert/strict'
import { readFile, writeFile, rm } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { join, resolve } from 'node:path'
const [origin,folder]=process.argv.slice(2)
if(!origin?.startsWith('http://127.0.0.1:')||!folder||!process.env.IMAGE_STUDIO_DB_PATH||!process.env.IMAGE_STUDIO_UPLOADS_ROOT)throw Error('Explicit local fixture paths required')
const request=async(path,options={})=>{const response=await fetch(origin+path,{...options,headers:{origin,...options.headers}});assert.ok(response.ok,`${path}: ${response.status} ${response.ok?'':await response.text()}`);return response}
const before=await (await request('/api/studio/projects/alpha')).json()
const baseline=await (await request('/api/library?pageSize=100')).json()
const exported=await request('/api/backup/export')
assert.match(exported.headers.get('content-disposition'),/image-studio-backup-.*\.zip/)
const bytes=Buffer.from(await exported.arrayBuffer());assert.equal(Number(exported.headers.get('content-length')),bytes.length)
await writeFile(join(folder,'http-backup.zip'),bytes)
await request('/api/studio/projects/alpha/brief',{method:'PUT',headers:{'content-type':'application/json'},body:JSON.stringify({brief:{...before.project.brief,goal:'HTTP changed fixture'}})})
const originalPath=join(process.env.IMAGE_STUDIO_UPLOADS_ROOT,'generated/fixture.png'),original=await readFile(originalPath)
await rm(originalPath)
const form=new FormData();form.append('backup',new Blob([bytes],{type:'application/zip'}),'fixture.zip')
assert.deepEqual(await (await request('/api/backup/import',{method:'POST',body:form})).json(),{restored:true})
assert.deepEqual(await (await request('/api/studio/projects/alpha')).json(),before)
assert.deepEqual(await (await request('/api/library?pageSize=100')).json(),baseline)
assert.deepEqual(await readFile(originalPath),original)
// Mutate through the exact repository used after provider generation; no model call.
const helper=join(folder,'reinsert-format.mjs')
await writeFile(helper,`import {createJiti} from ${JSON.stringify(resolve('node_modules/jiti/lib/jiti.mjs'))};\nconst jiti=createJiti(import.meta.url);const r=jiti(${JSON.stringify(resolve('server/utils/studio/repository.ts'))});const c=jiti(${JSON.stringify(resolve('server/db/client.ts'))});let p=r.getStudioProjectBySlug('alpha');const current=p.concepts.find(x=>x.id==='c44').formats[0];p.concepts.find(x=>x.id==='c44').formats=[{...current,ratio:'9:16'}];r.saveStudioConcepts('alpha',p.concepts);p=r.getStudioProjectBySlug('alpha');p.concepts.find(x=>x.id==='c44').formats=[current];r.saveStudioConcepts('alpha',p.concepts);c.closeDbConnection();\n`)
const oldId=baseline.images.find(image=>image.conceptId==='c44').id
execFileSync('node',[helper],{env:process.env,stdio:'pipe'})
const after=await (await request('/api/library?pageSize=100')).json()
const newId=after.images.find(image=>image.conceptId==='c44').id
assert.notEqual(newId,oldId)
assert.equal((await fetch(origin+'/api/library/images/'+oldId)).status,404)
assert.equal((await request('/api/library/images/'+newId)).status,200)
const restore=new FormData();restore.append('backup',new Blob([bytes],{type:'application/zip'}),'fixture.zip')
await request('/api/backup/import',{method:'POST',body:restore})
assert.deepEqual(await (await request('/api/library?pageSize=100')).json(),baseline)
const result={actualHttpBackup:true,changedBriefRestored:true,missingFileRestored:true,connectionReopened:true,oldFormatIdRejected:true,newFormatIdAccepted:true,secondRestoreBaseline:true,bytes:bytes.length}
await writeFile(join(folder,'http-lifecycle.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result))

import assert from 'node:assert/strict'
import { readFile, writeFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
const [origin,folder]=process.argv.slice(2)
if(!origin?.startsWith('http://127.0.0.1:')||!folder||!process.env.IMAGE_STUDIO_UPLOADS_ROOT)throw Error('Explicit fixture origin, output and uploads required')
const call=async(path,options={})=>{const r=await fetch(origin+path,{...options,headers:{origin,'content-type':'application/json',...options.headers}});assert.ok(r.ok,`${path}: ${r.status} ${r.ok?'':await r.text()}`);return r.json()}
const paths=['/api/brands','/api/style-guides','/api/creative-styles','/api/studio/projects/alpha','/api/settings']
const before=await Promise.all(paths.map(path=>call(path)))
const response=await fetch(origin+'/api/backup/export',{headers:{origin}});assert.ok(response.ok);const bytes=Buffer.from(await response.arrayBuffer());await writeFile(join(folder,'catalog-backup.zip'),bytes)
await call('/api/brands',{method:'POST',body:JSON.stringify({name:'After backup brand',description:'Fixture',defaultStyleGuideId:null})})
await call('/api/style-guides',{method:'POST',body:JSON.stringify({name:'After backup guide',content:'Fixture content',brandId:null})})
await call('/api/creative-styles',{method:'POST',body:JSON.stringify({name:'After backup style',description:'Fixture',isActive:true,position:0})})
await call('/api/settings',{method:'POST',body:JSON.stringify({geminiApiKey:'',conceptGeneratorPrompt:'After backup concept',imageGeneratorPrompt:'After backup image',styleGuideReverseEngineeringPrompt:'After backup reverse'})})
const file=join(process.env.IMAGE_STUDIO_UPLOADS_ROOT,'generated/fixture.png'),original=await readFile(file);await rm(file)
const form=new FormData();form.append('backup',new Blob([bytes],{type:'application/zip'}),'fixture.zip');const restored=await fetch(origin+'/api/backup/import',{method:'POST',headers:{origin},body:form});assert.ok(restored.ok,await restored.text())
assert.deepEqual(await Promise.all(paths.map(path=>call(path))),before);assert.deepEqual(await readFile(file),original)
const result={catalogsRestored:true,projectRestored:true,fileRestored:true,reopenedQueries:true,settingsRestored:true,bytes:bytes.length};await writeFile(join(folder,'catalog-backup.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result))

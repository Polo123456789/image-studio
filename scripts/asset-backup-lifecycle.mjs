import assert from 'node:assert/strict'
import { readFile, writeFile, access } from 'node:fs/promises'
import { resolve, join } from 'node:path'
const [origin,folder]=process.argv.slice(2),uploads=process.env.IMAGE_STUDIO_UPLOADS_ROOT
if(!origin?.startsWith('http://127.0.0.1:')||!/^\/workspace\/image-studio-bold-\d+\//.test(uploads||'')||!folder)throw Error('Explicit isolated asset fixture required')
const get=async()=>{const r=await fetch(origin+'/api/assets');assert.ok(r.ok);return r.json()}
const before=await get();assert.equal(before.assets.length,1)
const asset=before.assets[0];assert.ok(asset.fileUrl.startsWith('/uploads/assets/'))
const file=resolve(uploads,asset.fileUrl.slice('/uploads/'.length));assert.ok(file.startsWith(resolve(uploads)+'/'))
const original=await readFile(file),exported=await fetch(origin+'/api/backup/export',{headers:{origin}});assert.ok(exported.ok)
const bytes=Buffer.from(await exported.arrayBuffer())
const deleted=await fetch(origin+'/api/assets/'+asset.id,{method:'DELETE',headers:{origin}});assert.ok(deleted.ok)
assert.equal((await get()).assets.length,0);await assert.rejects(access(file))
const form=new FormData();form.append('backup',new Blob([bytes],{type:'application/zip'}),'fixture.zip')
const restored=await fetch(origin+'/api/backup/import',{method:'POST',headers:{origin},body:form});assert.ok(restored.ok,await restored.text())
assert.deepEqual(await get(),before);assert.deepEqual(await readFile(file),original)
const result={assetDeletedThroughHttp:true,assetRecordRestored:true,assetFileBytesRestored:true,bytes:bytes.length}
await writeFile(join(folder,'asset-backup.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result))

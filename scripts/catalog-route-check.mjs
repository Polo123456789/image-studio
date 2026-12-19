import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

const [origin, root] = process.argv.slice(2)
if (!/^http:\/\/127\.0\.0\.1:43\d\d$/.test(origin) || !/^\/workspace\/image-studio-bold-\d+\/run\d+$/.test(root)) throw Error('Isolated fixture required')
const headers = { origin, 'content-type': 'application/json' }
const api = origin + '/api/'
const errors = []
for (const [path, label] of [['brands','Brand'], ['style-guides','Style guide'], ['assets','Asset']]) {
  for (const method of ['PUT', 'DELETE']) {
    for (const id of ['0','-1','1.5','abc','Infinity','999999']) {
      const body = method === 'PUT' ? (id === '999999' ? '{}' : '{') : undefined
      const response = await fetch(api + path + '/' + id, {method, headers, body})
      const error = await response.json()
      assert.equal(response.status, id === '999999' ? 404 : 400)
      if (id !== '999999') assert.equal(error.statusMessage, label + ' id is invalid')
      errors.push([method,path,id,response.status,error.statusMessage])
    }
  }
}
const bytes = await readFile(join(root,'uploads/generated/fixture.png'))
const form = new FormData()
form.append('file', new Blob([bytes], {type:'image/png'}), 'fixture.png')
const upload = await fetch(api+'assets',{method:'POST',headers:{origin},body:form})
assert.ok(upload.ok)
const {asset} = (await upload.json()).uploads[0]
const url = api+'assets/'+asset.id
const update = await fetch(url,{method:'PUT',headers,body:JSON.stringify({brandId:null})})
assert.equal((await update.json()).id,asset.id)
assert.deepEqual(await readFile(join(root,asset.fileUrl.slice(1))),bytes)
const deletion = await fetch(url,{method:'DELETE',headers})
assert.deepEqual(await deletion.json(),{success:true})
await assert.rejects(readFile(join(root,asset.fileUrl.slice(1))),{code:'ENOENT'})
console.log(JSON.stringify({errors,assetUpdated:true,assetFileDeleted:true}))

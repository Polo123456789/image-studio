import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

const [origin, folder] = process.argv.slice(2)
if (!/^http:\/\/127\.0\.0\.1:41[0-9]{2}$/.test(origin) || !/^\/workspace\/image-studio-bold-\d+\/run\d+$/.test(folder)) throw Error('Isolated local fixtures required')
const headers = { origin, 'Content-Type': 'application/json' }
const request = (path, method, body) => fetch(origin + '/api/' + path, { method, headers, body: JSON.stringify(body) })
const list = async () => (await (await request('assets', 'GET')).json()).assets
const [first] = await list()
assert.equal(first.name, 'Fixture asset')
const bytes = await readFile(join(folder, first.fileUrl.slice(1)))
const brand = await (await request('brands', 'POST', { name:'Fixture owner', description:'', defaultStyleGuideId:null })).json()
assert.ok(brand.id)
async function upload(data, brandId) {
  const body = new FormData()
  body.append('file', new Blob([data], {type:'image/png'}), 'HOLD_FIXTURE.png')
  if (brandId) body.append('brandId', String(brandId))
  const response = await fetch(origin + '/api/assets', {method:'POST', headers:{origin}, body})
  if (!response.ok) return {status:response.status}
  return (await response.json()).uploads[0]
}
const same = await upload(bytes)
assert.deepEqual(same, {asset:first, duplicate:true})
const moved = await upload(bytes, brand.id)
assert.equal(moved.asset.brandName, brand.name)
assert.equal(moved.asset.id, first.id)
const path = 'assets/' + first.id
assert.equal((await request(path,'PUT',{brandId:999999})).status,400)
assert.equal((await (await request(path,'PUT',{brandId:null})).json()).brandId,null)
const raceBytes = Buffer.concat([bytes, Buffer.from('race')])
const race = await Promise.all([upload(raceBytes),upload(raceBytes)])
assert.deepEqual(race.map(item=>item.duplicate).sort(),[false,true])
assert.equal(race[0].asset.id,race[1].asset.id)
const rows = await list()
assert.equal(rows.length,2)
const other = rows.find(row=>row.id!==first.id)
assert.deepEqual(await readFile(join(folder,other.fileUrl.slice(1))),raceBytes)
assert.equal((await request('assets/'+other.id,'DELETE')).status,200)
await assert.rejects(readFile(join(folder,other.fileUrl.slice(1))), {code:'ENOENT'})
for (const method of ['PUT','DELETE']) assert.equal((await request('assets/'+other.id,method,method==='PUT'?{}:undefined)).status,404)
console.log(JSON.stringify({duplicate:true, reassigned:true, deleted:true, race:race.map(x=>x.status ?? x.duplicate).sort(), rows:rows.length}))

// Run with Node because better-sqlite3 uses a native addon.
import assert from 'node:assert/strict'
import { createApp, createError, createRouter, toWebHandler } from 'h3'
import { createJiti } from 'jiti'

assert.ok(process.env.IMAGE_STUDIO_DB_PATH && process.env.IMAGE_STUDIO_UPLOADS_ROOT)
assert.equal(process.env.GEMINI_API_KEY, '')
globalThis.createError = createError
const load = createJiti(import.meta.url)
const router = createRouter()
const catalogs = { brands: 'Brand', 'style-guides': 'Style guide', assets: 'Asset' }
for (const path of Object.keys(catalogs)) {
  const route = name => load(`../server/api/${path}/${name}.ts`).default
  if (path !== 'assets') router.post('/' + path, route('index.post'))
  router.put('/' + path + '/:id', route('[id].put'))
  router.delete('/' + path + '/:id', route('[id].delete'))
}
const send = toWebHandler(createApp().use(router))
async function request(path, method, payload, status = 200) {
  const res = await send(new Request('http://fixture.test/' + path, {
    method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload)
  }))
  const json = await res.json()
  assert.equal(res.status, status, JSON.stringify(json))
  return json
}

for (const [path, label] of Object.entries(catalogs)) {
  for (const method of ['PUT', 'DELETE']) {
    for (const id of ['0', '-2', '1.5', 'abc']) {
      const error = await request(path + '/' + id, method, undefined, 400)
      assert.equal(error.statusMessage, label + ' id is invalid')
    }
    await request(path + '/999', method, method === 'PUT' ? {} : undefined, 404)
  }
}
const brand = { name: ' Norte ', description: ' Una marca ' }
const owner = await request('brands', 'POST', brand)
assert.equal(owner.name, 'Norte')
const guide = { name: 'Guía', brandId: owner.id, content: 'Texto' }
const saved = await request('style-guides', 'POST', guide)
await request('style-guides', 'POST', guide, 409)
await request('brands', 'POST', { ...brand, name: 'Otra', defaultStyleGuideId: saved.id }, 400)
const { createAssetFromUpload } = load('../server/utils/assets.ts')
const data = new FormData()
data.set('file', new File(['fixture'], 'Café.PNG', { type: 'image/png' }))
const [a, b] = await Promise.all([createAssetFromUpload(data), createAssetFromUpload(data)])
assert.equal(a.uploads[0].asset.id, b.uploads[0].asset.id)
assert.deepEqual([a.uploads[0].duplicate, b.uploads[0].duplicate].sort(), [false, true])
data.set('brandId', String(owner.id))
const { asset, duplicate } = (await createAssetFromUpload(data)).uploads[0]
assert.ok(duplicate)
assert.equal(asset.brandName, 'Norte')
const updated = await request('brands/' + owner.id, 'PUT', { ...brand, defaultStyleGuideId: saved.id })
assert.equal(updated.assetCount, 1)
assert.equal(updated.styleGuideCount, 1)
assert.equal(updated.defaultStyleGuideName, 'Guía')
assert.deepEqual(await request('assets/' + asset.id, 'DELETE'), { success: true })
assert.deepEqual(await request('brands/' + owner.id, 'DELETE'), { success: true })
assert.equal(load('../server/utils/style-guides.ts').getStyleGuides().guides[0].brandId, null)
console.log('ok')

import assert from 'node:assert/strict'
import { readFile, readdir, writeFile, unlink } from 'node:fs/promises'
import { join, basename } from 'node:path'

const [origin, folder, fixtures] = process.argv.slice(2)
assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/)
assert.match(folder, /^\/workspace\/image-studio-bold-\d+\/run\d+$/)
assert.match(fixtures, /^\/workspace\/image-studio-bold-\d+$/)
const list = async () => (await (await fetch(origin + '/api/creative-styles')).json()).styles
const style = (await list()).find(row => !row.referenceImageUrl && !row.name.includes('Packshot'))
const url = origin + '/api/creative-styles/' + style.id + '/reference'
const dir = join(folder, 'uploads/creative-styles')
async function upload(name, mime) {
  const form = new FormData()
  form.set('file', new Blob([await readFile(join(fixtures, name))], { type: mime }), name)
  const result = await fetch(url, { method: 'POST', headers: { origin }, body: form })
  assert.equal(result.status, 200)
  return (await result.json()).style.referenceImageUrl
}
const initial = await upload('a.png', 'image/png')
const existing = await readdir(dir)
const marker = join(folder, 'race-active')
await writeFile(marker, '', { flag: 'wx' })
try {
  const responses = await Promise.all([upload('a.png', 'image/png'), upload('b.webp', 'image/webp')])
  const current = (await list()).find(row => row.id === style.id).referenceImageUrl
  const files = await readdir(dir)
  assert.ok(!files.includes(basename(initial)))
  assert.ok(responses.includes(current))
  assert.deepEqual(await readFile(join(folder, current)), await readFile(join(fixtures, current.endsWith('.png') ? 'a.png' : 'b.webp')))
  const leftover = files.filter(file => !existing.includes(file) && file !== basename(current))
  assert.equal(leftover.length, 0)
  const fail = join(folder, 'fail-write')
  await writeFile(fail, '', { flag: 'wx' })
  try {
    const body = new FormData()
    body.set('file', new Blob([await readFile(join(fixtures, 'a.png'))], { type: 'image/png' }), 'a.png')
    assert.equal((await fetch(url, { method: 'POST', headers: { origin }, body })).status, 500)
    assert.deepEqual(await readdir(dir), files)
    assert.equal((await list()).find(row => row.id === style.id).referenceImageUrl, current)
    assert.deepEqual(await readFile(join(folder, current)), await readFile(join(fixtures, current.endsWith('.png') ? 'a.png' : 'b.webp')))
  } finally {
    await unlink(fail)
  }
  console.log(JSON.stringify({ statuses: [200, 200], responses: responses.map(path => path.split('.').pop()),
    current: current.split('.').pop(), initialRemoved: true, currentBytesMatch: true, unreferenced: leftover.length }))
} finally {
  await unlink(marker)
}

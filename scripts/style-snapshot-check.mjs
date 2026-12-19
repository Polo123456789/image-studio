import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { setTimeout as sleep } from 'node:timers/promises'

const [origin, folder] = process.argv.slice(2)
assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/)
assert.match(folder, /^\/workspace\/image-studio-bold-\d+\/run\d+$/)
assert.equal(await readFile(folder + '/provider.fixture', 'utf8'), new URL(origin).port)
async function api(path, body, method = 'POST') {
  const response = await fetch(origin + '/api/' + path, body ? {
    method, headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify(body)
  } : {})
  const data = await response.json()
  assert.ok(response.ok, JSON.stringify(data).slice(0, 300))
  return data
}
const project = async () => (await api('studio/projects/fixture')).project
const { brief } = await project()
const { style } = await api('creative-styles', { name: 'SnapshotOriginal', description: 'Initial', isActive: true })
const edit = isActive => api('creative-styles/' + style.id, { name: 'SnapshotEdited', description: 'Edited', isActive }, 'PUT')
const prompts = async () => {
  const log = await readFile(folder + '/provider.styles', 'utf8').catch(error => {
    if (error.code !== 'ENOENT') throw error
    return ''
  })
  return log.trim().split('\n').filter(Boolean).map(line => JSON.parse(line))
}
async function generate(hold) {
  const goal = 'STYLE_SNAPSHOT_' + style.id + (hold ? ' HOLD_FIXTURE' : '')
  const result = await api('studio/concepts', { projectSlug: 'fixture', brief: { ...brief, goal } })
  const concept = result.concepts[0]
  assert.equal(concept.creativeStyleName, 'Fixture suggestion')
  assert.equal((await project()).concepts[0].creativeStyleId, concept.creativeStyleId)
  return concept.creativeStyleId
}
for (const [i, active] of [true, false, true].entries()) {
  let pending = true
  const generation = generate(true).finally(() => { pending = false })
  for (let n = 0; n < 150 && (await prompts()).length <= i; n++) await sleep(20)
  assert.equal((await prompts()).length, i + 1)
  await edit(active)
  assert.ok(pending)
  assert.equal(await generation, i === 2 ? null : style.id)
}
assert.equal(await generate(false), style.id)
const seen = await prompts()
assert.deepEqual(seen.map(p => [p.original, p.edited]), [[true,false],[false,true],[false,false],[false,true]])
console.log(JSON.stringify({seen, accepted:[true,true,false,true]}))

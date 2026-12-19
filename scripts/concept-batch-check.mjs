import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const [origin, folder] = process.argv.slice(2)
assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/)
assert.match(folder, /^\/workspace\/image-studio-bold-\d+\/run\d+$/)
assert.equal(await readFile(folder + '/provider.fixture', 'utf8'), new URL(origin).port)
const log = () => readFile(folder + '/provider', 'utf8')
const project = async () => (await (await fetch(origin + '/api/studio/projects/fixture')).json()).project
const brief = { ...(await project()).brief, conceptCount: 2, aspectRatios: ['1:1', '9:16', '4:5'] }
const post = async (path, body, status = 200) => {
  const response = await fetch(origin + '/api/studio/' + path, {
    method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify(body)
  })
  const result = await response.json()
  assert.equal(response.status, status, JSON.stringify(result).slice(0, 300))
  return result
}
const initial = goal => ({ projectSlug: 'fixture', brief: { ...brief, goal } })
for (const goal of ['EMPTY_BATCH', 'BROKEN_BATCH']) {
  const error = await post('concepts', initial(goal), 502)
  console.log(error.statusMessage)
  assert.equal((await project()).brief.goal, goal)
  assert.equal((await project()).concepts[0].id, 'c1')
}
const { concepts } = await post('concepts', initial('Normal'))
assert.deepEqual(concepts.map(c => c.title), ['Seed 0', 'Seed 1'])
assert.equal(concepts[0].formats[0].variants[0].mode, 'preview')
assert.ok(concepts[1].formats[0].generationError)
const pending = () => post('generate-pending-formats', { projectSlug: 'fixture', conceptId: concepts[0].id })
const first = (await pending()).concept
assert.deepEqual(first.formats.map(f => f.variants.length), [1, 1, 0])
assert.ok(first.formats[2].generationError)
assert.deepEqual((await pending()).concept, first)
const append = count => post('projects/fixture/concepts/append', { count })
assert.equal((await append(0)).concepts.length, 1)
assert.equal((await append(2.9)).concepts.length, 2)
const saved = await project()
assert.equal(saved.brief.conceptCount, 2)
assert.deepEqual(saved.concepts.map(c => c.title), ['Seed 0','Seed 1','Seed 0','Seed 0','Seed 1'])
assert.deepEqual(saved.concepts[0], first)
console.log(JSON.stringify(saved.concepts.map(c => c.formats.map(f => ({
  ratio: f.ratio, prompt: f.promptDraft, error: f.generationError,
  versions: f.variants.map(v => [v.mode, v.label, v.imageHash, v.id === f.activeVariantId])
})))))
const requests = (await log()).trim().split('\n').map(line => JSON.parse(line))
assert.equal(requests.length, 13)
assert.ok(requests.every(request => request.simulated))
assert.deepEqual(requests.flatMap((request, i) => request.failed ? [i] : []), [4, 6, 7, 12])
console.log(requests.length)

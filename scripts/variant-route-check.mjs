// Run on a fresh review-browser-fixture with file-fixture-provider and SIMULATE_STUDIO_IMAGE=1.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const [origin, log] = process.argv.slice(2)
assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/)
assert.match(log, /^\/workspace\/image-studio-bold-\d+\//)
const regenerate = 'regenerate-variant'
const finalize = 'finalize-variant'
const pending = 'generate-pending-formats'
const reference = { previewVariantId: 'active1', strategy: 'reference' }
const target = { projectSlug: 'fixture', conceptId: 'c1', ratio: '1:1', prompt: 'Unused' }

async function send(route, args, status = 200) {
  const response = await fetch(origin + '/api/studio/' + route, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ...target, ...args })
  })
  assert.equal(response.status, status)
  const body = await response.json()
  console.log(status, JSON.stringify(body).replaceAll(origin, 'LOCAL').replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, 'TIME'))
  return body.concept?.formats[0]
}

await send(regenerate, { fromReview: 'true' }, 400)
await send(finalize, { ...reference, previewVariantId: 'active2' }, 400)
await send(pending, { conceptId: 'absent' }, 404)
await send(regenerate, { sourceVariantId: 'active2' }, 400)
assert.equal((await send(pending, {})).activeVariantId, 'active1')
const failed = await send(regenerate, { prompt: 'FAIL_FIXTURE' })
assert.ok(failed.generationError)
assert.equal(failed.activeVariantId, 'active1')
assert.equal(failed.promptDraft, 'FAIL_FIXTURE')
const retry = await send(regenerate, { prompt: 'New' })
assert.equal(retry.generationError, null)
assert.equal(retry.variants[0].prompt, 'New')
const review = await send(regenerate, { fromReview: true, sourceVariantId: 'history1' })
assert.equal(review.variants.find(item => item.id === 'history1').reviewRating, 'bad')
assert.equal(review.variants[0].prompt, 'Draft')
const resized = await send(regenerate, { targetSize: '2K', sourceVariantId: 'active1' })
assert.equal(resized.variants[0].label, '1:1 final 2K')
for (const strategy of ['reference', 'prompt']) {
  const format = await send(finalize, { ...reference, strategy })
  assert.equal(format.variants[0].label, '1:1 final 4K')
  assert.equal(format.variants[0].prompt, 'Draft')
}
const calls = (await readFile(log, 'utf8')).trim().split('\n').map(line => JSON.parse(line))
assert.deepEqual(calls.map(call => call.failed), [true, false, false, false, false, false])

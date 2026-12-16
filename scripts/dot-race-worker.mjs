import { createJiti } from 'jiti'
import { appendFileSync } from 'node:fs'
const jiti = createJiti(import.meta.url, { interopDefault: true })
const { startCampaign } = jiti('../server/utils/dot/campaigns.ts')
const { fingerprint } = jiti('../server/utils/dot/contract.ts')
const slug = process.env.DOT_TEST_SLUG
const fake = {
  configured: () => true,
  seeds: async () => {
    appendFileSync(process.env.DOT_TEST_CALLS, 'seed\n')
    await new Promise(resolve => setTimeout(resolve, 100))
    return []
  },
  concept: async () => { throw new Error('No image expected') }
}
process.send({ ready: true })
process.once('message', async () => {
  try {
    const result = await startCampaign(slug, process.env.DOT_TEST_KEY, fingerprint('POST', `/api/dot/v1/campaigns/${slug}/start`, {}), fake)
    process.send({ state: result.body.state, status: result.status })
  } catch (e) { process.send({ code: e.code, retryAfter: e.retryAfter }) }
  finally { process.disconnect() }
})

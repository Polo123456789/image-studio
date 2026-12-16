import { defineEventHandler, setHeader, setResponseStatus } from 'h3'
import { authorization, dotHttp } from '../utils/dot/http'

export default defineEventHandler(async event => {
  // The whole namespace is owned here, including unknown paths and methods.
  const path = event.path.split('?')[0]!
  if (/^\/api\/dot(?:\/|$)/.test(path)) return dotHttp(event)
  const headers = authorization(event)
  if (headers.some(h => /dot_v1_/i.test(h))) {
    setHeader(event, 'Cache-Control', 'no-store')
    setResponseStatus(event, 403)
    return { error: { code: 'forbidden', message: 'Estas credenciales no permiten esta operación.' } }
  }
})

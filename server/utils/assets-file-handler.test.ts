import { afterAll, expect, test } from 'bun:test'
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createApp, createError, defineEventHandler, getRouterParam, setHeader, toWebHandler } from 'h3'

// Load the actual route with only its assets-directory import replaced. Importing
// assets.ts would open the app database and load model integration code.
const root = await mkdtemp(join(tmpdir(), 'asset-route-regression-'))
const assetsDirectory = join(root, 'assets')
await mkdir(assetsDirectory)
await mkdir(join(root, 'assets-sibling'))
await writeFile(join(root, 'outside.svg'), 'outside-secret')
await writeFile(join(root, 'assets-sibling', 'outside.svg'), 'sibling-secret')
const routePath = resolve('server/routes/uploads/assets/[...file].ts')
const helperUrl = pathToFileURL(resolve('server/utils/image-file-handler.ts')).href
const routeSource = process.env.ASSET_ROUTE_BASE_REF
  ? execFileSync('git', ['show', `${process.env.ASSET_ROUTE_BASE_REF}:server/routes/uploads/assets/[...file].ts`], { encoding: 'utf8' })
  : await readFile(routePath, 'utf8')
const source = routeSource
  .replace(/import \{ assetsDirectory \} from '[^']+'/u, `const assetsDirectory = ${JSON.stringify(assetsDirectory)}`)
  .replace("'../../../utils/image-file-handler'", JSON.stringify(helperUrl))
Object.assign(globalThis, { createError, defineEventHandler, getRouterParam, setHeader })
const fixturePath = join(root, 'route.ts')
await writeFile(fixturePath, source)
const handler = (await import(pathToFileURL(fixturePath).href)).default
const request = (file?: string) => toWebHandler(createApp().use(event => {
  event.context.params = file === undefined ? {} : { file }
  return handler(event)
}))(new Request('http://fixture.test/uploads/assets/image'))
afterAll(() => rm(root, { recursive: true, force: true }))

test.each([
  ['svg', 'image/svg+xml'], ['GIF', 'image/gif'], ['jpg', 'image/jpeg'],
  ['jpeg', 'image/jpeg'], ['png', 'image/png'], ['webp', 'image/webp'],
  ['unknown', 'application/octet-stream']
])('asset route preserves bytes, MIME and headers for %s', async (extension, mime) => {
  const name = `a..b.${extension}`
  const bytes = new Uint8Array([60, 115, 118, 103, 62, 0, 255])
  await writeFile(join(assetsDirectory, name), bytes)
  const response = await request(` ${name} `)
  expect(response.status).toBe(200)
  expect(response.headers.get('content-type')).toBe(mime)
  expect(response.headers.get('cache-control')).toBe('public, max-age=31536000, immutable')
  expect(response.headers.get('x-content-type-options')).toBeNull()
  expect(new Uint8Array(await response.arrayBuffer())).toEqual(bytes)
})

test.each([undefined, '', '  ', 'missing.svg', '../outside.svg', '../../outside.svg', '../assets-sibling/outside.svg', join(root, 'outside.svg')])(
  'asset route retains 404 and its message for %j', async file => {
    const response = await request(file)
    expect(response.status).toBe(404)
    expect((await response.json()).statusMessage).toBe('Asset not found')
  }
)

test('asset route retains nested and absolute paths within its directory', async () => {
  await mkdir(join(assetsDirectory, 'nested'))
  const path = join(assetsDirectory, 'nested', 'image.svg')
  await writeFile(path, '<svg/>')
  for (const file of ['nested/image.svg', path]) {
    const response = await request(file)
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('image/svg+xml')
    expect(await response.text()).toBe('<svg/>')
  }
})

test('asset route retains non-ENOENT errors for a directory request', async () => {
  const response = await request('.')
  expect(response.status).toBe(500)
})

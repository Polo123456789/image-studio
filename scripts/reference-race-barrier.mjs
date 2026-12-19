// Fixture server only. Both real writes must finish before either DB update.
import fs from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import { dirname, join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

const root = process.env.IMAGE_STUDIO_UPLOADS_ROOT
if (!/^\/workspace\/image-studio-bold-\d+\/run\d+\/uploads$/.test(root || '')) throw Error('Isolated fixture required')
const open = fs.open
let release
const gate = new Promise(resolve => { release = resolve })
let writes = 0
fs.open = async (path, ...args) => {
  const handle = await open(path, ...args)
  if (typeof path === 'string' && dirname(path) === join(root, 'creative-styles') && args[0] === 'wx') {
    const write = handle.writeFile.bind(handle)
    handle.writeFile = async data => {
      if (existsSync(join(root, '../fail-write'))) {
        await write(data.subarray(0, 2))
        throw Error('Simulated partial write')
      }
      await write(data)
      if (existsSync(join(root, '../race-active'))) await barrier(path)
    }
  }
  return handle
}
async function barrier(path) {
  if (++writes === 2) release()
  await Promise.race([gate, sleep(5000, null, { ref: false }).then(() => { throw Error('Second write missing') })])
  if (path.endsWith('.webp')) await sleep(200)
}
syncBuiltinESMExports()

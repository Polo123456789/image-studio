import { test, expect } from 'bun:test'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

test('Dot HTTP and durable campaign integration with isolated SQLite and fake provider', () => {
  const root = mkdtempSync(join(tmpdir(), 'image-studio-dot-'))
  try {
    const env = { ...process.env, IMAGE_STUDIO_DB_PATH: join(root, 'local.db'), IMAGE_STUDIO_UPLOADS_ROOT: join(root, 'uploads'), GEMINI_API_KEY: '', TEST_RESULT_PATH: join(root, 'result.json') }
    execFileSync('bun', ['run', 'db:migrate'], { env, stdio: 'pipe' })
    execFileSync('node', [resolve('scripts/dot-integration-harness.mjs')], { env, encoding: 'utf8', timeout: 60000, stdio: ['ignore', 'pipe', 'inherit'] })
    expect(JSON.parse(readFileSync(env.TEST_RESULT_PATH, 'utf8'))).toEqual({ passed: true })
  } finally { rmSync(root, { recursive: true, force: true }) }
}, 65000)

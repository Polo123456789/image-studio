import { test, expect } from 'bun:test'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test('catalog routes preserve validation, scoped defaults, counts and duplicate uploads', () => {
  const root = mkdtempSync(join(tmpdir(), 'studio-catalog-'))
  try {
    const env = {
      ...process.env, GEMINI_API_KEY: '',
      IMAGE_STUDIO_DB_PATH: join(root, 'local.db'),
      IMAGE_STUDIO_UPLOADS_ROOT: join(root, 'uploads')
    }
    execFileSync('bun', ['run', 'db:migrate'], { env, stdio: 'pipe' })
    const result = execFileSync('node', ['scripts/catalog-integration-harness.mjs'], { env, encoding: 'utf8' })
    expect(result.trim()).toBe('ok')
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}, 15000)

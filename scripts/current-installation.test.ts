import { afterEach, expect, test } from 'bun:test'
import { execFileSync } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Database } from 'bun:sqlite'

const roots: string[] = []
afterEach(async () => { await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true }))) })

test('clean installation creates the current schema and migration is idempotent', async () => {
  const root = await mkdtemp(join(tmpdir(), 'image-studio-clean-install-'))
  roots.push(root)
  const databasePath = join(root, 'clean.db')
  const env = { ...process.env, IMAGE_STUDIO_DB_PATH: databasePath }
  for (let run = 0; run < 2; run++) {
    execFileSync('bun', ['run', 'db:migrate'], { env, stdio: 'pipe' })
    // This is the genuine sqlite3 executable, not a fixture or SQL wrapper.
    expect(execFileSync('sqlite3', [databasePath, 'PRAGMA integrity_check;'], { encoding: 'utf8' }).trim()).toBe('ok')
    const db = new Database(databasePath, { readonly: true })
    try {
      expect(db.query("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name != '__drizzle_migrations' ORDER BY name").all())
        .toEqual(['app_settings', 'assets', 'brands', 'creative_styles', 'document_format_order', 'document_variant_order', 'project_documents', 'style_guides'].map(name => ({ name })))
      const columns = db.query('PRAGMA table_info(project_documents)').all() as { name: string }[]
      expect(columns.map(c => c.name)).toEqual(expect.arrayContaining(['slug', 'revision', 'document', 'created_at', 'updated_at']))
      expect(db.query("SELECT count(*) AS count FROM sqlite_master WHERE name LIKE 'studio_%'").get()).toEqual({ count: 0 })
      expect(db.query('PRAGMA foreign_key_check').all()).toEqual([])
      expect(db.query('SELECT count(*) AS count FROM project_documents').get()).toEqual({ count: 0 })
    } finally { db.close() }
  }
})

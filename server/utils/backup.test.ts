import { afterEach, describe, expect, test } from 'bun:test'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

import { Database } from 'bun:sqlite'
import sharp from 'sharp'

const temporaryDirectories: string[] = []

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map(path => rm(path, { recursive: true, force: true })))
})

describe('backup v2', () => {
  test.each(['current', 'before-dot', 'before-pauses', 'before-regeneration', 'before-review'])('restaura evaluaciones y versiones reemplazadas: schema=%s', async (version) => {
    const root = await mkdtemp(join(tmpdir(), 'image-studio-backup-test-'))
    temporaryDirectories.push(root)
    const databasePath = join(root, 'local.db')
    const uploadsRoot = join(root, 'uploads')
    const original = await sharp({ create: { width: 4, height: 3, channels: 4, background: '#2255aa' } }).png().toBuffer()
    const thumbnail = await sharp(original).webp().toBuffer()
    const asset = Buffer.from('asset-png-bytes')
    const reference = Buffer.from('reference-jpeg-bytes')

    await Promise.all([
      mkdir(join(uploadsRoot, 'generated', 'originals', 'aa'), { recursive: true }),
      mkdir(join(uploadsRoot, 'generated', 'thumbnails', 'aa'), { recursive: true }),
      mkdir(join(uploadsRoot, 'assets'), { recursive: true }),
      mkdir(join(uploadsRoot, 'creative-styles'), { recursive: true })
    ])
    await Promise.all([
      writeFile(join(uploadsRoot, 'generated', 'originals', 'aa', 'original.png'), original),
      writeFile(join(uploadsRoot, 'generated', 'thumbnails', 'aa', 'thumb.webp'), thumbnail),
      writeFile(join(uploadsRoot, 'assets', 'asset.png'), asset),
      writeFile(join(uploadsRoot, 'creative-styles', 'reference..jpg'), reference)
    ])

    execFileSync('bun', ['run', 'db:migrate'], {
      cwd: resolve('.'),
      env: { ...process.env, IMAGE_STUDIO_DB_PATH: databasePath },
      encoding: 'utf8'
    })
    const sqlite = new Database(databasePath)
    if (version !== 'current') {
      sqlite.exec('DROP TABLE dot_requests; DROP TABLE dot_campaigns')
      sqlite.exec('DELETE FROM __drizzle_migrations WHERE created_at = (SELECT max(created_at) FROM __drizzle_migrations)')
    }
    if (!['current', 'before-dot'].includes(version)) {
      sqlite.exec('DROP TABLE studio_project_style_pauses')
      sqlite.exec('DELETE FROM __drizzle_migrations WHERE created_at = (SELECT max(created_at) FROM __drizzle_migrations)')
    }
    if (version === 'before-regeneration' || version === 'before-review') {
      sqlite.exec('ALTER TABLE studio_variants DROP COLUMN review_excluded')
      sqlite.exec('DELETE FROM __drizzle_migrations WHERE created_at = (SELECT max(created_at) FROM __drizzle_migrations)')
    }
    if (version === 'before-review') {
      sqlite.exec('ALTER TABLE studio_variants DROP COLUMN review_rating')
      sqlite.exec('DELETE FROM __drizzle_migrations WHERE created_at = (SELECT max(created_at) FROM __drizzle_migrations)')
    }
    sqlite.query("insert into studio_projects values (1, 'proyecto', 'Original', '{}', 1, 1)").run()
    sqlite.query("insert into assets values (1, 'Asset', 'asset.png', '/uploads/assets/asset.png', 'image/png', ?, ?, '', '[]', null, 1, 1)")
      .run(asset.length, createHash('sha256').update(asset).digest('hex'))
    sqlite.query("insert into creative_styles values (1, 'Estilo', '', '/uploads/creative-styles/reference..jpg', 0, 1, 1, 1)").run()
    sqlite.query(`
      insert into studio_concepts (
        id, project_id, concept_key, title, subtitle, rationale, approved_at,
        position, discarded_at, created_at, updated_at, creative_style_id, creative_style_name
      ) values (1, 1, 'concepto', 'Concepto', '', '', null, 0, null, 1, 1, null, null)
    `).run()
    sqlite.query(`
      insert into studio_concept_formats (
        id, concept_id, ratio, is_preview_source, prompt_draft,
        generation_error, active_variant_key, created_at, updated_at
      ) values (1, 1, '1:1', 0, '', null, 'v1', 1, 1)
    `).run()
    sqlite.query(`
      insert into studio_variants (
        id, format_id, variant_key, label, mode, prompt, image_url, created_at,
        thumbnail_url, image_mime_type, image_file_size, image_width, image_height, image_hash
      ) values (1, 1, 'v1', 'V1', 'final', '', '/uploads/generated/originals/aa/original.png', 1,
        '/uploads/generated/thumbnails/aa/thumb.webp', 'image/png', ?, 4, 3, ?)
    `)
      .run(original.length, createHash('sha256').update(original).digest('hex'))
    if (version !== 'before-review') sqlite.exec("UPDATE studio_variants SET review_rating = 'good' WHERE id = 1")
    if (['current', 'before-dot', 'before-pauses'].includes(version)) sqlite.exec('UPDATE studio_variants SET review_excluded = 1 WHERE id = 1')
    if (version === 'current') {
      sqlite.exec('INSERT INTO studio_project_style_pauses (project_id, creative_style_id) VALUES (1, 1)')
      sqlite.exec("INSERT INTO dot_campaigns (project_id,principal,assets_json,state,requested_concepts,preview_count,budget_day,claim_id) VALUES (1,'dot-owner','[]','partial',2,1,'2026-12-16','fixture-claim')")
      sqlite.exec("INSERT INTO dot_requests VALUES ('dot-owner','fixture-key','fixture-hash','start',1,'2026-12-16T18:00:00Z')")
    }
    sqlite.close()

    const resultPath = join(root, 'result.json')
    execFileSync('node', [resolve('scripts/backup-integration-harness.mjs')], {
      cwd: resolve('.'),
      env: {
        ...process.env,
        IMAGE_STUDIO_DB_PATH: databasePath,
        IMAGE_STUDIO_UPLOADS_ROOT: uploadsRoot,
        TEST_RESULT_PATH: resultPath
      },
      encoding: 'utf8'
    })
    const result = JSON.parse(await readFile(resultPath, 'utf8')) as Record<string, unknown>

    expect(result).toEqual({
      dotState: version === 'current' ? 'partial' : null,
      dotReceiptCount: version === 'current' ? 1 : 0,
      dotBudgetDay: version === 'current' ? '2026-12-16' : null,
      missingFileRejected: true,
      corruptImportRejected: true,
      projectName: 'Original',
      rootMountPointPreserved: true,
      originalRestored: true,
      maintenanceReleased: true,
      reviewRating: version === 'before-review' ? null : 'good',
      reviewExcluded: ['current', 'before-dot', 'before-pauses'].includes(version) ? 1 : 0,
      pausedStyleCount: version === 'current' ? 1 : 0
    })
  })
})

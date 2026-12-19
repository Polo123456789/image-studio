import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import ts from 'typescript'
import type { StudioVariant } from '../../../shared/types/studio'

// Compile only the private mapper, avoiding the production DB module entirely.
const filename = 'tests/fixtures/normalized/server/utils/studio/persistence.ts'
const source = ts.createSourceFile(filename, readFileSync(filename, 'utf8'), ts.ScriptTarget.Latest, true)
const declaration = source.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === 'toVariantInsert')!
const code = ts.transpileModule(declaration.getText(source), { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText
const map = new Function(code + '\nreturn toVariantInsert')() as (id: number, variant: StudioVariant) => Record<string, unknown>
const originals: string[] = JSON.parse(readFileSync('tests/fixtures/variant-insert-before.json', 'utf8'))
const before = originals.map(expression => new Function('variant', 'formatRow', 'formatRowId', `return (${expression})`))
const variant: StudioVariant = {
  id: 'version', label: 'Etiqueta', mode: 'preview', prompt: '', imageUrl: '', thumbnailUrl: null,
  createdAt: '2026-01-02T03:04:05.000Z', reviewRating: 'bad', reviewExcluded: true
}

test.each([
  {},
  { thumbnailUrl: undefined, imageMimeType: undefined, imageFileSize: undefined, imageWidth: undefined, imageHeight: undefined, imageHash: undefined },
  { imageMimeType: null, imageFileSize: null, imageWidth: null, imageHeight: null, imageHash: null },
  { imageMimeType: 'image/png', imageFileSize: 0, imageWidth: 0, imageHeight: 0, imageHash: '', thumbnailUrl: '' },
  { imageMimeType: 'image/jpeg', imageFileSize: 100, imageWidth: 40, imageHeight: 30, imageHash: 'hash', imageUrl: '/fixture.jpg', thumbnailUrl: '/thumb.webp', mode: 'final' }
] as Partial<StudioVariant>[])('matches every original insertion object for %j', fields => {
  const input = { ...variant, ...fields }
  const mapped = map(7, input)
  for (const original of before) expect(mapped).toStrictEqual(original(input, { id: 7 }, 7))
  expect(Object.keys(mapped)).toHaveLength(13)
  expect(Object.hasOwn(mapped, 'id')).toBe(false)
  expect(Object.hasOwn(mapped, 'reviewRating')).toBe(false)
  expect(Object.hasOwn(mapped, 'reviewExcluded')).toBe(false)
  expect(mapped.createdAt).toEqual(new Date(variant.createdAt))
})

test('actual SQLite flows preserve defaults, conflict fields, generation and rollback', async () => {
  const { execFileSync } = await import('node:child_process')
  const { mkdtemp, rm } = await import('node:fs/promises')
  const { tmpdir } = await import('node:os')
  const { join, resolve } = await import('node:path')
  const directory = await mkdtemp(join(tmpdir(), 'variant-insert-'))
  try {
    const result = execFileSync('node', [resolve('scripts/variant-insertion-harness.mjs')], {
      env: { ...process.env, IMAGE_STUDIO_DB_PATH: join(directory, 'fixture.db') }, encoding: 'utf8'
    })
    expect(result).toContain('Variant insertion, omitted defaults, nulls/zeros, conflict retention, single/bulk generation and rollback: OK')
  } finally { await rm(directory, { recursive: true, force: true }) }
})

import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import ts from 'typescript'

const before = readFileSync('tests/fixtures/style-guide-existence-before.ts.txt', 'utf8')
const after = readFileSync('server/utils/style-guides.ts', 'utf8')
const compile = (source: string) => ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
const versions = [compile(before), compile(after)]
type Condition = { kind: string, values: unknown[] }
const condition = (kind: string) => (...values: unknown[]): Condition => ({ kind, values })
function matches(row: Record<string, unknown>, query: Condition): boolean {
  const [column, value] = query.values
  if (query.kind === 'and') return query.values.every(q => matches(row, q as Condition))
  const current = row[String(column).split('.').at(-1)!]
  return query.kind === 'eq' ? current === value : query.kind === 'ne' ? current !== value : query.kind === 'isNull' ? current === null : false
}
function run(code: string, operation: 'updateStyleGuide' | 'deleteStyleGuide', config: { missing?: boolean, duplicate?: boolean, brandId?: number | null, name?: string, content?: string, readFailure?: boolean, writeFailure?: boolean } = {}) {
  const events: unknown[] = []
  const stamp = new Date('2026-01-01T00:00:00Z')
  let rows = [1, 2, 3].map(id => ({ id, name: id === 2 && config.duplicate ? 'Nuevo' : `Guia ${id}`, content: `Contenido ${id}`, brandId: null as number | null, createdAt: stamp, updatedAt: stamp }))
  if (config.missing) rows = rows.filter(row => row.id !== 1)
  const brandRows = [{ id: 7, name: 'Marca' }]
  const db = {
    query: {
      styleGuides: { findFirst: ({ where }: { where: Condition }) => ({ sync: () => { events.push(['read-guide', where]); if (config.readFailure) throw new Error('Read failed'); return rows.find(row => matches(row, where)) } }) },
      brands: { findFirst: ({ where }: { where: Condition }) => ({ sync: () => { events.push(['read-brand', where]); return brandRows.find(row => matches(row, where)) } }) }
    },
    update: () => ({ set: (values: object) => ({ where: (where: Condition) => ({ run: () => {
      events.push(['update', where, values]); if (config.writeFailure) throw new Error('Write failed')
      rows.filter(row => matches(row, where)).forEach(row => Object.assign(row, values))
    } }) }) }),
    delete: () => ({ where: (where: Condition) => ({ run: () => {
      events.push(['delete', where]); if (config.writeFailure) throw new Error('Write failed')
      rows = rows.filter(row => !matches(row, where))
    } }) }),
    select: () => ({ from: () => ({ leftJoin: () => ({ where: (where: Condition) => ({ get: () => {
      events.push(['read-output', where]); const guide = rows.find(row => matches(row, where))
      return guide ? { guide, brand: brandRows.find(row => row.id === guide.brandId) || null } : undefined
    } }) }) }) })
  }
  const module = { exports: {} as Record<string, (...args: unknown[]) => unknown> }
  const require = (name: string) => {
    if (name === 'drizzle-orm') return Object.fromEntries(['and', 'asc', 'eq', 'inArray', 'isNull', 'ne'].map(name => [name, condition(name)]))
    if (name === '../db/client') return { db }
    if (name === '../db/schema') return { styleGuides: { id: 'guide.id', name: 'guide.name', brandId: 'guide.brandId' }, brands: { id: 'brand.id' } }
    if (name === './brands') return { getBrandOptions: () => brandRows }
    throw new Error(`Unexpected import: ${name}`)
  }
  const createError = (data: { statusCode: number, statusMessage: string }) => Object.assign(new Error(data.statusMessage), data)
  new Function('require', 'module', 'exports', 'createError', 'Date', code)(require, module, module.exports, createError, function () { return new Date('2026-02-01T00:00:00Z') })
  let result: unknown, failure: unknown
  try { result = module.exports[operation]!(1, { name: config.name ?? ' Nuevo ', content: config.content ?? ' Texto ', brandId: config.brandId ?? null }) }
  catch (error) { failure = { message: (error as Error).message, statusCode: (error as { statusCode?: number }).statusCode } }
  return { events, rows, result, failure }
}
for (const operation of ['updateStyleGuide', 'deleteStyleGuide'] as const) {
  for (const [name, config] of Object.entries({ success: {}, missing: { missing: true }, missingInvalid: { missing: true, name: '', content: '' }, duplicate: { duplicate: true }, validBrand: { brandId: 7 }, invalidBrand: { brandId: 99 }, emptyName: { name: '' }, emptyContent: { content: '' }, readFailure: { readFailure: true }, writeFailure: { writeFailure: true } })) {
    test(`${operation}: preserves query order, lists, fields and errors for ${name}`, () => {
      const original = run(versions[0]!, operation, config)
      const current = run(versions[1]!, operation, config)
      expect(current).toStrictEqual(original)
      if (name.startsWith('missing')) {
        expect(current.failure).toEqual({ message: 'Style guide not found', statusCode: 404 })
        expect(current.events).toHaveLength(1)
      }
      if (name === 'success') {
        expect(current.rows.map(row => row.id)).toEqual(operation === 'deleteStyleGuide' ? [2, 3] : [1, 2, 3])
        if (operation === 'updateStyleGuide') {
          expect(current.result).toEqual({ id: 1, name: 'Nuevo', content: 'Texto', brandId: null, brandName: null, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-02-01T00:00:00.000Z' })
        }
      }
    })
  }
}

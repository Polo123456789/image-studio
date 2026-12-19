import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import * as path from 'node:path'
import ts from 'typescript'
import { resolvePathInsideDirectory } from './storage-paths'

const before = readFileSync('tests/fixtures/creative-styles-before.ts.txt', 'utf8')
const after = readFileSync('server/utils/creative-styles.ts', 'utf8')
const compile = (source: string) => ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
const uploadFiles = compile(readFileSync('server/utils/upload-files.ts', 'utf8'))
const versions = [compile(before), compile(after)]
type Operation = 'deleteCreativeStyle' | 'uploadCreativeStyleReference' | 'deleteCreativeStyleReference'
type Scenario = { shared?: boolean, reference?: string | null, absent?: boolean, unlinkError?: unknown, dbError?: Error, writeError?: Error, file?: File }
async function run(code: string, operation: Operation, scenario: Scenario = {}) {
  const events: string[] = []
  const row = { id: 1, name: 'Fixture', description: '', position: 0, isActive: true,
    referenceImagePath: scenario.reference === undefined ? '/uploads/creative-styles/old.png' : scenario.reference,
    createdAt: new Date('2026-01-01T00:00:00Z'), updatedAt: new Date('2026-01-01T00:00:00Z') }
  let exists = !scenario.absent
  const db = {
    transaction: (work: () => unknown) => work(),
    query: { creativeStyles: { findFirst: ({ where }: { where: unknown[] }) => ({ sync: () => {
      if (where[0] === 'referenceImagePath') return scenario.shared || row.referenceImagePath === where[1] ? { id: 2 } : undefined
      events.push('read')
      return exists ? { ...row } : undefined
    } }) } },
    update: () => ({ set: (values: Partial<typeof row>) => ({ where: () => ({ run: () => {
      events.push('db:update')
      if (scenario.dbError) throw scenario.dbError
      Object.assign(row, values)
    } }) }) }),
    delete: () => ({ where: () => ({ run: () => {
      events.push('db:delete')
      if (scenario.dbError) throw scenario.dbError
      exists = false
    } }) })
  }
  const filesystem = {
    open: async () => ({ writeFile: filesystem.writeFile, close: async () => {} }),
    mkdir: async () => { events.push('mkdir') },
    writeFile: async () => { events.push('write'); if (scenario.writeError) throw scenario.writeError },
    unlink: async (file: string) => { events.push(`unlink:${file}`); if ('unlinkError' in scenario) throw scenario.unlinkError }
  }
  const module = { exports: {} as Record<Operation, (...args: unknown[]) => Promise<unknown>> }
  const require = (name: string) => {
    if (name === './upload-files') {
      const exports = {}
      new Function('require', 'exports', uploadFiles)(require, exports)
      return exports
    }
    if (name === 'node:fs/promises') return filesystem
    if (name === 'node:path') return path
    if (name === 'node:crypto') return { randomUUID: () => 'fixture-id' }
    if (name === 'drizzle-orm') return { asc: (x: unknown) => x, eq: (...args: unknown[]) => args }
    if (name === '../db/client') return { db }
    if (name === '../db/schema') return { creativeStyles: { id: 'id', name: 'name', position: 'position', referenceImagePath: 'referenceImagePath' } }
    if (name === './storage-paths') return { resolvePathInsideDirectory, uploadsRootDirectory: '/fixture/uploads' }
    throw new Error(`Unexpected import: ${name}`)
  }
  const createError = (value: { statusCode: number, statusMessage: string }) => Object.assign(new Error(value.statusMessage), value)
  const FixedDate = function () { return new Date('2026-02-01T00:00:00Z') }
  new Function('require', 'module', 'exports', 'createError', 'Date', code)(require, module, module.exports, createError, FixedDate)
  let result: unknown
  let failure: unknown
  try {
    result = await module.exports[operation](1, scenario.file ?? new File(['png'], 'upload.png', { type: 'image/png' }))
  } catch (error) {
    failure = error instanceof Error ? { message: error.message, code: (error as NodeJS.ErrnoException).code, statusCode: (error as { statusCode?: number }).statusCode } : error
  }
  return { events, row, exists, result, failure }
}

for (const operation of ['deleteCreativeStyle', 'uploadCreativeStyleReference', 'deleteCreativeStyleReference'] as const) {
  for (const [name, scenario] of Object.entries({
    success: {}, missingReference: { reference: null }, missingStyle: { absent: true },
    missingFile: { unlinkError: Object.assign(new Error('Missing'), { code: 'ENOENT' }) },
    denied: { unlinkError: Object.assign(new Error('Denied'), { code: 'EACCES' }) },
    codeWithoutError: { unlinkError: { code: 'ENOENT' } }, nonError: { unlinkError: 'fixture rejection' },
    errorWithoutCode: { unlinkError: new Error('Unknown') },
    traversal: { reference: '/uploads/creative-styles/../../secret' },
    wrongPrefix: { reference: '/other/old.png' }, databaseFailure: { dbError: new Error('DB failed') },
    writeFailure: { writeError: new Error('Write failed') }
  } satisfies Record<string, Scenario>)) {
    test(`${operation}: expected order, effects and errors for ${name}`, async () => {
      const old = await run(versions[0]!, operation, scenario)
      const current = await run(versions[1]!, operation, scenario)
      if (operation === 'uploadCreativeStyleReference' && name !== 'missingStyle') {
        if (name !== 'writeFailure') old.events.splice(3, 0, 'read')
        if (name === 'databaseFailure' || name === 'writeFailure') old.events.push('unlink:/fixture/uploads/creative-styles/fixture-fixture-id.png')
      }
      if (operation === 'deleteCreativeStyleReference' && name === 'missingReference') old.events.push('read')
      expect(current).toStrictEqual(old)
      if (name === 'missingFile') expect(current.failure).toBeUndefined()
      if (['denied', 'codeWithoutError', 'nonError', 'errorWithoutCode', 'traversal', 'wrongPrefix', 'missingStyle', 'databaseFailure'].includes(name)) expect(current.failure).toBeDefined()
      if (name === 'success') {
        const unlink = 'unlink:/fixture/uploads/creative-styles/old.png'
        expect(current.events).toEqual(operation === 'deleteCreativeStyle' ? ['read', unlink, 'db:delete']
          : operation === 'uploadCreativeStyleReference' ? ['read', 'mkdir', 'write', 'read', 'db:update', unlink, 'read']
            : ['read', 'db:update', unlink, 'read'])
      }
    })
  }
}

test.each([new File([], 'empty.png', { type: 'image/png' }), new File(['x'], 'bad.svg', { type: 'image/svg+xml' })])(
  'retains upload validation before any writes', async file => {
    const old = await run(versions[0]!, 'uploadCreativeStyleReference', { file })
    const current = await run(versions[1]!, 'uploadCreativeStyleReference', { file })
    expect(current).toStrictEqual(old)
    expect(current.events).toEqual(['read'])
    expect(current.failure).toMatchObject({ statusCode: 400 })
  }
)

test.each(['uploadCreativeStyleReference', 'deleteCreativeStyleReference'] as const)('%s preserves files still in use', async operation => {
  const result = await run(versions[1]!, operation, { shared: true })
  expect(result.failure).toBeUndefined()
  expect(result.events).toContain('db:update')
  expect(result.events.some(event => event.startsWith('unlink:'))).toBe(false)
})

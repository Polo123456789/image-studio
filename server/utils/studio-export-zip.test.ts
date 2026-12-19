import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { deflateRawSync } from 'node:zlib'
import { EventEmitter } from 'node:events'
import { execFileSync } from 'node:child_process'
import ts from 'typescript'
import archiver from 'archiver'
import AdmZip from 'adm-zip'
import sharp from 'sharp'
import { selectStudioExportImages } from '../../shared/studio-export'
import type { StudioConcept } from '../../shared/types/studio'

const file = 'server/api/studio/projects/[slug]/export.get.ts'
const sources = [readFileSync('tests/fixtures/export-route-before.ts.txt', 'utf8'), readFileSync(file, 'utf8')]
const compile = (source: string) => {
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true)
  const functions = tree.statements.filter(ts.isFunctionDeclaration).map(n => n.getText(tree)).join('\n')
  const handler = tree.statements.find(ts.isExportAssignment)!.expression.getText(tree)
  return ts.transpileModule(functions + '\nreturn ' + handler, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText
}
const code = sources.map(compile)
const png = await sharp({ create: { width: 3, height: 2, channels: 3, background: '#347892' } }).png().toBuffer()
const jpg = await sharp(png).jpeg().toBuffer()
type Config = { scope?: unknown, empty?: boolean, slug?: string, failure?: string, unreviewed?: boolean, duplicate?: boolean }
async function run(after: boolean, config: Config) {
  const events: unknown[] = [], headers: Record<string, unknown> = {}
  const images = [png, config.duplicate ? png : jpg, png]
  const urls = ['/uploads/generated/one.png', '/uploads/assets/two.jpg', 'data:image/png;base64,' + png.toString('base64')]
  const formats = ['16:9', '16:9', '???'].map((ratio, i) => ({ ratio, activeVariantId: `v${i}`, variants: [{ id: `v${i}`, mode: 'final', imageUrl: urls[i], reviewRating: config.unreviewed ? null : ['good', 'bad', null][i] }] }))
  const concepts = config.empty ? [] : [{ id: 'concept', title: 'Café diseño', formats }] as unknown as StudioConcept[]
  const context = {
    Buffer, Date, deflateRawSync, archiver, selectStudioExportImages,
    defineEventHandler: (fn: Function) => fn,
    getRouterParam: () => config.slug ?? ' fixture ',
    getQuery: () => config.scope === undefined ? {} : { scope: config.scope },
    getStudioProjectBySlug: (slug: string) => { events.push(['project', slug]); if (config.failure === 'project') throw new Error('project fixture'); return { slug, brief: { projectName: 'Mi campaña' }, concepts } },
    readStoredStudioImage: async (url: string) => { events.push(['stored', url]); if (config.failure === 'read') throw new Error('read fixture'); return images[urls.indexOf(url)]! },
    resolveAssetFilePath: (url: string) => { events.push(['resolveAsset', url]); return '/fixture/path' },
    readFile: async (path: string) => { events.push(['asset', path]); if (config.failure === 'read') throw new Error('read fixture'); return images[1]! },
    inspectStudioImage: async (data: Buffer) => { events.push(['inspect', data.length]); if (config.failure === 'inspect') throw new Error('inspect fixture'); const m = await sharp(data).metadata(); return { extension: m.format === 'jpeg' ? '.jpg' : '.png' } },
    getStoredImageExtension: () => '.png',
    createError: (details: { statusMessage: string }) => Object.assign(new Error(details.statusMessage), details),
    setHeader: (_: unknown, name: string, value: unknown) => { headers[name] = value }
  }
  const execute = new Function(...Object.keys(context), code[after ? 1 : 0]!)(...Object.values(context))
  try {
    const buffer: Buffer = await execute({})
    expect(headers['Content-Length']).toBe(buffer.length)
    const zip = new AdmZip(buffer)
    expect(zip.test()).toBe(true)
    const entries = zip.getEntries().map(e => ({ name: e.entryName, data: e.getData().toString('base64') }))
    const { 'Content-Length': ignored, ...stableHeaders } = headers
    return { events, headers: stableHeaders, entries }
  } catch (error) {
    const e = error as Error & { statusCode?: number }
    return { events, headers, error: { name: e.name, message: e.message, statusCode: e.statusCode } }
  }
}
for (const [name, config] of Object.entries({
  default: {}, good: { scope: 'good' }, mixed: { scope: 'mixed' }, all: { scope: 'all' },
  unreviewed: { unreviewed: true }, invalidScope: { scope: 'unknown' }, arrayScope: { scope: ['all'] },
  missingSlug: { slug: '' }, emptySlug: { slug: ' ' }, noImages: { empty: true },
  projectError: { failure: 'project' }, readError: { failure: 'read' }, inspectError: { failure: 'inspect' },
  duplicates: { scope: 'all', duplicate: true }
} satisfies Record<string, Config>)) {
  test(`current ZIP export preserves exported result, selection, headers and errors: ${name}`, async () => {
    expect(await run(true, config)).toEqual(await run(false, config))
  })
}
test('names remain safe, duplicate suffixes and entry order are retained', async () => {
  const result = await run(true, { scope: 'all', duplicate: true })
  expect(result.entries?.map(e => e.name)).toEqual(['cafe-diseno-16x9.png', 'cafe-diseno-16x9-2.png', 'cafe-diseno-sin-ratio.png'])
})
const tree = ts.createSourceFile(file, sources[1]!, ts.ScriptTarget.Latest, true)
const zipFunction = tree.statements.find(n => ts.isFunctionDeclaration(n) && n.name?.text === 'createZip')!.getText(tree)
const zipCode = ts.transpileModule(zipFunction, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText
test('the standard Python ZIP reader validates CRC, order and real image bytes', async () => {
  const createZip = new Function('archiver', 'Buffer', zipCode + '\nreturn createZip')(archiver, Buffer)
  const buffer = await createZip([{ fileName: 'one.png', data: png }, { fileName: 'two.jpg', data: jpg }])
  const output = execFileSync('python3', ['-c', 'import sys,io,zipfile,json,base64; z=zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read())); assert z.testzip() is None; print(json.dumps([(n,base64.b64encode(z.read(n)).decode()) for n in z.namelist()]))'], { input: buffer, encoding: 'utf8' })
  expect(JSON.parse(output)).toEqual([['one.png', png.toString('base64')], ['two.jpg', jpg.toString('base64')]])
})
for (const failure of ['error', 'warning', 'finalize']) {
  test(`archive ${failure} rejects with the original error and aborts`, async () => {
    const error = new Error(`fixture ${failure}`)
    const archive = new EventEmitter() as EventEmitter & { append: () => void, finalize: () => Promise<void>, abort: () => void }
    let aborted = 0
    archive.append = () => {}
    archive.abort = () => { aborted++ }
    archive.finalize = () => { if (failure === 'finalize') return Promise.reject(error); queueMicrotask(() => archive.emit(failure, error)); return Promise.resolve() }
    const createZip = new Function('archiver', 'Buffer', zipCode + '\nreturn createZip')(() => archive, Buffer)
    await expect(createZip([{ fileName: 'fixture.png', data: png }])).rejects.toBe(error)
    expect(aborted).toBe(1)
  })
}

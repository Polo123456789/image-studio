import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import ts from 'typescript'
import { parse } from '@vue/compiler-sfc'
import { getDownloadErrorMessage } from './http-errors'

const originals = JSON.parse(readFileSync('tests/fixtures/download-before.json', 'utf8'))
function declaration(file: string, name: string) {
  const text = readFileSync(file, 'utf8')
  const script = file.endsWith('.vue') ? parse(text).descriptor.scriptSetup!.content : text
  const ast = ts.createSourceFile(file, script, ts.ScriptTarget.Latest, true)
  let found: ts.FunctionDeclaration | undefined
  const visit = (node: ts.Node) => { if (ts.isFunctionDeclaration(node) && node.name?.text === name) found = node; ts.forEachChild(node, visit) }
  visit(ast)
  return found!.getText(ast).replace(/^export /, '')
}
const transpile = (text: string) => ts.transpileModule(text, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText
const helper = transpile(declaration('app/utils/download.ts', 'downloadBlob'))
const current = { studio: declaration('app/composables/useStudioConceptEditor.ts', 'exportConcepts'), backup: declaration('app/pages/settings.vue', 'exportBackup') }
type Config = { disposition?: string | null, mime?: string, invalidBlob?: boolean, failAt?: string, reject?: boolean, busy?: boolean, unavailable?: boolean, missingSlug?: boolean }
async function run(kind: 'studio' | 'backup', original: boolean, config: Config = {}) {
  const events: unknown[] = []
  const blob = new Blob([new Uint8Array([0, 255, 42, 10])], { type: config.mime ?? 'application/zip' })
  const state = (key: string, initial: unknown) => {
    let value = initial
    return { get value() { return value }, set value(next: unknown) { value = next; events.push(['state', key, next]) } }
  }
  const loading = state('loading', Boolean(config.busy)), feedback = state('feedback', 'prior'), tone = state('tone', 'error')
  const step = (name: string, ...values: unknown[]) => { events.push([name, ...values]); if (config.failAt === name) throw new Error(`Fixture failure: ${name}`) }
  const URL = { createObjectURL: (value: Blob) => { step('createURL', value === blob, value.type, value.size); return 'blob:fixture' }, revokeObjectURL: (value: string) => step('revokeURL', value) }
  const document = { createElement: (tag: string) => {
    step('createElement', tag)
    return { set href(value: string) { step('href', value) }, set download(value: string) { step('filename', value) }, click() { step('click', loading.value) }, remove() { step('remove') } }
  }, body: { appendChild: () => step('append') } }
  const headers = { get: (key: string) => { step('header', key); return config.disposition ?? null } }
  const $fetch = { raw: async (url: string, options: unknown) => {
    step('fetch', url, options)
    if (config.reject) throw { data: new Blob([JSON.stringify({ statusMessage: 'Fixture backend error' })], { type: 'application/json' }) }
    return { _data: config.invalidBlob ? new Uint8Array([1, 2]) : blob, headers }
  } }
  const formatter = async (error: unknown, fallback: string) => { step('formatError', fallback); return getDownloadErrorMessage(error, fallback) }
  const context = {
    URL, document, Blob, $fetch, getDownloadErrorMessage: formatter,
    routeProjectSlug: { value: config.missingSlug ? '' : 'fixture-project' }, loadingExport: loading,
    exportCounts: { value: { good: config.unavailable ? 0 : 2, mixed: 2, all: 2 } }, sessionError: feedback,
    exportingBackup: loading, restoreStatus: { value: { restoreInProgress: Boolean(config.unavailable) } }, backupFeedback: feedback, backupFeedbackTone: tone
  }
  const code = transpile(original ? originals[kind] : current[kind])
  const callable = new Function(...Object.keys(context), helper + code + `\nreturn ${kind === 'studio' ? 'exportConcepts' : 'exportBackup'}`)(...Object.values(context))
  await callable()
  return { events, loading: loading.value, feedback: feedback.value, tone: tone.value, bytes: new Uint8Array(await blob.arrayBuffer()) }
}
for (const kind of ['studio', 'backup'] as const) {
  const scenarios: Record<string, Config> = {
    quoted: { disposition: 'attachment; filename="Mi Archivo.zip"' }, uppercase: { disposition: 'attachment; FILENAME="Nombre.zip"' },
    absent: {}, empty: { disposition: '' }, emptyQuoted: { disposition: 'filename=""' }, unquoted: { disposition: 'filename=plain.zip' },
    starredOnly: { disposition: "filename*=UTF-8''archivo.zip" }, textMime: { mime: 'text/plain' }, emptyMime: { mime: '' },
    invalidBlob: { invalidBlob: true }, backendError: { reject: true }, busy: { busy: true }, unavailable: { unavailable: true },
    ...(kind === 'studio' ? { missingSlug: { missingSlug: true } } : {}),
    ...Object.fromEntries(['createURL', 'header', 'createElement', 'href', 'filename', 'append', 'click', 'remove', 'revokeURL'].map(failAt => [failAt, { failAt }]))
  }
  for (const [name, config] of Object.entries(scenarios)) test(`${kind}: names, bytes, MIME, state/error and revoke timing for ${name}`, async () => {
    const before = await run(kind, true, config)
    const after = await run(kind, false, config)
    expect(after).toStrictEqual(before)
    if (name === 'quoted') {
      const names = after.events.map(item => (item as unknown[])[0])
      expect(names.slice(names.indexOf('createURL'), names.indexOf('revokeURL') + 1)).toEqual(['createURL', 'header', 'createElement', 'href', 'filename', 'append', 'click', 'remove', 'revokeURL'])
      expect(after.events).toContainEqual(['filename', 'Mi Archivo.zip'])
      expect(after.events).toContainEqual(['click', true])
    }
    if (['absent', 'empty', 'emptyQuoted', 'unquoted', 'starredOnly'].includes(name)) expect(after.events).toContainEqual(['filename', kind === 'studio' ? 'conceptos.zip' : 'image-studio-backup.zip'])
    if (name === 'backendError') expect(after.feedback).toBe('Fixture backend error')
    if (['invalidBlob', 'busy', 'unavailable', 'missingSlug'].includes(name)) expect(after.events.some(item => (item as unknown[])[0] === 'createURL')).toBe(false)
    if (name === 'click') expect(after.events.some(item => (item as unknown[])[0] === 'revokeURL')).toBe(false)
  })
}

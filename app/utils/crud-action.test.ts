import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { parse } from '@vue/compiler-sfc'
import ts from 'typescript'
import { computed, effectScope, nextTick, ref, watch } from 'vue'
import { createCrudActionRunner } from './crud-action'
import { createCatalogEditorActions } from './catalog-editor-actions'
import { getRequestErrorMessage } from './http-errors'
const before = JSON.parse(readFileSync('tests/fixtures/crud-actions-before.json', 'utf8'))
const current: Record<string, string> = {}
for (const file of ['app/pages/brands.vue', 'app/pages/styles/index.vue', 'app/components/settings/CreativeStylesManager.vue']) {
  const source = parse(readFileSync(file, 'utf8')).descriptor.scriptSetup!.content
  const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true)
  const actions = ast.statements.find(node => ts.isVariableStatement(node) && node.getText(ast).includes('= createCatalogEditorActions('))
  if (actions) for (const name of Object.keys(before)) if (actions.getText(ast).includes(`: ${name}`)) current[name] = actions.getText(ast)
  for (const node of ast.statements) if (ts.isFunctionDeclaration(node) && node.name && node.name.text in before) current[node.name.text] = node.getText(ast)
}
const compile = (text: string) => ts.transpileModule(text, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText
const compiled = Object.fromEntries(Object.keys(before).map(name => [name, [compile(before[name]), compile(current[name]!)]]))
type Case = { create?: boolean, empty?: boolean, invalid?: boolean, cancel?: boolean, reject?: boolean, syncThrow?: boolean, payloadThrow?: boolean, hydrateThrow?: boolean, formatterThrow?: boolean, switchPending?: boolean }
async function run(name: string, after: boolean, config: Case) {
  const scope = effectScope(), events: unknown[] = []
  const selected = ref<number | null>(config.create ? null : 2), creating = ref(Boolean(config.create))
  const saving = ref(false), feedback = ref('prior'), tone = ref<'success' | 'error'>('error')
  const items = config.empty ? [{ id: 2, name: 'Second' }] : [{ id: 1, name: 'First' }, { id: 2, name: 'Second' }, { id: 3, name: 'Third' }]
  const data = ref({ brands: items, guides: items })
  const brands = computed(() => data.value.brands), guides = computed(() => data.value.guides), styles = ref(items)
  scope.run(() => {
    watch([saving, feedback, tone, selected], () => events.push(['sync', saving.value, feedback.value, tone.value, selected.value]), { flush: 'sync' })
    watch([saving, feedback, tone, selected], () => events.push(['pre', saving.value, feedback.value, tone.value, selected.value]))
  })
  let resolve!: (value: unknown) => void, reject!: (value: unknown) => void
  const pending = new Promise((yes, no) => { resolve = yes; reject = no })
  const failure = new Error('Fixture failure')
  const $fetch = (url: string, options: unknown) => { events.push(['request', url, options]); if (config.syncThrow) throw failure; return pending }
  const hydrateForm = (id: number) => { events.push(['hydrate', id]); if (config.hydrateThrow) throw failure; selected.value = id; feedback.value = '' }
  const startCreate = () => { events.push(['startCreate']); creating.value = true; selected.value = null; feedback.value = '' }
  const getErrorMessage = (error: unknown) => { events.push(['format']); if (config.formatterThrow) throw failure; return getRequestErrorMessage(error, name.includes('Brand') ? 'No se pudo guardar la marca.' : 'No se pudo guardar la guia.') }
  const context = {
    createCatalogEditorActions, saving, feedback, feedbackTone: tone, runCrudAction: createCrudActionRunner(saving, feedback, tone),
    selectedBrandId: selected, selectedGuideId: selected, selectedStyleId: selected, creatingBrand: creating, creatingGuide: creating,
    data, brands, guides, styles, brandOptions: { value: [{ id: 7, name: 'Brand' }] }, canSave: { value: !config.invalid },
    $fetch, hydrateForm, startCreate, getErrorMessage,
    getRequestErrorMessage: (error: unknown, fallback: string) => { if (config.formatterThrow) throw failure; return getRequestErrorMessage(error, fallback) },
    getPayload: () => { events.push(['payload']); if (config.payloadThrow) throw failure; return { name: 'Fixture', content: 'Body', description: '', brandId: null } },
    updateStyles: (value: typeof items) => { events.push(['updateStyles', value]); styles.value = value },
    window: { confirm: (message: string) => { events.push(['confirm', message]); return !config.cancel } }
  }
  const callable = new Function(...Object.keys(context), compiled[name]![after ? 1 : 0] + `\nreturn ${name}`)(...Object.values(context))
  let error: string | undefined
  try {
    const task = callable()
    await nextTick()
    events.push(['pending', saving.value, feedback.value])
    if (config.switchPending) selected.value = 3
    const record = { id: config.create ? 4 : 2, name: 'Returned', content: 'Returned content' }
    if (config.reject || config.formatterThrow) reject(failure)
    else resolve(name.includes('Style') ? { style: record } : record)
    // If a synchronous guard returned early, the unused deferred promise still settles.
    await task
    await nextTick()
  } catch (caught) { error = (caught as Error).message; await nextTick() }
  finally { scope.stop() }
  return { events, data: data.value, styles: styles.value, selected: selected.value, creating: creating.value, saving: saving.value, feedback: feedback.value, tone: tone.value, error }
}
for (const name of Object.keys(before)) {
  const cases: Record<string, Case> = name.startsWith('save')
    ? { create: { create: true }, update: {}, invalid: { invalid: true }, rejection: { reject: true }, syncThrow: { syncThrow: true }, payloadThrow: { payloadThrow: true }, hydrateThrow: { hydrateThrow: true }, switchPending: { switchPending: true }, switchCreate: { create: true, switchPending: true }, formatterThrow: { formatterThrow: true } }
    : { remove: {}, last: { empty: true }, noSelection: { create: true }, cancel: { cancel: true }, rejection: { reject: true }, syncThrow: { syncThrow: true }, hydrateThrow: { hydrateThrow: true }, switchPending: { switchPending: true }, formatterThrow: { formatterThrow: true } }
  for (const [label, config] of Object.entries(cases)) test(`${name}: state, sync/pre watchers, requests, list order and errors for ${label}`, async () => {
    const original = await run(name, false, config)
    const actual = await run(name, true, config)
    expect(actual).toStrictEqual(original)
    expect(actual.saving).toBe(false)
  })
}

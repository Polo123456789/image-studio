import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { parse } from '@vue/compiler-sfc'
import ts from 'typescript'
import { computed, reactive, ref, watch, watchEffect, effectScope, nextTick } from 'vue'
import { createCrudActionRunner } from '../app/utils/crud-action.ts'
import { createCatalogEditorActions, createCatalogSelection } from '../app/utils/catalog-editor-actions.ts'
import { getRequestErrorMessage } from '../app/utils/http-errors.ts'

const clone = value => JSON.parse(JSON.stringify(value))
const row = id => ({ id, name: `Row ${id}`, description: `Description ${id}`, content: `Content ${id}`, defaultStyleGuideId: null, defaultStyleGuideName: null, brandId: null, brandName: null, assetCount: 0, styleGuideCount: 0, createdAt: 'fixture', updatedAt: 'fixture' })
async function code(file, kind) {
  const source = parse(await readFile(file, 'utf8')).descriptor.scriptSetup.content
  const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true)
  const body = ast.statements.filter(n => !ts.isImportDeclaration(n)).map(n => n.getText(ast)).join('\n')
  const entity = kind === 'brand' ? 'Brand' : 'Guide'
  return ts.transpileModule(body + `\nreturn { form, data, mobileEditor, selected: selected${entity}Id, creating: creating${entity}, selection: ${kind === 'brand' ? 'defaultStyleGuideSelection' : 'brandSelection'}, saving, feedback, feedbackTone, isEditing, canSave, select: select${entity}, startCreate, resetForm, hydrateForm, save: save${entity}, remove: remove${entity} }`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText
}
async function run(source, kind, scenario) {
  const scope = effectScope(), events = [], requests = [], traces = [], stops = []
  const data = ref(kind === 'brand' ? { brands: [row(1), row(2)] } : { guides: [row(1), row(2)], brands: [row(7)] })
  const other = ref({ guides: [row(7)], assets: [] })
  const context = { computed, reactive, ref,
    watch: (...args) => { const stop = watch(...args); stops.push(stop); return stop },
    watchEffect: (...args) => { const stop = watchEffect(...args); stops.push(stop); return stop },
    createCrudActionRunner, createCatalogEditorActions, createCatalogSelection, getRequestErrorMessage,
    useFetch: async path => ({ data: path === (kind === 'brand' ? '/api/brands' : '/api/style-guides') ? data : other, pending: ref(false) }),
    $fetch: (path, options) => { events.push(['request', path, clone(options)]); return new Promise((resolve, reject) => requests.push({ resolve, reject })) },
    window: { confirm: text => { events.push(['confirm', text]); return scenario !== 'cancel' } }
  }
  const AsyncFunction = Object.getPrototypeOf(async function(){}).constructor
  let setup
  scope.run(() => { setup = new AsyncFunction(...Object.keys(context), source)(...Object.values(context)) })
  const api = await setup
  await nextTick()
  scope.run(() => stops.push(watch([api.selected, api.creating, api.saving, api.feedback, api.feedbackTone], () => traces.push([api.selected.value, api.creating.value, api.saving.value, api.feedback.value, api.feedbackTone.value]), { flush: 'sync' })))
  const states = []
  const capture = async () => { await nextTick(); states.push(clone({ form: api.form, data: data.value, selected: api.selected.value, creating: api.creating.value, mobile: api.mobileEditor.value, relation: api.selection.value, saving: api.saving.value, feedback: api.feedback.value, tone: api.feedbackTone.value, isEditing: api.isEditing.value, canSave: api.canSave.value })) }
  const edit = name => { api.form.name = name; api.form[kind === 'brand' ? 'description' : 'content'] = 'Edited body'; api.selection.value = '7' }
  const settle = (index, id) => requests[index].resolve({ ...row(id), name: `Saved ${id}` })
  try {
    await capture()
    if (scenario === 'draft-reset') {
      edit('Dirty'); await capture(); api.resetForm(); await capture(); api.startCreate(); edit('New dirty'); await capture(); api.resetForm(); await capture()
    } else if (scenario === 'missing') {
      edit('Dirty'); api.selected.value = 999; api.hydrateForm(999); api.resetForm(); await capture()
    } else if (scenario === 'refresh-creating' || scenario === 'refresh-selected') {
      if (scenario === 'refresh-creating') api.startCreate()
      edit('Dirty'); await capture()
      // A refresh can replace the selected row without invalidating the draft.
      const refreshed = { ...row(1), name: 'Changed on server' }
      const related = { ...row(2), defaultStyleGuideId: 7, brandId: 7 }
      data.value = kind === 'brand' ? { brands: [related, refreshed] } : { guides: [related, refreshed], brands: [row(7)] }
      await capture()
      assert.equal(api.form.name, 'Dirty')
      data.value = kind === 'brand' ? { brands: [related] } : { guides: [related], brands: [row(7)] }
      await capture()
      assert.equal(api.selection.value, '7')
      data.value = kind === 'brand' ? { brands: [] } : { guides: [], brands: [row(7)] }; await capture()
    } else if (['delete', 'delete-last', 'delete-rejected', 'cancel'].includes(scenario)) {
      if (scenario === 'delete-last') { data.value = kind === 'brand' ? { brands: [row(1)] } : { guides: [row(1)], brands: [row(7)] }; await nextTick() }
      const task = api.remove(); await capture()
      if (scenario !== 'cancel') { if (scenario === 'delete-rejected') requests[0].reject(new Error('Fixture offline')); else requests[0].resolve({}); }
      await task; await capture()
    } else {
      if (scenario === 'create') api.startCreate()
      edit('Changed'); if (scenario === 'invalid') api.form.name = ''
      const first = api.save(); await capture()
      if (scenario === 'invalid') { await first; assert.equal(requests.length, 0); return { events, traces, states } }
      if (scenario === 'reversed') {
        api.select(2); edit('Second request'); const second = api.save(); await capture(); settle(1, 2); await second; await capture(); settle(0, 1)
      } else if (scenario === 'reject-after-switch') {
        api.select(2); edit('Dirty after switch'); requests[0].reject(new Error('Fixture offline'))
      } else if (scenario === 'switch-create') {
        api.startCreate(); edit('New draft while pending'); settle(0, 1)
      } else settle(0, scenario === 'create' ? 4 : 1)
      await first; await capture()
    }
    return { events, traces, states }
  } finally { for (const stop of stops) stop(); scope.stop() }
}
const scenarios = ['draft-reset', 'missing', 'refresh-creating', 'refresh-selected', 'create', 'update', 'invalid', 'reversed', 'reject-after-switch', 'switch-create', 'delete', 'delete-last', 'delete-rejected', 'cancel']
const results = []
for (const kind of ['brand', 'guide']) {
  const before = await code(`tests/fixtures/catalog-pages-before/${kind === 'brand' ? 'brands' : 'guides'}.vue`, kind)
  const after = await code(kind === 'brand' ? 'app/pages/brands.vue' : 'app/pages/styles/index.vue', kind)
  for (const scenario of scenarios) {
    const expected = await run(before, kind, scenario), actual = await run(after, kind, scenario)
    assert.deepEqual(actual, expected, `${kind}: ${scenario}`)
    results.push({ kind, scenario, ...actual })
  }
}
if (process.env.CATALOG_PAGE_PARITY_PATH) await writeFile(process.env.CATALOG_PAGE_PARITY_PATH, JSON.stringify(results, null, 2))
console.log(JSON.stringify({ cases: results.length, fullPublicSetup: true, requestsAndSyncWatchers: true, dirtyDrafts: true, reversedResponses: true, deleteLastFeedback: true, providerCalls: 0 }))

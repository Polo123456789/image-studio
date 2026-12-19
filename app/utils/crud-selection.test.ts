import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { parse } from '@vue/compiler-sfc'
import ts from 'typescript'
import { computed, effectScope, nextTick, reactive, ref, watch, watchEffect } from 'vue'
import { createCrudActionRunner } from './crud-action'
import { createCatalogEditorActions, createCatalogSelection } from './catalog-editor-actions'
import { getRequestErrorMessage } from './http-errors'

const files = {
  Brand: 'app/pages/brands.vue',
  Guide: 'app/pages/styles/index.vue',
  Style: 'app/components/settings/CreativeStylesManager.vue'
} as const
type Kind = keyof typeof files
type Row = { id: number, name: string, description: string | null, content: string, defaultStyleGuideId: number | null, brandId: number | null, position: number, isActive: boolean, referenceImageUrl: string | null }
const row = (id: number): Row => ({ id, name: `Row ${id}`, description: null, content: `Content ${id}`, defaultStyleGuideId: null, brandId: null, position: id, isActive: false, referenceImageUrl: `/fixture/${id}.png` })
const sources = Object.fromEntries(Object.entries(files).map(([kind, path]) => {
  const text = parse(readFileSync(path, 'utf8')).descriptor.scriptSetup!.content
  const ast = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true)
  const functions = ast.statements.filter(n => ts.isFunctionDeclaration(n) || (ts.isVariableStatement(n) && /= createCatalog(EditorActions|Selection)\(/.test(n.getText(ast)))).map(n => n.getText(ast)).join('\n')
  const watchers = ast.statements.filter(n => ts.isExpressionStatement(n) && ts.isCallExpression(n.expression) && ['watch', 'watchEffect'].includes(n.expression.expression.getText(ast))).map(n => n.getText(ast)).join('\n')
  return [kind, { functions, watchers }]
})) as Record<Kind, { functions: string, watchers: string }>
const compile = (text: string) => ts.transpileModule(text, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText

function harness(kind: Kind, observe = false) {
  const scope = effectScope(), selected = ref<number | null>(2), creating = ref(false)
  const feedback = ref('prior'), feedbackTone = ref<'success' | 'error'>('error'), saving = ref(false), mobileEditor = ref(false)
  const form = reactive({ name: 'dirty', description: 'dirty', content: 'dirty', position: 77, isActive: true, referenceImageUrl: 'dirty' as string | null })
  const data = ref({ brands: [row(1), row(2)], guides: [row(1), row(2)] })
  const props = reactive({ modelValue: [row(1), row(2)] })
  const brands = computed(() => data.value.brands), guides = computed(() => data.value.guides), styles = computed(() => props.modelValue)
  const selection = ref('dirty'), requests: { resolve: (value: unknown) => void, reject: (reason: unknown) => void }[] = []
  const context = {
    createCatalogEditorActions, createCatalogSelection, form, data, props, brands, guides, styles, mobileEditor, saving, feedback, feedbackTone,
    selectedBrandId: selected, selectedGuideId: selected, selectedStyleId: selected,
    creatingBrand: creating, creatingGuide: creating, defaultStyleGuideSelection: selection, brandSelection: selection,
    availableDefaultGuides: ref([]), brandOptions: ref([]), canSave: ref(true),
    runCrudAction: createCrudActionRunner(saving, feedback, feedbackTone), getRequestErrorMessage,
    $fetch: () => new Promise((resolve, reject) => requests.push({ resolve, reject })),
    emit: (_: string, value: Row[]) => { queueMicrotask(() => { props.modelValue = value }) },
    window: { confirm: () => true }, watch, watchEffect
  }
  const code = compile(sources[kind].functions + (observe ? '\n' + sources[kind].watchers : '') + `\nreturn { hydrateForm, startCreate, resetForm, select: select${kind}, save: save${kind} }`)
  const api = scope.run(() => new Function(...Object.keys(context), code)(...Object.values(context))) as { hydrateForm: (id: number) => void, startCreate: () => void, resetForm: () => void, select: (id: number) => void, save: () => Promise<void> }
  return { ...context, api, selected, creating, selection, requests, stop: () => scope.stop() }
}

for (const kind of Object.keys(files) as Kind[]) {
  test(`${kind}: missing hydration and stale selected reset leave dirty state intact`, () => {
    const h = harness(kind)
    try {
      h.selected.value = 999
      const before = { ...h.form }
      h.api.hydrateForm(999)
      h.api.resetForm()
      expect({ ...h.form }).toEqual(before)
      expect(h.selected.value).toBe(999)
      expect(h.feedback.value).toBe('prior')
      expect(h.mobileEditor.value).toBe(false)
    } finally { h.stop() }
  })
  test(`${kind}: hydration preserves screen-specific fields and order`, () => {
    const h = harness(kind), events: unknown[] = []
    const stop = watch([h.creating, h.selected], () => events.push([h.creating.value, h.selected.value]), { flush: 'sync' })
    try {
      h.creating.value = true
      events.length = 0
      h.api.hydrateForm(1)
      expect(events).toEqual(kind === 'Style' ? [[true, 1]] : [[false, 2], [false, 1]])
      expect(h.form.name).toBe('Row 1')
      expect(h.feedback.value).toBe('')
      expect(h.mobileEditor.value).toBe(false)
      if (kind === 'Brand') expect([h.form.description, h.selection.value]).toEqual(['', ''])
      if (kind === 'Guide') expect([h.form.content, h.selection.value]).toEqual(['Content 1', ''])
      if (kind === 'Style') expect([h.form.position, h.form.isActive, h.form.referenceImageUrl]).toEqual([1, false, '/fixture/1.png'])
    } finally { stop(); h.stop() }
  })
  test(`${kind}: create defaults and watcher differ when list becomes empty`, async () => {
    const h = harness(kind, true)
    try {
      h.api.startCreate()
      expect(h.selected.value).toBe(null)
      expect(h.form.name).toBe('')
      expect(h.mobileEditor.value).toBe(kind !== 'Style')
      if (kind === 'Style') expect([h.form.position, h.form.isActive, h.form.referenceImageUrl]).toEqual([2, true, null])
      h.feedback.value = 'retain?'
      h.data.value = { brands: [], guides: [] }
      h.props.modelValue = []
      await nextTick()
      expect(h.feedback.value).toBe(kind === 'Style' ? '' : 'retain?')
    } finally { h.stop() }
  })
  test(`${kind}: refreshing a nonempty list while creating has intentional differences`, async () => {
    const h = harness(kind, true)
    try {
      h.api.startCreate()
      h.form.name = 'unsaved'
      h.data.value = { brands: [row(1)], guides: [row(1)] }
      h.props.modelValue = [row(1)]
      await nextTick()
      expect(h.selected.value).toBe(kind === 'Style' ? 1 : null)
      expect(h.form.name).toBe(kind === 'Style' ? 'Row 1' : 'unsaved')
    } finally { h.stop() }
  })
  test(`${kind}: reverse responses retain arrival order and existing saving semantics`, async () => {
    const h = harness(kind)
    try {
      h.api.select(1)
      const first = h.api.save()
      h.api.select(2)
      const second = h.api.save()
      const response = (id: number) => kind === 'Style' ? { style: row(id) } : row(id)
      h.requests[1]!.resolve(response(2))
      await second
      expect(h.selected.value).toBe(2)
      // The flag is shared, not a pending-request counter. Characterize it;
      // introducing a concurrency guard would be a behavior change.
      expect(h.saving.value).toBe(false)
      h.requests[0]!.resolve(response(1))
      await first
      expect(h.selected.value).toBe(1)
    } finally { h.stop() }
  })
  test(`${kind}: rejection after changing selection preserves selection and dirty form`, async () => {
    const h = harness(kind)
    try {
      h.api.select(1)
      const task = h.api.save()
      h.api.select(2)
      h.form.name = 'edited while pending'
      h.requests[0]!.reject(new Error('fixture failure'))
      await task
      expect(h.selected.value).toBe(2)
      expect(h.form.name).toBe('edited while pending')
      expect(h.feedbackTone.value).toBe('error')
      expect(h.feedback.value.length).toBeGreaterThan(0)
      expect(h.saving.value).toBe(false)
    } finally { h.stop() }
  })
}

import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import ts from 'typescript'
import { nextTick, reactive, ref, watch } from 'vue'
import { filterRecord } from './records'
import { studioReviewKey } from './studio-review'
const before = JSON.parse(readFileSync('tests/fixtures/editor-records-before.json', 'utf8'))
const current: Record<string, string> = {}
for (const file of ['app/composables/useStudioConceptEditor.ts', 'app/composables/useStudioReview.ts']) {
  const ast = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true)
  const visit = (node: ts.Node) => { if (ts.isFunctionDeclaration(node) && node.name && (node.name.text in before || ['isVariantLoading','isFinalizing','createFormatKey'].includes(node.name.text))) current[node.name.text] = node.getText(ast); ts.forEachChild(node, visit) }
  visit(ast)
}
function load(name: string, original: boolean, context: Record<string, unknown>) {
  const code = ts.transpileModule(original ? before[name] : current[name]!, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText
  return new Function(...Object.keys(context), 'filterRecord', 'studioReviewKey', code + `\nreturn ${name}`)(...Object.values(context), filterRecord, studioReviewKey)
}

test('retains enumeration/order, getters, references and own __proto__ without mutating the input', () => {
  const events: string[] = [], value = { id: 1 }
  const input = Object.create({ inherited: value })
  Object.defineProperties(input, {
    '2': { enumerable: true, get: () => { events.push('get:2'); return value } },
    a: { enumerable: true, get: () => { events.push('get:a'); return value } },
    __proto__: { enumerable: true, value }
  })
  Object.defineProperty(input, '__proto__', { enumerable: true, value })
  input[Symbol('hidden')] = value
  const output = filterRecord(input, ([key]) => { events.push(`keep:${key}`); return key !== 'a' })
  expect(events).toEqual(['get:2', 'get:a', 'keep:2', 'keep:a', 'keep:__proto__'])
  expect(Object.keys(output)).toEqual(['2', '__proto__'])
  expect(output['2']).toBe(value)
  expect(Object.getPrototypeOf(output)).toBe(Object.prototype)
  expect(Object.hasOwn(output, '__proto__')).toBe(true)
  expect(Object.keys(input)).toEqual(['2', 'a', '__proto__'])
})

test('retains predicate exception identity and iteration stop', () => {
  const failure = new Error('Fixture failure'), seen: string[] = []
  expect(() => filterRecord({ a: true, b: false }, ([key]) => { seen.push(key); throw failure })).toThrow(failure)
  expect(seen).toEqual(['a'])
})

test('loading membership follows the original keys across removal, no-op and addition', () => {
  const legacy = ref<Record<string, boolean>>({ 'other:r': true, 'selected:r': true })
  const oldSet = load('setLoadingKey', true, {})
  const loading = ref(new Set(Object.keys(legacy.value).map(key => 'variant:' + key)))
  const createFormatKey = load('createFormatKey', false, {})
  const isFinalizing = load('isFinalizing', false, { loading, createFormatKey })
  const isLoading = load('isVariantLoading', false, { loading, createFormatKey, isFinalizing, regenerationTasks: ref([]) })
  const states: boolean[] = []
  const stop = watch(() => isLoading('selected', 'r'), value => states.push(value), { flush: 'sync' })
  for (const [id, add] of [['selected', false], ['missing', false], ['new', true]] as const) {
    oldSet(legacy, id + ':r', add)
    if (add) loading.value.add('variant:' + id + ':r')
    else loading.value.delete('variant:' + id + ':r')
    for (const key of ['other', 'selected', 'missing', 'new']) expect(isLoading(key, 'r')).toBe(Boolean(legacy.value[key + ':r']))
  }
  loading.value.add('final:selected:r')
  loading.value.add('variant:selected:r')
  loading.value.delete('final:selected:r')
  loading.value.delete('variant:selected:r')
  stop()
  expect(states).toEqual([false, true, false])
})

test('clearRegenerationError retains synchronous events and unrelated keys', () => {
  const runs = [true, false].map(original => {
    const events: unknown[] = []
    const regenerationErrors = ref<Record<string, string>>({ [studioReviewKey('c', '1:1', 'v')]: 'remove', other: 'keep' })
    const stop = watch(regenerationErrors, value => events.push(value), { flush: 'sync' })
    const action = load('clearRegenerationError', original, { regenerationErrors })
    action('c', '1:1', 'v')
    action('missing', '1:1', 'v')
    stop()
    return { events, errors: regenerationErrors.value }
  })
  expect(runs[1]).toStrictEqual(runs[0])
})

for (const mode of ['resolve', 'reject', 'syncThrow'] as const) test(`queue parity and stale-finally guard with ${mode}`, async () => {
  async function run(original: boolean) {
    const conceptMutationQueue = ref<Record<string, Promise<void>>>({}), events: unknown[] = []
    const queue = reactive(new Map<string, Promise<void>>())
    const keys = () => original ? Object.keys(conceptMutationQueue.value) : [...queue.entries()].map(([key]) => key)
    const stop = watch(keys, value => events.push(['keys', value]), { flush: 'sync' })
    const enqueue = load('enqueueConceptMutation', original, { conceptMutationQueue: original ? conceptMutationQueue : queue })
    let resolveFirst!: () => void, rejectFirst!: (error: Error) => void, resolveSecond!: () => void, resolveOther!: () => void
    const first = new Promise<void>((yes, no) => { resolveFirst = yes; rejectFirst = no })
    const second = new Promise<void>(yes => { resolveSecond = yes }), other = new Promise<void>(yes => { resolveOther = yes })
    const errors: string[] = []
    const a = enqueue('same', () => { events.push(['start', 'a']); if (mode === 'syncThrow') throw new Error('A failed'); return first }).catch((error: Error) => errors.push(error.message))
    const b = enqueue('same', () => { events.push(['start', 'b']); return second })
    const c = enqueue('other', () => { events.push(['start', 'other']); return other })
    await nextTick(); await Promise.resolve(); await Promise.resolve()
    resolveOther(); await c
    expect(keys().includes('same')).toBe(true)
    if (mode === 'reject') rejectFirst(new Error('A failed')); else resolveFirst()
    await a
    // The old completion must not remove a newer queued operation for the same key.
    expect(keys().includes('same')).toBe(true)
    resolveSecond(); await b
    stop()
    expect(keys()).toEqual([])
    return { events, errors }
  }
  expect(await run(false)).toStrictEqual(await run(true))
})

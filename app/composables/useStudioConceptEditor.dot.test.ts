import { afterEach, expect, mock, test } from 'bun:test'
import { computed, effectScope, nextTick, ref, watch } from 'vue'
import type { StudioDotState } from '../../shared/types/studio'
import * as generation from '../../shared/utils/studio-generation'
import * as exports from '../../shared/studio-export'
import { useStudioReview } from './useStudioReview'

mock.module('#shared/utils/studio-generation', () => generation)
mock.module('#shared/studio-export', () => exports)
const { useStudioConceptEditor } = await import('./useStudioConceptEditor')
const names = ['ref', 'computed', 'watch', 'nextTick', 'useRoute', 'useRouter', 'useNotifications', 'useStudioRegenerations', 'useStudioSession', 'useStudioReview', '$fetch']
const originals = Object.fromEntries(names.map(k => [k, Reflect.get(globalThis, k)]))
afterEach(() => { for (const name of names) Reflect.set(globalThis, name, originals[name]) })

async function open(state: StudioDotState | null, discarded = false, initial?: Promise<{ concepts: [] }>) {
  const calls: string[] = []
  const session = {
    dotState: ref(state), projectSlug: ref('campaign'),
    brief: ref({ projectName: 'Campaña', resolution: '4K alta calidad', conceptCount: 2, goal: 'Ventas', mediaChannels: ['Instagram Feed'], aspectRatios: ['4:5'] }),
    concepts: ref([]), pausedCreativeStyles: ref([]), hasGeneratedConcepts: ref(discarded), confirmedReviewRatings: ref({}),
    setProject: () => {}
  }
  Object.assign(globalThis, { ref, computed, watch, nextTick, useStudioReview,
    useRoute: () => ({ params: {}, query: { retryRegeneration: 'retry-intent' } }), useRouter: () => ({ replace: async () => {} }),
    useNotifications: () => ({ notify: async () => {}, requestPermission: async () => {} }),
    useStudioRegenerations: () => ({ regenerationTasks: ref([]), runRegeneration: async () => { calls.push('generation-task') } }),
    useStudioSession: () => session,
    $fetch: async (url: string) => { calls.push(url); return initial ?? { concepts: [] } }
  })
  const scope = effectScope()
  const editor = await scope.run(() => useStudioConceptEditor())!
  await nextTick()
  return { calls, editor, scope, session }
}

test.each(['draft', 'running', 'ready', 'partial', 'failed', 'unknown'] as StudioDotState[])('opening empty/discarded Dot %s never generates or retries', async state => {
  for (const discarded of [false, true]) {
    const { calls, editor, scope } = await open(state, discarded)
    expect(calls).toEqual([])
    expect(editor.pending.value).toBe(false)
    scope.stop()
  }
})
test('ordinary empty project retains automatic initial generation', async () => {
  const { calls, scope, session } = await open(null)
  expect(calls).toContain('/api/studio/concepts')
  expect(session.hasGeneratedConcepts.value).toBe(true)
  scope.stop()
})

test.each(['other', 'campaign'])('late initial generation leaves a new %s session untouched', async slug => {
  let finish!: (response: { concepts: [] }) => void
  const initial = new Promise<{ concepts: [] }>(resolve => { finish = resolve })
  const { editor, scope, session } = await open(null, false, initial)
  expect(editor.pending.value).toBe(true)
  session.projectSlug.value = slug
  session.concepts.value = []
  const active = session.concepts.value
  finish({ concepts: [] })
  await new Promise(resolve => setTimeout(resolve, 0))
  expect(editor.pending.value).toBe(false)
  expect(session.concepts.value).toBe(active)
  expect(session.hasGeneratedConcepts.value).toBe(false)
  scope.stop()
})

test('explicit human generation is available outside a running Dot batch', async () => {
  for (const state of ['draft', 'ready', 'partial', 'failed', 'unknown'] as StudioDotState[]) {
    const { calls, editor, scope } = await open(state)
    await editor.generateMoreConcepts()
    expect(calls).toContain('/api/studio/projects/campaign/concepts/append')
    scope.stop()
  }
})
test('running Dot blocks explicit human generation', async () => {
  const { calls, editor, scope } = await open('running')
  await editor.generateMoreConcepts()
  expect(calls).toEqual([])
  scope.stop()
})

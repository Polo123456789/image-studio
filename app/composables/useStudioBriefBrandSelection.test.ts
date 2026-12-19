import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { computed, effectScope, nextTick, reactive, ref, watch } from 'vue'
import ts from 'typescript'
import type { StyleGuidesResponse } from '../../shared/types/style-guides'
import { createStudioBriefFormState, type StudioBriefFormState } from '../utils/studio-brief'
import { useStudioBriefBrandSelection } from './useStudioBriefBrandSelection'

const before = JSON.parse(readFileSync('tests/fixtures/brief-brand-before.json', 'utf8'))
const fixture: StyleGuidesResponse = {
  brands: [1, 2, 3].map(id => ({ id, name: `Marca ${id}`, description: null, defaultStyleGuideId: id === 1 ? 11 : id === 3 ? 0 : null, defaultStyleGuideName: null })),
  guides: [[11, 1, 'Zeta'], [22, 2, 'Beta'], [31, null, 'Global'], [0, 3, 'Cero']].map(([id, brandId, name]) => ({
    id: id as number, brandId: brandId as number | null, name: name as string, brandName: null, content: '', createdAt: '', updatedAt: ''
  }))
}
function setup(mode: 'new' | 'edit', original: boolean, guideId: number | null = 31, brandId: number | null = null) {
  const scope = effectScope()
  const form = reactive<StudioBriefFormState>({ ...createStudioBriefFormState(), brandId, creativeStyleId: 44 })
  const selectedStyleGuideId = ref(guideId)
  const styleGuideData = ref<StyleGuidesResponse | null>(structuredClone(fixture))
  const restoringDraft = ref(false)
  const allowBrandAutoApply = ref(true)
  const selection = scope.run(() => {
    if (!original) return useStudioBriefBrandSelection(form, selectedStyleGuideId, styleGuideData,
      mode === 'new' ? () => !restoringDraft.value : () => allowBrandAutoApply.value)
    const js = ts.transpileModule(before[mode] + '\nreturn { brandOptions, selectedBrandId, selectedBrandName, availableStyleGuides }', {
      compilerOptions: { target: ts.ScriptTarget.ES2022 }
    }).outputText
    return new Function('computed', 'watch', 'form', 'selectedStyleGuideId', 'styleGuideData', 'restoringDraft', 'allowBrandAutoApply', js)(
      computed, watch, form, selectedStyleGuideId, styleGuideData, restoringDraft, allowBrandAutoApply
    ) as ReturnType<typeof useStudioBriefBrandSelection>
  })!
  return { scope, form, selectedStyleGuideId, styleGuideData, restoringDraft, allowBrandAutoApply, selection }
}

for (const mode of ['new', 'edit'] as const) {
  test.each([
    [null, 31, 31], [null, 11, null], [null, 999, null], [null, null, null],
    [1, 31, 11], [2, 11, null], [2, 22, 22], [2, 31, 31],
    [999, 11, 11], [2, 999, 999], [3, 31, 0]
  ] as const)(`${mode}: retains brand=%s, guide=%s -> %s before/after`, async (brand, guide, expected) => {
    for (const original of [true, false]) {
      const state = setup(mode, original, guide, brand === null ? 999 : null)
      try {
        state.form.brandId = brand
        await nextTick()
        expect(state.selectedStyleGuideId.value).toBe(expected)
        expect(state.form.creativeStyleId).toBe(expected !== guide && expected !== null ? null : 44)
      } finally { state.scope.stop() }
    }
  })

  test(`${mode}: blocks hydration/restoration and does not reapply when only the guard changes`, async () => {
    for (const original of [true, false]) {
      const s = setup(mode, original)
      try {
        if (mode === 'new') s.restoringDraft.value = true
        else s.allowBrandAutoApply.value = false
        s.form.brandId = 1
        await nextTick()
        expect(s.selectedStyleGuideId.value).toBe(31)
        expect(s.form.creativeStyleId).toBe(44)
        s.selectedStyleGuideId.value = 22
        await nextTick()
        expect(s.selectedStyleGuideId.value).toBe(22)
        expect(s.form.creativeStyleId).toBeNull()
        s.restoringDraft.value = false
        s.allowBrandAutoApply.value = true
        await nextTick()
        expect(s.selectedStyleGuideId.value).toBe(22)
        s.form.brandId = 2
        await nextTick()
        s.form.brandId = 1
        await nextTick()
        expect(s.selectedStyleGuideId.value).toBe(11)
        expect(s.form.creativeStyleId).toBeNull()
      } finally { s.scope.stop() }
    }
  })

  test(`${mode}: retains copied selections and computes the same labels, ordering and string model`, async () => {
    const states = [setup(mode, true, 31, 1), setup(mode, false, 31, 1)]
    try {
      await nextTick()
      for (const s of states) {
        expect(s.selectedStyleGuideId.value).toBe(31)
        expect(s.selection.selectedBrandName.value).toBe('Marca 1')
        expect(s.selection.availableStyleGuides.value.map(guide => guide.id)).toEqual([11, 31, 22, 0])
        s.selection.selectedBrandId.value = '2'
      }
      await nextTick()
      for (const s of states) {
        expect(s.form.brandId).toBe(2)
        expect(s.selection.selectedBrandName.value).toBe('Marca 2')
        s.styleGuideData.value = null
      }
      await nextTick()
      for (const s of states) {
        expect(s.selectedStyleGuideId.value).toBe(31)
        expect(s.selection.brandOptions.value).toEqual([])
        expect(s.selection.availableStyleGuides.value).toEqual([])
        expect(s.selection.selectedBrandName.value).toBe('')
        s.selectedStyleGuideId.value = 22
      }
      await nextTick()
      for (const s of states) expect(s.form.creativeStyleId).toBeNull()
    } finally { states.forEach(s => s.scope.stop()) }
  })
}

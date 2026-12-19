import { expect, mock, test } from 'bun:test'
import { effectScope, ref } from 'vue'
import type { StyleGuidesResponse } from '../../shared/types/style-guides'
import * as generation from '../../shared/utils/studio-generation'

mock.module('#shared/utils/studio-generation', () => generation)
const { useStudioBriefForm } = await import('./useStudioBriefForm')

function setup() {
  const guides = ref<StyleGuidesResponse>({
    brands: [1, 2].map(id => ({
      id, name: 'Marca ' + id, description: null,
      defaultStyleGuideId: id === 1 ? 11 : null, defaultStyleGuideName: null
    })),
    guides: [11, 22, 33].map(id => ({
      id, name: 'Guía ' + id, brandId: id === 33 ? null : id / 11,
      brandName: null, content: '', createdAt: '', updatedAt: ''
    }))
  })
  const scope = effectScope()
  const editor = scope.run(() => useStudioBriefForm(guides, ref(null), ref(null)))!
  return { ...editor, scope }
}

test('restoring a draft, copy or saved brief preserves non-default selections and output', () => {
  const { fields, form, hydrate, buildBriefPayload, canSave, scope } = setup()
  expect(canSave.value).toBe(false)
  const saved = {
    ...buildBriefPayload(), projectName: 'Campaña', brandId: 1, brand: 'Marca 1', styleGuideId: 33,
    resolution: '4K alta calidad', aspectRatios: ['4:5'], assetIds: [5, 7]
  }
  hydrate(saved)
  expect(canSave.value).toBe(true)
  expect(buildBriefPayload()).toEqual(saved)
  form.briefMode = 'plain'
  expect(canSave.value).toBe(false)
  form.plainBrief = 'Campaña de invierno'
  expect(canSave.value).toBe(true)
  fields.selectedRatios = []
  expect(canSave.value).toBe(false)
  expect(saved.aspectRatios).toEqual(['4:5'])
  scope.stop()
})

test('manual brand changes apply defaults, clear incompatible guides and keep global ones', () => {
  const { fields, form, scope } = setup()
  form.creativeStyleId = 7
  fields.selectedBrandId = '1'
  expect(fields.selectedStyleGuideId).toBe(11)
  expect(form.creativeStyleId).toBeNull()
  fields.selectedBrandId = '2'
  expect(fields.selectedStyleGuideId).toBeNull()
  fields.selectedStyleGuideId = 22
  fields.selectedBrandId = ''
  expect(fields.selectedStyleGuideId).toBeNull()
  fields.selectedStyleGuideId = 33
  fields.selectedBrandId = '2'
  expect(fields.selectedStyleGuideId).toBe(33)
  scope.stop()
})

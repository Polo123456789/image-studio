import { computed, reactive, watch, type Ref } from 'vue'
import type { AssetsResponse } from '../../shared/types/assets'
import type { CreativeStylesResponse } from '../../shared/types/creative-styles'
import type { StudioBriefPayload } from '../../shared/types/studio'
import type { StyleGuidesResponse } from '../../shared/types/style-guides'
import {
  applyStudioBriefToForm, buildStudioBriefPayload, createStudioBriefFormState,
  defaultStudioAspectRatios, defaultStudioMediaChannels, summarizeStudioBrief
} from '../utils/studio-brief'

type Catalog<T> = Ref<T | null | undefined>

export function useStudioBriefForm(
  guides: Catalog<StyleGuidesResponse>,
  styles: Catalog<CreativeStylesResponse>,
  assets: Catalog<AssetsResponse>,
  conceptLabel?: string
) {
  const form = reactive(createStudioBriefFormState())
  const brandOptions = computed(() => guides.value?.brands ?? [])
  const brand = computed(() => brandOptions.value.find(item => item.id === form.brandId))
  const fields = reactive({
    form,
    selectedMedia: [...defaultStudioMediaChannels],
    selectedRatios: [...defaultStudioAspectRatios],
    selectedStyleGuideId: null as number | null,
    selectedAssetIds: [] as number[],
    selectedBrandId: computed({
      get: () => form.brandId === null ? '' : String(form.brandId),
      set: (value: string) => { form.brandId = value ? Number(value) : null }
    }),
    brandOptions,
    selectedBrandName: computed(() => brand.value?.name ?? ''),
    guides: computed(() => guides.value?.guides ?? []),
    styles: computed(() => styles.value?.styles ?? []),
    assets: computed(() => assets.value?.assets ?? [])
  })

  // A saved brief owns its selection even when the brand default has changed.
  let restoring = false
  function hydrate(brief: StudioBriefPayload) {
    restoring = true
    try {
      Object.assign(fields, applyStudioBriefToForm(form, brief))
      fields.selectedAssetIds = [...(brief.assetIds ?? [])]
    } finally {
      restoring = false
    }
  }

  watch(() => form.brandId, (id) => {
    if (restoring) return
    const guide = fields.guides.find(item => item.id === fields.selectedStyleGuideId)
    if (id === null) {
      if (guide?.brandId !== null) fields.selectedStyleGuideId = null
    } else if (brand.value) {
      if (brand.value.defaultStyleGuideId !== null) fields.selectedStyleGuideId = brand.value.defaultStyleGuideId
      else if (guide && guide.brandId !== null && guide.brandId !== id) fields.selectedStyleGuideId = null
    }
  }, { flush: 'sync' })

  watch(() => fields.selectedStyleGuideId, (id) => {
    if (!restoring && id !== null) form.creativeStyleId = null
  }, { flush: 'sync' })

  const canSave = computed(() => Boolean(
    form.projectName.trim() && form.goal && (form.briefMode !== 'plain' || form.plainBrief.trim())
    && fields.selectedRatios.length && fields.selectedMedia.length
  ))
  const summaryText = computed(() => summarizeStudioBrief(
    form, fields.selectedMedia, fields.selectedRatios, fields.selectedStyleGuideId,
    fields.styles.find(style => style.id === form.creativeStyleId)?.name ?? '',
    fields.selectedAssetIds.length, conceptLabel
  ))
  const buildBriefPayload = () => buildStudioBriefPayload(
    form, fields.selectedMedia, fields.selectedRatios, fields.selectedStyleGuideId,
    fields.selectedAssetIds, fields.selectedBrandName
  )
  return { fields, form, canSave, hydrate, summaryText, buildBriefPayload }
}

export type StudioBriefFields = ReturnType<typeof useStudioBriefForm>['fields']

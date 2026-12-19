import type { Ref } from 'vue'
import type { AssetsResponse } from '../../shared/types/assets'
import type { CreativeStylesResponse } from '../../shared/types/creative-styles'
import type { StudioBriefPayload } from '../../shared/types/studio'
import type { StyleGuidesResponse } from '../../shared/types/style-guides'
import {
  applyStudioBriefToForm, buildStudioBriefPayload, createStudioBriefFormState,
  defaultStudioAspectRatios, defaultStudioMediaChannels, summarizeStudioBrief
} from '../utils/studio-brief'

type Catalog<T> = Ref<T | null | undefined>

export function useStudioBriefForm() {
  const form = reactive(createStudioBriefFormState())
  const selectedMedia = ref([...defaultStudioMediaChannels])
  const selectedRatios = ref([...defaultStudioAspectRatios])
  const selectedStyleGuideId = ref<number | null>(null)
  const selectedAssetIds = ref<number[]>([])
  const canSave = computed(() => {
    const content = form.briefMode === 'plain' ? form.plainBrief.trim() : true
    return Boolean(form.projectName.trim() && form.goal && content && selectedRatios.value.length && selectedMedia.value.length)
  })

  function hydrate(brief: StudioBriefPayload) {
    const selection = applyStudioBriefToForm(form, brief)
    selectedMedia.value = selection.selectedMedia
    selectedRatios.value = selection.selectedRatios
    selectedStyleGuideId.value = selection.selectedStyleGuideId
    selectedAssetIds.value = [...(brief.assetIds ?? [])]
  }

  // Register brand watchers only after the initial project or copy has been hydrated.
  function bindReferences(
    guides: Catalog<StyleGuidesResponse>, styles: Catalog<CreativeStylesResponse>,
    assets: Catalog<AssetsResponse>, canApply: () => boolean, conceptLabel?: string
  ) {
    const { brandOptions, selectedBrandId, selectedBrandName, availableStyleGuides } =
      useStudioBriefBrandSelection(form, selectedStyleGuideId, guides, canApply)
    const fields = reactive({
      selectedBrandId, selectedMedia, selectedRatios,
      form, selectedStyleGuideId, selectedAssetIds, brandOptions, selectedBrandName, availableStyleGuides,
      styles: computed(() => styles.value?.styles ?? []),
      assets: computed(() => assets.value?.assets ?? [])
    })
    const summaryText = computed(() => summarizeStudioBrief(
      form, selectedMedia.value, selectedRatios.value, selectedStyleGuideId.value,
      fields.styles.find(style => style.id === form.creativeStyleId)?.name ?? '',
      selectedAssetIds.value.length, conceptLabel
    ))
    const buildBriefPayload = () => buildStudioBriefPayload(
      form, selectedMedia.value, selectedRatios.value, selectedStyleGuideId.value, selectedAssetIds.value, selectedBrandName.value
    )
    return { fields, summaryText, buildBriefPayload }
  }

  return { form, canSave, hydrate, bindReferences }
}

export type StudioBriefFields = ReturnType<ReturnType<typeof useStudioBriefForm>['bindReferences']>['fields']

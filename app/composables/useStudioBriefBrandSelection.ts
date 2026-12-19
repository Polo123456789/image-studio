import { computed, watch, type Ref } from 'vue'
import type { BrandOption } from '../../shared/types/brands'
import type { StyleGuidesResponse } from '../../shared/types/style-guides'
import type { StudioBriefFormState } from '../utils/studio-brief'

export function useStudioBriefBrandSelection(
  form: StudioBriefFormState,
  selectedStyleGuideId: Ref<number | null>,
  styleGuideData: Ref<StyleGuidesResponse | null | undefined>,
  canApply: () => boolean
) {
  const brandOptions = computed<BrandOption[]>(() => styleGuideData.value?.brands ?? [])
  const selectedBrandId = computed<string>({
    get() {
      return form.brandId === null ? '' : String(form.brandId)
    },
    set(value: string) {
      form.brandId = value ? Number(value) : null
    }
  })

  const selectedBrand = computed(() => brandOptions.value.find((brand) => brand.id === form.brandId) ?? null)
  const selectedBrandName = computed(() => selectedBrand.value?.name ?? '')

  const availableStyleGuides = computed(() => {
    const guides = styleGuideData.value?.guides ?? []

    return [...guides].sort((left, right) => {
      const leftPriority = left.brandId === form.brandId ? 0 : left.brandId === null ? 1 : 2
      const rightPriority = right.brandId === form.brandId ? 0 : right.brandId === null ? 1 : 2

      if (leftPriority !== rightPriority) {
        return leftPriority - rightPriority
      }

      return left.name.localeCompare(right.name, 'es')
    })
  })

  watch(() => form.brandId, (brandId) => {
    if (!canApply()) return
    if (brandId === null) {
      if (selectedStyleGuideId.value !== null) {
        const selectedGuide = availableStyleGuides.value.find((guide) => guide.id === selectedStyleGuideId.value)

        if (selectedGuide?.brandId !== null) {
          selectedStyleGuideId.value = null
        }
      }

      return
    }

    const brand = brandOptions.value.find((entry) => entry.id === brandId)

    if (!brand) {
      return
    }

    if (brand.defaultStyleGuideId !== null) {
      selectedStyleGuideId.value = brand.defaultStyleGuideId
    } else if (selectedStyleGuideId.value !== null) {
      const selectedGuide = availableStyleGuides.value.find((guide) => guide.id === selectedStyleGuideId.value)

      if (selectedGuide && selectedGuide.brandId !== null && selectedGuide.brandId !== brandId) {
        selectedStyleGuideId.value = null
      }
    }
  })

  watch(selectedStyleGuideId, (guideId) => {
    if (guideId !== null) {
      form.creativeStyleId = null
    }
  })

  return { brandOptions, selectedBrandId, selectedBrandName, availableStyleGuides }
}

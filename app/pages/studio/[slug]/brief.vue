<template>
  <div class="px-6 py-8 sm:px-8 sm:py-10 lg:px-12 lg:py-12">
    <div class="mx-auto max-w-2xl">
      <!-- Breadcrumb -->
      <nav class="mb-6 flex items-center gap-1.5 text-xs text-text-muted">
        <NuxtLink to="/studio" class="transition hover:text-text">Proyectos</NuxtLink>
        <svg class="h-3 w-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6" /></svg>
        <span class="text-text">{{ brief.projectName || 'Proyecto' }}</span>
      </nav>

      <!-- Tabs -->
      <div class="mb-10 flex gap-1 rounded-lg border border-border bg-surface-2/50 p-1">
        <div
          class="flex-1 rounded-md bg-accent/10 px-4 py-2 text-center text-sm font-medium text-text"
        >
          Brief
        </div>
        <NuxtLink
          :to="`/studio/${slug}/concepts`"
          class="flex-1 rounded-md px-4 py-2 text-center text-sm text-text-muted transition hover:bg-surface-2 hover:text-text"
        >
          Conceptos
        </NuxtLink>
      </div>

      <header class="mb-12">
        <p class="font-mono text-[10px] uppercase tracking-[0.3em] text-accent">Editar brief</p>
        <h1 class="mt-3 font-display text-3xl text-text">{{ brief.projectName || 'Proyecto sin nombre' }}</h1>
        <p class="mt-3 text-sm leading-6 text-text-muted">
          Modifica el brief y guarda los cambios. Para regenerar conceptos, ve a la pestana de Conceptos.
        </p>
      </header>

      <div v-if="loading" class="rounded-lg border border-border bg-surface px-6 py-8 text-sm text-text-muted">
        Cargando proyecto...
      </div>

      <div v-else-if="loadError" class="rounded-lg border border-danger/40 bg-danger/10 px-6 py-8 text-sm text-danger">
        {{ loadError }}
      </div>

      <div v-else-if="dotState === 'running'" class="rounded-lg border border-border bg-surface p-6 text-sm text-text">
        Dot está generando. Podrás editar el brief cuando termine.
        <p class="mt-3 whitespace-pre-wrap text-text-muted">{{ brief.plainBrief }}</p>
        <NuxtLink :to="`/studio/${slug}/concepts`" class="mt-4 inline-block text-accent">Ver previews y estado</NuxtLink>
      </div>
      <form v-else class="space-y-12" @submit.prevent="handleBriefSubmit">
        <nav aria-label="Secciones del brief" class="grid grid-cols-3 gap-2 lg:hidden">
          <button v-for="(label, index) in ['1. Brief', '2. Referencias', '3. Salida']" :key="label" type="button" :disabled="isSaving" :aria-current="briefStep === index + 1 ? 'step' : undefined" class="rounded-lg border px-2 text-xs" :class="briefStep === index + 1 ? 'border-accent bg-accent/10 text-accent' : 'border-border text-text-muted'" @click="briefStep = index + 1">{{ label }}</button>
        </nav>
        <div class="space-y-8 lg:space-y-12" :class="briefStep === 1 ? '' : 'hidden lg:block'">
        <StudioFieldSection
          title="Tipo de brief"
          description="El modo se define al crear el proyecto y no se puede cambiar despues."
        >
          <div class="inline-flex rounded-lg border border-border bg-surface-2/50 px-3 py-2 text-sm font-medium text-text">
            {{ briefModeLabel }}
          </div>
        </StudioFieldSection>

        <StudioFieldSection
          title="Marca"
          hint="Opcional"
          description="Si eliges una marca, su contexto guiara el estudio."
        >
          <AppSelect v-model="selectedBrandId">
            <option value="">Sin marca asociada</option>
            <option v-for="brand in brandOptions" :key="brand.id" :value="String(brand.id)">
              {{ brand.name }}
            </option>
          </AppSelect>
        </StudioFieldSection>

        <StudioFieldSection
          title="Nombre del proyecto"
          description="Se usara para identificar el trabajo y crear la carpeta de imagenes."
        >
          <AppInput
            v-model="form.projectName"
            type="text"
            placeholder="Ej. Lanzamiento verano - bebida energetica"
          />
        </StudioFieldSection>

        <StudioFieldSection
          title="Objetivo principal"
          description="Define una meta clara: vender, captar leads, destacar producto o reforzar marca."
        >
          <AppSelect v-model="form.goal">
            <option value="">Seleccionar objetivo</option>
            <option v-for="goal in goals" :key="goal" :value="goal">
              {{ goal }}
            </option>
          </AppSelect>
        </StudioFieldSection>

        <template v-if="form.briefMode === 'guided'">
          <StudioFieldSection
            title="Que queremos que la audiencia piense o haga"
            description="Define la accion o cambio de percepcion esperado en quien vea el anuncio."
          >
            <AppTextarea
              v-model="form.audienceAction"
              :rows="4"
              placeholder="Ej. Que perciban el producto como la opcion premium mas limpia para su rutina diaria."
            ></AppTextarea>
          </StudioFieldSection>

          <StudioFieldSection
            title="Mensaje clave"
            description="Claro, util para vender y consistente con el tono visual que generaremos."
          >
            <AppTextarea
              v-model="form.keyMessage"
              :rows="4"
              placeholder="Ej. Energia limpia que se nota, sin sacrificar sabor ni sofisticacion."
            ></AppTextarea>
          </StudioFieldSection>
        </template>

        <StudioFieldSection
          v-else
          title="Brief"
          description="Edita el brief completo que se enviara a Gemini."
        >
          <AppTextarea
            v-model="form.plainBrief"
            :rows="9"
            placeholder="Ej. Campana para lanzar una bebida energetica premium. Publico: profesionales jovenes. Queremos comunicar energia limpia, sabor sofisticado y practicidad para oficina..."
          ></AppTextarea>
        </StudioFieldSection>

        <StudioFieldSection
          title="Medio de difusion"
          description="Selecciona todos los canales donde se usaran estas imagenes."
        >
          <StudioChipMultiSelect v-model="selectedMedia" :options="mediaChannels" />
        </StudioFieldSection>

        <StudioFieldSection
          v-if="form.briefMode === 'guided'"
          title="Contexto adicional"
          hint="Opcional"
          description="Detalles del producto, promociones, tono, competidores o cualquier referencia relevante."
        >
          <AppTextarea
            v-model="form.additionalContext"
            :rows="5"
            placeholder="Ej. Producto pensado para oficina, promocion 2x1 durante el primer mes, evitar lenguaje agresivo."
          ></AppTextarea>
        </StudioFieldSection>

        </div>
        <div :class="briefStep === 2 ? '' : 'hidden lg:block'">
        <div class="grid gap-8 sm:grid-cols-2">
          <StudioStyleGuideSection
            v-model:selected-guide-id="selectedStyleGuideId"
            v-model:notes="form.styleGuideNotes"
            :guides="availableStyleGuides"
            :brand-name="selectedBrandName"
          />

          <div class="space-y-8">
            <StudioCreativeStyleSection
              v-model:selected-style-id="form.creativeStyleId"
              :styles="creativeStyleData?.styles ?? []"
              :selected-guide-id="selectedStyleGuideId"
            />

            <StudioAssetSection
              v-model:selected-asset-ids="selectedAssetIds"
              :assets="assets"
              :brands="styleGuideData?.brands ?? []"
              :brand-name="selectedBrandName"
              @assets-uploaded="refreshAssets"
            />
          </div>
        </div>

        </div>
        <div class="space-y-8" :class="briefStep === 3 ? '' : 'hidden lg:block'">
        <div class="grid gap-8 sm:grid-cols-3">
          <StudioFieldSection title="Formatos">
            <StudioChipMultiSelect v-model="selectedRatios" :options="aspectRatios" />
          </StudioFieldSection>

          <StudioFieldSection title="Resolucion final">
            <AppSelect v-model="form.resolution">
              <option v-for="resolution in resolutions" :key="resolution" :value="resolution">
                {{ resolution }}
              </option>
            </AppSelect>
            <p v-if="form.resolution.includes('4K')" class="mt-2 text-xs leading-5 text-text-muted">
              Primero se generan previews en 1K. Aprueba cada formato para generar su final 4K.
            </p>
          </StudioFieldSection>

          <StudioFieldSection title="Conceptos a proponer">
            <AppSelect v-model="form.conceptCount">
              <option v-for="count in conceptCounts" :key="count" :value="count">
                {{ count }} conceptos
              </option>
            </AppSelect>
          </StudioFieldSection>
        </div>

        <div class="border-t border-border pt-8">
          <p class="text-sm leading-6 text-text-muted">
            {{ summaryText }}
          </p>
          <div class="mt-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <p v-if="feedback" role="status" class="text-sm" :class="feedbackClass">
              {{ feedback }}
            </p>
            <p v-else class="text-sm leading-6 text-text-muted">
              Guarda para actualizar el brief. Los conceptos existentes no cambiaran.
            </p>

            <AppButton type="submit" :disabled="isSaving || !canSave" :aria-busy="isSaving">
              {{ isSaving ? 'Guardando...' : 'Guardar brief' }}
            </AppButton>
          </div>
        </div>
        </div>
        <div class="mobile-actions flex flex-wrap items-center justify-between gap-3 lg:hidden">
          <button type="button" class="rounded-lg border border-border px-3 text-sm disabled:opacity-40" :disabled="briefStep === 1 || isSaving" @click="briefStep--">← Anterior</button>
          <button v-if="briefStep < 3" type="button" class="rounded-lg bg-accent px-4 text-sm text-bg" @click="briefStep++">Continuar →</button>
        </div>
      </form>
    </div>
  </div>
</template>

<script setup lang="ts">
import { studioResolutions } from '#shared/utils/studio-generation'
import type { AssetRecord, AssetsResponse } from '../../../../shared/types/assets'
import type { BrandOption } from '../../../../shared/types/brands'
import type { CreativeStylesResponse } from '../../../../shared/types/creative-styles'
import type { StudioBriefPayload, StudioProjectResponse } from '../../../../shared/types/studio'
import type { StyleGuidesResponse } from '../../../../shared/types/style-guides'

import AppButton from '~/components/base/AppButton.vue'
import AppInput from '~/components/base/AppInput.vue'
import AppSelect from '~/components/base/AppSelect.vue'
import AppTextarea from '~/components/base/AppTextarea.vue'
import StudioAssetSection from '~/components/studio/StudioAssetSection.vue'
import StudioChipMultiSelect from '~/components/studio/StudioChipMultiSelect.vue'
import StudioCreativeStyleSection from '~/components/studio/StudioCreativeStyleSection.vue'
import StudioFieldSection from '~/components/studio/StudioFieldSection.vue'
import StudioStyleGuideSection from '~/components/studio/StudioStyleGuideSection.vue'
import { requireStudioSlug } from '~/utils/studio-routing'
import {
  applyStudioBriefToForm,
  buildStudioBriefPayload,
  createStudioBriefFormState,
  defaultStudioAspectRatios,
  defaultStudioMediaChannels,
  studioAspectRatios,
  studioBriefModes,
  studioConceptCounts,
  studioGoals,
  studioMediaChannels,
  summarizeStudioBrief
} from '~/utils/studio-brief'

const route = useRoute()
const { brief, dotState, setProject } = useStudioSession()
const { data: styleGuideData } = await useFetch<StyleGuidesResponse>('/api/style-guides')
const { data: creativeStyleData } = await useFetch<CreativeStylesResponse>('/api/creative-styles')
const { data: assetData, refresh: refreshAssets } = await useFetch<AssetsResponse>('/api/assets')

const slug = requireStudioSlug(route)

const loading = ref(true)
const loadError = ref('')
const isSaving = ref(false)
const feedback = ref('')
const feedbackTone = ref<'success' | 'error'>('success')
const allowBrandAutoApply = ref(false)

const goals = studioGoals
const briefModes = studioBriefModes
const mediaChannels = studioMediaChannels
const aspectRatios = studioAspectRatios
const resolutions = studioResolutions
const conceptCounts = studioConceptCounts

const briefStep = ref(1)
const form = reactive(createStudioBriefFormState())

const selectedMedia = ref<string[]>([...defaultStudioMediaChannels])
const selectedRatios = ref<string[]>([...defaultStudioAspectRatios])
const selectedStyleGuideId = ref<number | null>(null)
const selectedAssetIds = ref<number[]>([])

const assets = computed<AssetRecord[]>(() => assetData.value?.assets ?? [])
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

// Load project data
try {
  const response = await $fetch<StudioProjectResponse>(`/api/studio/projects/${slug}`)
  setProject(response.project)

  const nextSelection = applyStudioBriefToForm(form, response.project.brief)
  selectedStyleGuideId.value = nextSelection.selectedStyleGuideId
  selectedMedia.value = nextSelection.selectedMedia
  selectedRatios.value = nextSelection.selectedRatios
  selectedAssetIds.value = [...(response.project.brief.assetIds ?? [])]
}
catch (error) {
  loadError.value = getRequestErrorMessage(error, 'No se pudo cargar el proyecto. Verifica que el slug sea correcto.')
}
finally {
  loading.value = false
  allowBrandAutoApply.value = true
}

const canSave = computed(() => {
  const hasBriefContent = form.briefMode === 'plain' ? form.plainBrief.trim() : true

  return Boolean(form.projectName.trim() && form.goal && hasBriefContent && selectedRatios.value.length && selectedMedia.value.length)
})

const briefModeLabel = computed(() => briefModes.find((mode) => mode.value === form.briefMode)?.label ?? 'Guiado')

const summaryText = computed(() => {
  const creativeStyleLabel = creativeStyleData.value?.styles.find((style) => style.id === form.creativeStyleId)?.name ?? ''

  return summarizeStudioBrief(
    form,
    selectedMedia.value,
    selectedRatios.value,
    selectedStyleGuideId.value,
    creativeStyleLabel,
    selectedAssetIds.value.length
  )
})

const feedbackClass = computed(() => feedbackTone.value === 'success' ? 'text-accent' : 'text-danger')

watch(() => form.brandId, (brandId) => {
  if (!allowBrandAutoApply.value) {
    return
  }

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

function buildBriefPayload(): StudioBriefPayload {
  return buildStudioBriefPayload(form, selectedMedia.value, selectedRatios.value, selectedStyleGuideId.value, selectedAssetIds.value, selectedBrandName.value)
}

function handleBriefSubmit() {
  if (window.matchMedia('(max-width: 1023px)').matches && briefStep.value < 3) {
    briefStep.value++
    return
  }
  void saveBrief()
}

async function saveBrief() {
  if (isSaving.value || !canSave.value) return

  isSaving.value = true
  feedback.value = ''

  try {
    const payload = buildBriefPayload()
    const response = await $fetch<StudioProjectResponse>(`/api/studio/projects/${slug}/brief`, {
      method: 'PUT',
      body: { brief: payload },
    })

    setProject(response.project)
    feedback.value = 'Brief guardado correctamente.'
    feedbackTone.value = 'success'
  }
  catch (error) {
    feedback.value = getRequestErrorMessage(error, 'No se pudo guardar el brief. Intentalo de nuevo.')
    feedbackTone.value = 'error'
  }
  finally {
    isSaving.value = false
  }
}
</script>

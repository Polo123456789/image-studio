<template>
  <div class="px-6 py-8 sm:px-8 sm:py-10 lg:px-12 lg:py-12">
    <div class="mx-auto max-w-2xl">
      <!-- Back link -->
      <NuxtLink
        to="/studio"
        class="mb-6 inline-flex items-center gap-1.5 text-xs text-text-muted transition hover:text-text"
      >
        <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6" /></svg>
        Volver a proyectos
      </NuxtLink>

      <header class="mb-12">
        <p class="font-mono text-[10px] uppercase tracking-[0.3em] text-accent">Nuevo proyecto</p>
        <h1 class="mt-3 font-display text-3xl text-text">Brief del proyecto</h1>
        <p class="mt-3 text-sm leading-6 text-text-muted">
          Define el objetivo, la audiencia y el contexto. Con esta informacion, Gemini propondra conceptos visuales que despues puedes validar y refinar.
        </p>
      </header>

      <div v-if="sourceError" role="alert" class="rounded-lg border border-danger/40 bg-danger/10 px-6 py-8 text-sm text-danger">
        {{ sourceError }}
      </div>

      <p v-if="sourceName" class="mb-8 rounded-lg border border-border bg-surface px-4 py-3 text-sm text-text-muted">
        Brief copiado de {{ sourceName }}. Revisa el nombre y ajusta los detalles para la nueva campaña.
      </p>

      <p v-if="submitError" role="alert" class="mb-6 break-words rounded-lg border border-danger/40 bg-danger/10 px-6 py-4 text-sm text-danger">
        {{ submitError }}
      </p>

      <div v-if="draftAvailable" role="status" class="mb-6 rounded-xl border border-accent/30 bg-surface p-4">
        <p class="text-sm text-text-muted">Tienes un brief pendiente en este navegador. Puedes verlo y continuar con él, o borrarlo para crear un nuevo proyecto.</p>
        <button type="button" class="mt-3 rounded-lg border border-accent/30 px-4 text-sm text-accent" @click="restoreLocalDraft">Ver brief pendiente</button>
        <button type="button" class="ml-3 mt-3 rounded-lg border border-border px-4 text-sm text-text-muted" @click="discardLocalDraft">Borrar y crear nuevo</button>
      </div>
      <p v-if="draftFeedback" role="status" class="mb-4 text-sm text-text-muted">{{ draftFeedback }}</p>
      <form v-if="!sourceError && !draftAvailable" class="space-y-12" @submit.prevent="handleBriefSubmit">
        <nav aria-label="Secciones del brief" class="grid grid-cols-3 gap-2 lg:hidden">
          <button v-for="(label, index) in ['1. Brief', '2. Referencias', '3. Salida']" :key="label" type="button" :disabled="isSubmitting" :aria-current="briefStep === index + 1 ? 'step' : undefined" class="rounded-lg border px-2 text-xs" :class="briefStep === index + 1 ? 'border-accent bg-accent/10 text-accent' : 'border-border text-text-muted'" @click="briefStep = index + 1">{{ label }}</button>
        </nav>
        <div class="space-y-8 lg:space-y-12" :class="briefStep === 1 ? '' : 'hidden lg:block'">
        <StudioFieldSection
          title="Tipo de brief"
          description="El modo queda fijo despues de crear el proyecto."
        >
          <div class="grid gap-1 rounded-lg border border-border bg-surface-2/50 p-1 sm:grid-cols-2">
            <button
              v-for="mode in briefModes"
              :key="mode.value"
              type="button"
              class="rounded-md px-4 py-2 text-sm font-medium transition"
              :class="form.briefMode === mode.value ? 'bg-accent/10 text-text' : 'text-text-muted hover:bg-surface-2 hover:text-text'"
              @click="form.briefMode = mode.value"
            >
              {{ mode.label }}
            </button>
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
            />
          </StudioFieldSection>

          <StudioFieldSection
            title="Mensaje clave"
            description="Claro, util para vender y consistente con el tono visual que generaremos."
          >
            <AppTextarea
              v-model="form.keyMessage"
              :rows="4"
              placeholder="Ej. Energia limpia que se nota, sin sacrificar sabor ni sofisticacion."
            />
          </StudioFieldSection>
        </template>

        <StudioFieldSection
          v-else
          title="Brief"
          description="Pega o escribe el brief completo que quieres pasarle a Gemini."
        >
          <AppTextarea
            v-model="form.plainBrief"
            :rows="9"
            placeholder="Ej. Campana para lanzar una bebida energetica premium. Publico: profesionales jovenes. Queremos comunicar energia limpia, sabor sofisticado y practicidad para oficina..."
          />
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
          />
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
            <p class="max-w-xl text-sm leading-6 text-text-muted">
              {{ isSubmitting
                ? 'Estamos creando el proyecto y generando conceptos iniciales...'
                : form.resolution.includes('4K') ? `Siguiente paso: Gemini redacta ${form.conceptCount} conceptos y genera previews en 1K para aprobarlos antes de generar en 4K.` : `Siguiente paso: Gemini redacta ${form.conceptCount} conceptos y genera directamente el primer arte de cada propuesta.` }}
            </p>

            <AppButton type="submit" :disabled="isSubmitting || !canContinue" :aria-busy="isSubmitting">
              {{ isSubmitting ? 'Creando proyecto...' : 'Crear y generar conceptos' }}
            </AppButton>
          </div>

          <div v-if="isSubmitting" class="mt-4 rounded-lg border border-accent/25 bg-accent/8 px-4 py-3">
            <div class="flex items-center gap-3">
              <svg class="h-4 w-4 animate-spin text-accent" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24"><circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="3" /><path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" /></svg>
              <p class="text-sm text-text-muted">
                Preparando el brief, enviandolo a Gemini y abriendo el workspace.
              </p>
            </div>
          </div>
        </div>
        </div>
        <button type="button" :disabled="isSubmitting" class="rounded-lg border border-border px-4 py-3 text-sm text-text-muted" @click="saveLocalDraft">Guardar borrador en este navegador</button>
        <div class="mobile-actions flex flex-wrap items-center justify-between gap-3 lg:hidden">
          <button type="button" class="rounded-lg border border-border px-3 text-sm disabled:opacity-40" :disabled="briefStep === 1 || isSubmitting" @click="briefStep--">← Anterior</button>
          <button v-if="briefStep < 3" type="button" class="rounded-lg bg-accent px-4 text-sm text-bg" @click="briefStep++">Continuar →</button>
        </div>
      </form>
    </div>
  </div>
</template>

<script setup lang="ts">
import { studioResolutions } from '#shared/utils/studio-generation'
import { parseStudioDraft, studioDraftStorageKey } from '~/utils/studio-draft'
import type { AssetRecord, AssetsResponse } from '../../../shared/types/assets'
import type { BrandOption } from '../../../shared/types/brands'
import type { CreativeStylesResponse } from '../../../shared/types/creative-styles'
import type { StudioBriefPayload, StudioProjectResponse } from '../../../shared/types/studio'
import type { StyleGuidesResponse } from '../../../shared/types/style-guides'

import AppButton from '~/components/base/AppButton.vue'
import AppInput from '~/components/base/AppInput.vue'
import AppSelect from '~/components/base/AppSelect.vue'
import AppTextarea from '~/components/base/AppTextarea.vue'
import StudioAssetSection from '~/components/studio/StudioAssetSection.vue'
import StudioChipMultiSelect from '~/components/studio/StudioChipMultiSelect.vue'
import StudioCreativeStyleSection from '~/components/studio/StudioCreativeStyleSection.vue'
import StudioFieldSection from '~/components/studio/StudioFieldSection.vue'
import StudioStyleGuideSection from '~/components/studio/StudioStyleGuideSection.vue'
import {
  applyStudioBriefToForm,
  buildStudioBriefPayload,
  createStudioBriefFormState,
  defaultStudioAspectRatios,
  defaultStudioMediaChannels,
  studioBriefModes,
  studioAspectRatios,
  studioConceptCounts,
  studioGoals,
  studioMediaChannels,
  summarizeStudioBrief
} from '~/utils/studio-brief'

const router = useRouter()
const route = useRoute()
definePageMeta({ key: route => route.fullPath })
const { brief, concepts, isGeneratingConcepts, generationMessage, setProject, clearProject } = useStudioSession()
const { data: styleGuideData } = await useFetch<StyleGuidesResponse>('/api/style-guides')
const { data: creativeStyleData } = await useFetch<CreativeStylesResponse>('/api/creative-styles')
const { data: assetData, refresh: refreshAssets } = await useFetch<AssetsResponse>('/api/assets')

// Clear any previous project on entering "new"
clearProject()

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
const isSubmitting = ref(false)
const draftAvailable = ref(false)
const draftFeedback = ref('')
const draftStorageKey = studioDraftStorageKey
const restoringDraft = ref(false)
onMounted(() => {
  try { draftAvailable.value = Boolean(localStorage.getItem(draftStorageKey)) } catch { /* Storage can be disabled. */ }
})
function saveLocalDraft() {
  try {
    localStorage.setItem(draftStorageKey, JSON.stringify(buildBriefPayload()))
    draftAvailable.value = false
    draftFeedback.value = 'Borrador guardado en este navegador.'
  } catch { draftFeedback.value = 'No se pudo guardar el borrador en este navegador.' }
}
function discardLocalDraft() {
  try {
    localStorage.removeItem(draftStorageKey)
    draftAvailable.value = false
    draftFeedback.value = 'Brief pendiente borrado. Puedes crear un nuevo proyecto.'
  } catch { draftFeedback.value = 'No se pudo borrar el brief pendiente. Inténtalo de nuevo.' }
}
async function restoreLocalDraft() {
  restoringDraft.value = true
  try {
    const draft = parseStudioDraft(localStorage.getItem(draftStorageKey))
    const selection = applyStudioBriefToForm(form, draft)
    selectedMedia.value = selection.selectedMedia
    selectedRatios.value = selection.selectedRatios
    selectedStyleGuideId.value = selection.selectedStyleGuideId
    selectedAssetIds.value = [...(draft.assetIds ?? [])]
    draftAvailable.value = false
    sourceName.value = ''
    sourceError.value = ''
    briefStep.value = 1
    draftFeedback.value = 'Borrador recuperado. Revisa los datos antes de generar.'
  } catch { draftFeedback.value = 'No se pudo recuperar el borrador guardado.' }
  finally { await nextTick(); restoringDraft.value = false }
}
const sourceName = ref('')
const sourceError = ref('')
const submitError = ref('')

// Populate before registering brand/style watchers so saved selections survive.
if (typeof route.query.from === 'string' && route.query.from) {
  const { data: source, error } = await useFetch<StudioProjectResponse>(
    `/api/studio/projects/${encodeURIComponent(route.query.from)}`
  )
  if (error.value || !source.value) {
    sourceError.value = getRequestErrorMessage(error.value, 'No se pudo cargar el brief original. Vuelve a proyectos e intenta copiarlo de nuevo.')
  } else {
    const sourceBrief = source.value.project.brief
    const selection = applyStudioBriefToForm(form, sourceBrief)
    sourceName.value = sourceBrief.projectName
    form.projectName = `${sourceBrief.projectName} (copia)`
    selectedMedia.value = selection.selectedMedia
    selectedRatios.value = selection.selectedRatios
    selectedStyleGuideId.value = selection.selectedStyleGuideId
    selectedAssetIds.value = [...(sourceBrief.assetIds ?? [])]
  }
}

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

const canContinue = computed(() => {
  const hasBriefContent = form.briefMode === 'plain' ? form.plainBrief.trim() : true

  return Boolean(form.projectName.trim() && form.goal && hasBriefContent && selectedRatios.value.length && selectedMedia.value.length)
})

const summaryText = computed(() => {
  const creativeStyleLabel = creativeStyleData.value?.styles.find((style) => style.id === form.creativeStyleId)?.name ?? ''

  return summarizeStudioBrief(
    form,
    selectedMedia.value,
    selectedRatios.value,
    selectedStyleGuideId.value,
    creativeStyleLabel,
    selectedAssetIds.value.length,
    'conceptos iniciales'
  )
})

watch(() => form.brandId, (brandId) => {
  if (restoringDraft.value) return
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
  void submitBrief()
}

async function submitBrief() {
  if (isSubmitting.value || sourceError.value || draftAvailable.value || !canContinue.value) return

  void useNotifications().requestPermission()
  isSubmitting.value = true
  submitError.value = ''
  const payload = buildBriefPayload()
  brief.value = payload

  try {
    const response = await $fetch<StudioProjectResponse>('/api/studio/projects', {
      method: 'POST',
      body: { brief: payload },
    })

    setProject(response.project)
    try { localStorage.removeItem(draftStorageKey) } catch { /* Project is already saved. */ }

    if (!response.project.concepts.length) {
      concepts.value = []
      isGeneratingConcepts.value = true
      generationMessage.value = 'Preparando el brief para generar conceptos.'
    }

    await router.push(`/studio/${response.project.slug}/concepts`)
  }
  catch (error) {
    submitError.value = getRequestErrorMessage(error, 'No se pudo crear el proyecto.')
  }
  finally {
    isSubmitting.value = false
  }
}
</script>

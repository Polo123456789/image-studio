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
      <StudioBriefSteps
        v-if="!sourceError && !draftAvailable"
        v-model:step="briefStep"
        :fields="fields"
        :busy="isSubmitting"
        :summary-text="summaryText"
        plain-brief-description="Pega o escribe el brief completo que quieres pasarle a Gemini."
        @assets-uploaded="refreshAssets"
        @finish="submitBrief"
      >
        <template #mode>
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
        </template>
        <template #actions>
          <p class="max-w-xl text-sm leading-6 text-text-muted">
            {{ isSubmitting
              ? 'Estamos creando el proyecto y generando conceptos iniciales...'
              : form.resolution.includes('4K') ? `Siguiente paso: Gemini redacta ${form.conceptCount} conceptos y genera previews en 1K para aprobarlos antes de generar en 4K.` : `Siguiente paso: Gemini redacta ${form.conceptCount} conceptos y genera directamente el primer arte de cada propuesta.` }}
          </p>

          <AppButton type="submit" :disabled="isSubmitting || !canSave" :aria-busy="isSubmitting">
            {{ isSubmitting ? 'Creando proyecto...' : 'Crear y generar conceptos' }}
          </AppButton>
        </template>
        <template #progress>
          <div v-if="isSubmitting" class="mt-4 rounded-lg border border-accent/25 bg-accent/8 px-4 py-3">
            <div class="flex items-center gap-3">
              <svg class="h-4 w-4 animate-spin text-accent" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24"><circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="3" /><path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" /></svg>
              <p class="text-sm text-text-muted">
                Preparando el brief, enviandolo a Gemini y abriendo el workspace.
              </p>
            </div>
          </div>
        </template>
        <template #draft>
          <button type="button" :disabled="isSubmitting" class="rounded-lg border border-border px-4 py-3 text-sm text-text-muted" @click="saveLocalDraft">Guardar borrador en este navegador</button>
        </template>
      </StudioBriefSteps>
    </div>
  </div>
</template>

<script setup lang="ts">
import { parseStudioDraft, studioDraftStorageKey } from '~/utils/studio-draft'
import type { AssetsResponse } from '../../../shared/types/assets'
import type { CreativeStylesResponse } from '../../../shared/types/creative-styles'
import type { StudioProjectResponse } from '../../../shared/types/studio'
import type { StyleGuidesResponse } from '../../../shared/types/style-guides'

import AppButton from '~/components/base/AppButton.vue'
import StudioFieldSection from '~/components/studio/StudioFieldSection.vue'
import { studioBriefModes } from '~/utils/studio-brief'

const router = useRouter()
const route = useRoute()
definePageMeta({ key: route => route.fullPath })
const { brief, concepts, isGeneratingConcepts, generationMessage, setProject, clearProject } = useStudioSession()
const { data: styleGuideData } = await useFetch<StyleGuidesResponse>('/api/style-guides')
const { data: creativeStyleData } = await useFetch<CreativeStylesResponse>('/api/creative-styles')
const { data: assetData, refresh: refreshAssets } = await useFetch<AssetsResponse>('/api/assets')

// Clear any previous project on entering "new"
clearProject()

const briefModes = studioBriefModes

const briefStep = ref(1)
const { form, canSave, hydrate, bindReferences } = useStudioBriefForm()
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
    hydrate(draft)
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
    hydrate(sourceBrief)
    sourceName.value = sourceBrief.projectName
    form.projectName = `${sourceBrief.projectName} (copia)`
  }
}

const { fields, summaryText, buildBriefPayload } = bindReferences(
  styleGuideData, creativeStyleData, assetData, () => !restoringDraft.value, 'conceptos iniciales'
)

async function submitBrief() {
  if (isSubmitting.value || sourceError.value || draftAvailable.value || !canSave.value) return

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

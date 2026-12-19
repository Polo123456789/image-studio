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
      <StudioBriefSteps
        v-else
        v-model:step="briefStep"
        :fields="fields"
        :busy="isSaving"
        :summary-text="summaryText"
        plain-brief-description="Edita el brief completo que se enviara a Gemini."
        @assets-uploaded="refreshAssets"
        @finish="saveBrief"
      >
        <template #mode>
          <StudioFieldSection
            title="Tipo de brief"
            description="El modo se define al crear el proyecto y no se puede cambiar despues."
          >
            <div class="inline-flex rounded-lg border border-border bg-surface-2/50 px-3 py-2 text-sm font-medium text-text">
              {{ briefModeLabel }}
            </div>
          </StudioFieldSection>
        </template>
        <template #actions>
          <p v-if="feedback" role="status" class="text-sm" :class="feedbackClass">
            {{ feedback }}
          </p>
          <p v-else class="text-sm leading-6 text-text-muted">
            Guarda para actualizar el brief. Los conceptos existentes no cambiaran.
          </p>

          <AppButton type="submit" :disabled="isSaving || !canSave" :aria-busy="isSaving">
            {{ isSaving ? 'Guardando...' : 'Guardar brief' }}
          </AppButton>
        </template>
      </StudioBriefSteps>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { AssetsResponse } from '../../../../shared/types/assets'
import type { CreativeStylesResponse } from '../../../../shared/types/creative-styles'
import type { StudioProjectResponse } from '../../../../shared/types/studio'
import type { StyleGuidesResponse } from '../../../../shared/types/style-guides'

import AppButton from '~/components/base/AppButton.vue'
import StudioBriefSteps from '~/components/studio/StudioBriefSteps.vue'
import StudioFieldSection from '~/components/studio/StudioFieldSection.vue'
import { requireStudioSlug } from '~/utils/studio-routing'
import { studioBriefModes } from '~/utils/studio-brief'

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

const briefModes = studioBriefModes

const briefStep = ref(1)
const { fields, form, canSave, hydrate, summaryText, buildBriefPayload } = useStudioBriefForm(
  styleGuideData, creativeStyleData, assetData
)

// Load project data
try {
  const response = await $fetch<StudioProjectResponse>(`/api/studio/projects/${slug}`)
  setProject(response.project)

  hydrate(response.project.brief)
}
catch (error) {
  loadError.value = getRequestErrorMessage(error, 'No se pudo cargar el proyecto. Verifica que el slug sea correcto.')
}
finally {
  loading.value = false
}

const briefModeLabel = computed(() => briefModes.find((mode) => mode.value === form.briefMode)?.label ?? 'Guiado')

const feedbackClass = computed(() => feedbackTone.value === 'success' ? 'text-accent' : 'text-danger')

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

<template>
  <div class="px-4 py-4 pb-28 sm:px-8 sm:py-10 lg:px-12 lg:py-12">
    <div class="mx-auto max-w-[1240px]">
      <!-- Breadcrumb -->
      <nav class="mb-3 flex flex-wrap items-center gap-1.5 text-xs text-text-muted">
        <NuxtLink to="/studio" class="transition hover:text-text">Proyectos</NuxtLink>
        <svg class="h-3 w-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6" /></svg>
        <span class="text-text">{{ editor.brief.projectName || 'Proyecto' }}</span>
      </nav>

      <!-- Tabs -->
      <div class="mb-4 flex gap-1 rounded-lg border border-border bg-surface-2/50 p-1">
        <NuxtLink
          :to="editor.routeProjectSlug ? `/studio/${editor.routeProjectSlug}/brief` : '/studio'"
          class="flex-1 rounded-md px-4 py-2 text-center text-sm text-text-muted transition hover:bg-surface-2 hover:text-text"
        >
          Brief
        </NuxtLink>
        <div
          class="flex-1 rounded-md bg-accent/10 px-4 py-2 text-center text-sm font-medium text-text"
        >
          Conceptos
        </div>
      </div>

      <header class="mb-4 flex flex-row items-start gap-3 border-b border-border pb-4 lg:items-start lg:justify-between">
        <div class="min-w-0 flex-1">
          <p class="hidden font-mono text-[10px] uppercase tracking-[0.3em] text-accent lg:block">Conceptos</p>
          <h1 class="mt-2 font-display text-xl lg:mt-3 lg:text-3xl text-text">
            {{ editor.brief.projectName || 'Proyecto sin nombre' }}
          </h1>
          <p class="mt-3 hidden max-w-3xl text-sm lg:block leading-6 text-text-muted">
            {{ editor.usesPreview ? `Gemini propone ${editor.brief.conceptCount} conceptos con previews en 1K. Aprueba cada formato para generar su arte final en 4K.` : `Gemini propone ${editor.brief.conceptCount} conceptos y genera directamente el primer arte de cada uno. Puedes completar los formatos restantes cuando elijas una propuesta.` }}
          </p>
          <div class="mt-4 hidden flex-wrap gap-2 lg:flex text-sm text-text-muted">
            <span class="rounded border border-border px-3 py-1.5 text-xs">{{ editor.brief.goal }}</span>
            <span class="rounded border border-border px-3 py-1.5 text-xs">{{ editor.brief.mediaChannels.join(', ') }}</span>
          </div>
        </div>

        <div class="shrink-0 space-y-2">
          <StudioExportButton :disabled="!editor.routeProjectSlug" :loading="editor.loadingExport" :counts="editor.exportCounts" :has-reviews="editor.exportHasReviews" @export="editor.exportConcepts" />
          <button v-if="editor.reviewTotalPending && !editor.reviewOpen && !editor.pending && !editor.initialLoadError" type="button" class="flex w-full items-center justify-center gap-2 rounded-lg border border-accent/40 bg-surface px-3 text-sm text-accent lg:hidden" @click="editor.openReview">Revisar pendientes <span>{{ editor.reviewTotalPending }}</span></button>
        </div>
      </header>

      <p v-if="editor.sessionError" role="alert" class="mb-6 break-words rounded-lg border border-danger/40 bg-danger/10 px-6 py-4 text-sm text-danger">
        {{ editor.sessionError }}
      </p>

      <div v-if="editor.pending" class="rounded-lg border border-border bg-surface px-6 py-8">
        <div class="flex items-center gap-3">
          <svg class="h-5 w-5 animate-spin text-accent" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24"><circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="3" /><path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" /></svg>
          <span class="text-sm font-medium text-text">Generando conceptos iniciales...</span>
        </div>
        <p class="mt-3 max-w-2xl text-sm leading-6 text-text-muted">
          {{ editor.generationMessage || (editor.usesPreview ? 'Gemini esta redactando conceptos y generando el primer preview en 1K de cada propuesta.' : 'Gemini esta redactando conceptos y generando el primer arte de cada propuesta. Esto puede tardar un poco.') }}
        </p>
        <div class="mt-4 h-1.5 overflow-hidden rounded-full bg-surface-2">
          <div class="h-full w-1/3 animate-pulse rounded-full bg-accent"></div>
        </div>
      </div>

      <div v-else-if="editor.initialLoadError" role="alert" class="rounded-lg border border-danger/40 bg-danger/10 px-6 py-8 text-sm text-danger">
        {{ editor.initialLoadError }}
      </div>

      <div v-else-if="!editor.concepts.length" class="rounded-lg border border-border bg-surface px-6 py-8 text-sm text-text-muted">
        No hay conceptos disponibles. Vuelve al brief y genera una nueva tanda.
      </div>

      <div v-else class="space-y-4 lg:space-y-10">
        <nav v-if="sortedConcepts.length" aria-label="Elegir concepto" class="flex items-center gap-2 rounded-xl border border-border bg-surface p-2 lg:hidden">
          <button type="button" aria-label="Concepto anterior" :disabled="mobileConceptIndex <= 0" class="rounded-lg border border-border px-3 disabled:opacity-40" @click="moveMobileConcept(-1)">←</button>
          <label class="min-w-0 flex-1 text-xs text-text-muted"><span class="sr-only">Concepto {{ mobileConceptIndex + 1 }} de {{ sortedConcepts.length }}</span>
            <select :value="mobileConceptId" class="w-full rounded-lg border border-border bg-surface-2 px-2 text-sm text-text" @change="mobileConceptId = ($event.target as HTMLSelectElement).value"><option v-for="(item, index) in sortedConcepts" :key="item.id" :value="item.id">{{ index + 1 }} / {{ sortedConcepts.length }} · {{ item.title }}</option></select>
          </label>
          <button type="button" aria-label="Concepto siguiente" :disabled="mobileConceptIndex >= sortedConcepts.length - 1" class="rounded-lg border border-border px-3 disabled:opacity-40" @click="moveMobileConcept(1)">→</button>
        </nav>
        <div v-for="concept in sortedConcepts" :key="concept.id" :class="concept.id === mobileConceptId ? '' : 'hidden lg:block'">
          <div v-if="concept === badConcepts[0]" class="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-6">
            <h2 class="text-sm text-text-muted">Todas malas · {{ badConcepts.length }} {{ badConcepts.length === 1 ? 'concepto' : 'conceptos' }}</h2>
            <button v-if="discardableBadConcepts.length" type="button" :disabled="editor.discardingBadConcepts || editor.reviewSaving || discardableBadConcepts.some(item => editor.isConceptGenerating(item.id))" class="rounded-lg border border-danger/40 px-3 py-2 text-xs text-danger transition hover:bg-danger/10 disabled:opacity-40" @click="openDiscardBadConcepts">Eliminar todas malas · {{ discardableBadConcepts.length }}</button>
          </div>
          <StudioConceptCard
            :concept="concept"
            :session="editor"
          />
        </div>

        <section class="rounded-xl border border-border bg-surface px-6 py-8">
          <div class="mx-auto flex max-w-2xl flex-col items-center text-center">
            <p class="font-mono text-[10px] uppercase tracking-[0.3em] text-text-muted">Mas opciones</p>
            <p class="mt-3 text-sm leading-6 text-text-muted">
              Genera conceptos adicionales con el mismo brief. No modifica los artes existentes.
            </p>

            <div v-if="editor.brief.creativeStyleId" class="mt-3 inline-flex items-center gap-2 rounded-lg border border-accent/20 bg-accent/5 px-3 py-1.5">
              <span class="font-mono text-[10px] uppercase tracking-[0.15em] text-accent">Estilo fijado</span>
              <span class="text-xs text-text-muted">Las siguientes tandas usaran el estilo seleccionado.</span>
            </div>
            <p v-else class="mt-3 text-xs leading-5 text-text-muted">
              Sin estilo fijo: Gemini elegira el mejor estilo para cada concepto usando la biblioteca activa.
            </p>

            <div class="mt-5 flex items-center gap-3">
              <AppSelect v-model="moreConceptCountValue" class="w-20">
                <option v-for="count in editor.extraConceptCounts" :key="count" :value="String(count)">
                  {{ count }}
                </option>
              </AppSelect>

              <AppButton
                type="button"
                :disabled="editor.loadingMoreConcepts"
                @click="editor.generateMoreConcepts"
              >
                {{ editor.loadingMoreConcepts ? 'Generando...' : 'Generar mas conceptos' }}
              </AppButton>
            </div>
            <p
              v-if="editor.moreConceptError"
              class="mt-3 text-sm leading-6 text-danger"
              role="alert"
            >
              {{ editor.moreConceptError }}
            </p>
          </div>
        </section>
      </div>

      <div v-if="(editor.reviewError || editor.reviewRegenerationError) && !editor.reviewOpen" role="alert" class="fixed bottom-[calc(164px+env(safe-area-inset-bottom))] left-4 right-4 z-40 max-w-md lg:bottom-24 lg:left-auto lg:right-8 rounded-xl border border-danger/40 bg-surface px-5 py-4 text-sm text-danger shadow-lg">{{ editor.reviewError || editor.reviewRegenerationError }}</div>
      <p v-if="!editor.reviewOpen" role="status" aria-live="polite" class="sr-only">{{ editor.reviewSaving ? 'Guardando evaluación' : editor.reviewMessage }}</p>
      <button
        v-if="editor.reviewTotalPending && !editor.reviewOpen && !editor.pending && !editor.initialLoadError"
        type="button"
        class="fixed bottom-7 right-8 z-40 hidden items-center lg:flex gap-4 rounded-full border border-accent/40 bg-surface px-6 py-4 text-sm font-medium text-text shadow-lg transition hover:border-accent hover:bg-surface-2"
        @click="editor.openReview"
      >
        <span class="flex h-8 w-8 items-center justify-center rounded-full bg-accent/15 text-accent" aria-hidden="true">✓</span>
        Revisar pendientes
        <span class="rounded-full bg-accent/20 px-2.5 py-1 font-mono text-xs text-accent">{{ editor.reviewTotalPending }}</span>
      </button>
      <StudioReviewQueue
        v-if="editor.reviewOpen"
        :session="editor"
      />

      <StudioConceptPromptModal :session="editor" />
      <StudioDiscardBadConceptsModal
        v-if="discardCandidates.length"
        :concepts="discardCandidates"
        :saving="editor.discardingBadConcepts"
        :error="editor.discardBadError"
        @close="discardCandidates = []"
        @confirm="confirmDiscardBadConcepts"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
import AppButton from '~/components/base/AppButton.vue'
import AppSelect from '~/components/base/AppSelect.vue'
import StudioConceptCard from '~/components/studio/StudioConceptCard.vue'
import StudioConceptPromptModal from '~/components/studio/StudioConceptPromptModal.vue'
import StudioReviewQueue from '~/components/studio/StudioReviewQueue.vue'
import StudioDiscardBadConceptsModal from '~/components/studio/StudioDiscardBadConceptsModal.vue'
import StudioExportButton from '~/components/studio/StudioExportButton.vue'
import type { StudioConcept } from '#shared/types/studio'
import { canDiscardBadStudioConcept, sortConceptsByReview, studioConceptReviewStatus } from '#shared/review-status'

const editor = reactive(await useStudioConceptEditor())

const sortedConcepts = computed(() => sortConceptsByReview(editor.concepts))
const mobileConceptId = ref('')
const mobileConceptIndex = computed(() => sortedConcepts.value.findIndex(item => item.id === mobileConceptId.value))
watch(sortedConcepts, items => {
  if (!items.some(item => item.id === mobileConceptId.value)) mobileConceptId.value = items[0]?.id ?? ''
}, { immediate: true })
watch(() => editor.focusedConceptId, id => { if (id) mobileConceptId.value = id }, { immediate: true })
function moveMobileConcept(delta: number) {
  const next = sortedConcepts.value[mobileConceptIndex.value + delta]
  if (next) mobileConceptId.value = next.id
}
const badConcepts = computed(() => sortedConcepts.value.filter(concept => studioConceptReviewStatus(concept) === 'bad'))
const discardableBadConcepts = computed(() => badConcepts.value.filter(canDiscardBadStudioConcept))
const discardCandidates = ref<StudioConcept[]>([])
function openDiscardBadConcepts() {
  editor.discardBadError = ''
  discardCandidates.value = [...discardableBadConcepts.value]
}
async function confirmDiscardBadConcepts() {
  if (await editor.discardBadConcepts(discardCandidates.value.map(concept => concept.id))) discardCandidates.value = []
}

const moreConceptCountValue = computed<string>({
  get() {
    return String(editor.moreConceptCount)
  },
  set(value: string) {
    editor.moreConceptCount = Number(value)
  }
})
</script>

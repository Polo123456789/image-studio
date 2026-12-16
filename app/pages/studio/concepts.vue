<template>
  <div class="px-4 py-4 pb-28 sm:px-8 sm:py-10 lg:px-12 lg:py-12">
    <div class="mx-auto max-w-[1240px]">
      <!-- Breadcrumb -->
      <nav class="mb-3 flex flex-wrap items-center gap-1.5 text-xs text-text-muted">
        <NuxtLink to="/studio" class="transition hover:text-text">Proyectos</NuxtLink>
        <svg class="h-3 w-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6" /></svg>
        <span class="text-text">{{ brief.projectName || 'Proyecto' }}</span>
      </nav>

      <p v-if="dotState" role="status" class="mb-4 rounded-lg border border-border bg-surface p-4 text-sm text-text">
        Campaña Dot · {{ dotLabels[dotState] }}. Revisa las referencias y la fidelidad del empaque antes de aprobar.
        {{ dotState === 'running' ? 'Espera a que termine Dot para editar o generar.' : 'Brief editable. Abrir o guardar no genera imágenes. Puedes generar más explícitamente desde aquí.' }}
      </p>
      <!-- Tabs -->
      <div class="mb-4 flex gap-1 rounded-lg border border-border bg-surface-2/50 p-1">
        <NuxtLink
          :to="routeProjectSlug ? `/studio/${routeProjectSlug}/brief` : '/studio'"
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
            {{ brief.projectName || 'Proyecto sin nombre' }}
          </h1>
          <p class="mt-3 hidden max-w-3xl text-sm lg:block leading-6 text-text-muted">
            {{ usesPreview ? `Gemini propone ${brief.conceptCount} conceptos con previews en 1K. Aprueba cada formato para generar su arte final en 4K.` : `Gemini propone ${brief.conceptCount} conceptos y genera directamente el primer arte de cada uno. Puedes completar los formatos restantes cuando elijas una propuesta.` }}
          </p>
          <div class="mt-4 hidden flex-wrap gap-2 lg:flex text-sm text-text-muted">
            <span class="rounded border border-border px-3 py-1.5 text-xs">{{ brief.goal }}</span>
            <span class="rounded border border-border px-3 py-1.5 text-xs">{{ brief.mediaChannels.join(', ') }}</span>
          </div>
        </div>

        <div class="shrink-0 space-y-2">
          <StudioExportButton :disabled="!routeProjectSlug" :loading="loadingExport" :counts="exportCounts" :has-reviews="exportHasReviews" @export="exportConcepts" />
          <button v-if="reviewTotalPending && !reviewOpen && !pending && !initialLoadError" type="button" class="flex w-full items-center justify-center gap-2 rounded-lg border border-accent/40 bg-surface px-3 text-sm text-accent lg:hidden" @click="openReview">Revisar pendientes <span>{{ reviewTotalPending }}</span></button>
        </div>
      </header>

      <p v-if="sessionError" role="alert" class="mb-6 break-words rounded-lg border border-danger/40 bg-danger/10 px-6 py-4 text-sm text-danger">
        {{ sessionError }}
      </p>

      <div v-if="pending" class="rounded-lg border border-border bg-surface px-6 py-8">
        <div class="flex items-center gap-3">
          <svg class="h-5 w-5 animate-spin text-accent" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24"><circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="3" /><path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" /></svg>
          <span class="text-sm font-medium text-text">Generando conceptos iniciales...</span>
        </div>
        <p class="mt-3 max-w-2xl text-sm leading-6 text-text-muted">
          {{ generationMessage || (usesPreview ? 'Gemini esta redactando conceptos y generando el primer preview en 1K de cada propuesta.' : 'Gemini esta redactando conceptos y generando el primer arte de cada propuesta. Esto puede tardar un poco.') }}
        </p>
        <div class="mt-4 h-1.5 overflow-hidden rounded-full bg-surface-2">
          <div class="h-full w-1/3 animate-pulse rounded-full bg-accent"></div>
        </div>
      </div>

      <div v-else-if="initialLoadError" role="alert" class="rounded-lg border border-danger/40 bg-danger/10 px-6 py-8 text-sm text-danger">
        {{ initialLoadError }}
      </div>

      <div v-else class="space-y-4 lg:space-y-10">
        <p v-if="!concepts.length" class="rounded-lg border border-border bg-surface px-6 py-8 text-sm text-text-muted">{{ dotState ? 'No hay previews guardados en esta campaña Dot.' : 'No hay conceptos disponibles. Puedes generar más con el mismo brief.' }}</p>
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
            <button v-if="dotState !== 'running' && discardableBadConcepts.length" type="button" :disabled="discardingBadConcepts || stylePauseSaving || loadingMoreConcepts || reviewSaving || discardableBadConcepts.some(item => isConceptGenerating(item.id))" class="rounded-lg border border-danger/40 px-3 py-2 text-xs text-danger transition hover:bg-danger/10 disabled:opacity-40" @click="openDiscardBadConcepts">Eliminar todas malas · {{ discardableBadConcepts.length }}</button>
          </div>
          <StudioConceptCard
            :concept="concept"
            :dot-state="dotState"
            :style-paused="pausedCreativeStyles.some(style => style.id === concept.creativeStyleId)"
            :style-pause-saving="stylePauseSaving || discardingBadConcepts || loadingMoreConcepts"
            :style-good-image-count="concept.creativeStyleId ? studioStyleGoodImageCount(concepts, concept.creativeStyleId) : 0"
            :review-saving="reviewSaving || discardingBadConcepts"
            :uses-preview="usesPreview"
            :finalization-strategy="finalizationStrategy(concept.id, concept.selectedRatio)"
            :finalizing="isFinalizing(concept.id, concept.selectedRatio)"
            :generation-busy="isConceptGenerating(concept.id) || discardingBadConcepts || stylePauseSaving"
            :request-error="generationError(concept.id, concept.selectedRatio)"
            :index="concepts.indexOf(concept)"
            :focused="focusedConceptId === concept.id"
            :loading-variant="isVariantLoading(concept.id, concept.selectedRatio)"
            :loading-pending-formats="isPendingFormatsLoading(concept.id)"
            :prompt-preview="promptPreview(concept.id)"
            :prompt-draft="promptDrafts[concept.id] || ''"
            :selected-format="selectedFormat(concept)"
            :active-variant="activeVariant(concept)"
            :active-variant-by-ratio="activeVariantsByRatio(concept)"
            :format-status-label="formatStatusLabel"
            :format-timestamp="formatTimestamp"
            @review="reviewInline"
            @review-regenerate="reviewRegenerateInline"
            @discard="discardConcept"
            @cycle-ratio="cycleRatio"
            @ratio-selected="selectRatio"
            @generate-pending-formats="generatePendingFormats"
            @open-prompt="openPromptModal"
            @regenerate="regenerateVariant"
            @finalize="finalizeVariant"
            @finalization-strategy="setFinalizationStrategy"
            @reset-prompt="resetPrompt"
            @select-variant="selectVariant"
            @use-style="useConceptStyleForNextGenerations"
            @pause-style="setCreativeStylePaused"
          />
        </div>

        <section v-if="dotState !== 'running'" class="rounded-xl border border-border bg-surface px-6 py-8">
          <div class="mx-auto flex max-w-2xl flex-col items-center text-center">
            <p class="font-mono text-[10px] uppercase tracking-[0.3em] text-text-muted">Mas opciones</p>
            <p class="mt-3 text-sm leading-6 text-text-muted">
              Genera conceptos adicionales con el mismo brief. No modifica los artes existentes.
            </p>

            <div v-if="brief.creativeStyleId" class="mt-3 inline-flex items-center gap-2 rounded-lg border border-accent/20 bg-accent/5 px-3 py-1.5">
              <span class="font-mono text-[10px] uppercase tracking-[0.15em] text-accent">Estilo fijado</span>
              <span class="text-xs text-text-muted">Las siguientes tandas usaran el estilo seleccionado.</span>
            </div>
            <p v-else class="mt-3 text-xs leading-5 text-text-muted">
              Sin estilo fijo: Gemini elegirá el mejor estilo para cada concepto entre los disponibles en esta campaña.
            </p>

            <details v-if="pausedCreativeStyles.length" open class="mt-5 w-full rounded-lg border border-border px-4 py-3 text-left">
              <summary class="text-sm text-text">Estilos pausados <span class="ml-2 text-text-muted">{{ pausedCreativeStyles.length }}</span></summary>
              <p class="mt-2 text-xs text-text-muted">Pausados hasta que los reactives.</p>
              <ul class="mt-2 divide-y divide-border">
                <li v-for="style in pausedCreativeStyles" :key="style.id" class="flex flex-wrap items-center justify-between gap-3 py-2 text-sm">
                  <span>{{ style.name }}</span>
                  <button type="button" :disabled="stylePauseSaving || discardingBadConcepts || loadingMoreConcepts" class="rounded border border-border px-3 py-2 text-xs text-text-muted transition hover:border-accent hover:text-text disabled:opacity-40" :aria-label="`Reactivar ${style.name}`" @click="setCreativeStylePaused(style.id, false)">Reactivar</button>
                </li>
              </ul>
            </details>

            <div class="mt-5 flex items-center gap-3">
              <AppSelect v-model="moreConceptCountValue" class="w-20">
                <option v-for="count in extraConceptCounts" :key="count" :value="String(count)">
                  {{ count }}
                </option>
              </AppSelect>

              <AppButton
                type="button"
                :disabled="loadingMoreConcepts || stylePauseSaving || discardingBadConcepts"
                @click="generateMoreConcepts"
              >
                {{ loadingMoreConcepts ? 'Generando...' : 'Generar mas conceptos' }}
              </AppButton>
            </div>
            <p
              v-if="moreConceptError"
              class="mt-3 text-sm leading-6 text-danger"
              role="alert"
            >
              {{ moreConceptError }}
            </p>
          </div>
        </section>
      </div>

      <div v-if="(reviewError || reviewRegenerationError) && !reviewOpen" role="alert" class="fixed bottom-[calc(164px+env(safe-area-inset-bottom))] left-4 right-4 z-40 max-w-md lg:bottom-24 lg:left-auto lg:right-8 rounded-xl border border-danger/40 bg-surface px-5 py-4 text-sm text-danger shadow-lg">{{ reviewError || reviewRegenerationError }}</div>
      <p v-if="!reviewOpen" role="status" aria-live="polite" class="sr-only">{{ reviewSaving ? 'Guardando evaluación' : reviewMessage }}</p>
      <button
        v-if="reviewTotalPending && !reviewOpen && !pending && !initialLoadError"
        type="button"
        class="fixed bottom-7 right-8 z-40 hidden items-center lg:flex gap-4 rounded-full border border-accent/40 bg-surface px-6 py-4 text-sm font-medium text-text shadow-lg transition hover:border-accent hover:bg-surface-2"
        @click="openReview"
      >
        <span class="flex h-8 w-8 items-center justify-center rounded-full bg-accent/15 text-accent" aria-hidden="true">✓</span>
        Revisar pendientes
        <span class="rounded-full bg-accent/20 px-2.5 py-1 font-mono text-xs text-accent">{{ reviewTotalPending }}</span>
      </button>
      <StudioReviewQueue
        v-if="reviewOpen"
        :project-name="brief.projectName"
        :scope="reviewScope"
        :has-latest-batch="reviewHasLatestBatch"
        @scope="setReviewScope"
        :entries="reviewEntries"
        :pending="reviewPending"
        :available="reviewAvailable"
        :current="reviewCurrent"
        :saving="reviewSaving"
        :error="reviewError || reviewRegenerationError"
        :regenerating-count="reviewRegeneratingCount"
        :can-regenerate="dotState !== 'running' && reviewCanRegenerate"
        :message="reviewMessage"
        :can-undo="reviewCanUndo"
        @close="closeReview"
        @resume="openReview"
        @rate="reviewRate"
        @regenerate="reviewRegenerate()"
        @skip="reviewSkip"
        @undo="reviewUndo"
      />

      <StudioConceptPromptModal
        :open="Boolean(promptModalConceptId)"
        :concept="promptModalConcept"
        :draft="modalPromptDraft"
        :description="promptModalDescription"
        :can-edit="canEditPromptInModal"
        @update:draft="modalPromptDraft = $event"
        @close="closePromptModal"
        @reset="resetPrompt(promptModalConceptId || '')"
        @save="savePromptModal"
      />
      <StudioDiscardBadConceptsModal
        v-if="discardCandidates.length"
        :concepts="discardCandidates"
        :all-concepts="concepts"
        :paused-styles="pausedCreativeStyles"
        :saving="discardingBadConcepts"
        :error="discardBadError"
        @close="discardCandidates = []"
        @confirm="confirmDiscardBadConcepts"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
const dotLabels = { draft: "Borrador", running: "En proceso", ready: "Previews listos", partial: "Previews parciales", failed: "Falló la generación", unknown: "Resultado incierto" }
import AppButton from '~/components/base/AppButton.vue'
import AppSelect from '~/components/base/AppSelect.vue'
import StudioConceptCard from '~/components/studio/StudioConceptCard.vue'
import StudioConceptPromptModal from '~/components/studio/StudioConceptPromptModal.vue'
import StudioReviewQueue from '~/components/studio/StudioReviewQueue.vue'
import StudioDiscardBadConceptsModal from '~/components/studio/StudioDiscardBadConceptsModal.vue'
import StudioExportButton from '~/components/studio/StudioExportButton.vue'
import type { StudioConcept } from '#shared/types/studio'
import { canDiscardBadStudioConcept, sortConceptsByReview, studioConceptReviewStatus } from '#shared/review-status'
import { studioStyleGoodImageCount } from '#shared/studio-creative-styles'

const {
  dotState,
  pausedCreativeStyles, stylePauseSaving, setCreativeStylePaused,
  discardBadConcepts, discardingBadConcepts, discardBadError,
  reviewTotalPending, reviewScope, reviewHasLatestBatch, setReviewScope,
  reviewOpen, reviewSaving, reviewError, reviewMessage,
  reviewRegeneratingCount, reviewRegenerationError, reviewCanRegenerate, reviewRegenerate, reviewRegenerateInline,
  reviewEntries, reviewPending, reviewAvailable, reviewCurrent, reviewCanUndo,
  reviewInline, reviewRate, reviewUndo, reviewSkip, openReview, closeReview,
  brief,
  usesPreview,
  finalizationStrategy,
  setFinalizationStrategy,
  isFinalizing,
  isConceptGenerating,
  generationError,
  finalizeVariant,
  concepts,
  generationMessage,
  pending,
  initialLoadError,
  sessionError,
  isVariantLoading,
  isPendingFormatsLoading,
  promptDrafts,
  promptModalConceptId,
  modalPromptDraft,
  moreConceptCount,
  loadingMoreConcepts,
  moreConceptError,
  loadingExport,
  exportCounts,
  exportHasReviews,
  extraConceptCounts,
  routeProjectSlug,
  focusedConceptId,
  promptModalConcept,
  canEditPromptInModal,
  promptModalDescription,
  selectedFormat,
  activeVariant,
  activeVariantForFormat,
  selectRatio,
  cycleRatio,
  resetPrompt,
  selectVariant,
  regenerateVariant,
  generatePendingFormats,
  formatTimestamp,
  discardConcept,
  generateMoreConcepts,
  useConceptStyleForNextGenerations,
  exportConcepts,
  openPromptModal,
  closePromptModal,
  savePromptModal,
  promptPreview,
  activeVariantsByRatio,
  formatStatusLabel
} = await useStudioConceptEditor()

const sortedConcepts = computed(() => sortConceptsByReview(concepts.value))
const mobileConceptId = ref('')
const mobileConceptIndex = computed(() => sortedConcepts.value.findIndex(item => item.id === mobileConceptId.value))
watch(sortedConcepts, items => {
  if (!items.some(item => item.id === mobileConceptId.value)) mobileConceptId.value = items[0]?.id ?? ''
}, { immediate: true })
watch(focusedConceptId, id => { if (id) mobileConceptId.value = id }, { immediate: true })
function moveMobileConcept(delta: number) {
  const next = sortedConcepts.value[mobileConceptIndex.value + delta]
  if (next) mobileConceptId.value = next.id
}
const badConcepts = computed(() => sortedConcepts.value.filter(concept => studioConceptReviewStatus(concept) === 'bad'))
const discardableBadConcepts = computed(() => badConcepts.value.filter(canDiscardBadStudioConcept))
const discardCandidates = ref<StudioConcept[]>([])
function openDiscardBadConcepts() {
  discardBadError.value = ''
  discardCandidates.value = [...discardableBadConcepts.value]
}
async function confirmDiscardBadConcepts(pauseStyleIds: number[]) {
  if (await discardBadConcepts(discardCandidates.value.map(concept => concept.id), pauseStyleIds)) discardCandidates.value = []
}

const moreConceptCountValue = computed<string>({
  get() {
    return String(moreConceptCount.value)
  },
  set(value: string) {
    moreConceptCount.value = Number(value)
  }
})
</script>

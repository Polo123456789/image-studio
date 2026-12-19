<template>
  <Teleport to="body">
    <dialog
      ref="dialog"
      tabindex="-1"
      aria-labelledby="review-title"
      aria-modal="true"
      class="fixed inset-0 m-0 h-[100dvh] max-h-none w-screen max-w-none border-0 bg-bg p-0 text-text backdrop:bg-black/80"
      @cancel.prevent="session.closeReview()"
      @keydown="onKeydown"
    >
      <div class="flex h-full flex-col">
        <header class="hidden shrink-0 lg:flex items-center justify-between gap-6 border-b border-border px-8 py-5">
          <div class="flex items-center gap-6">
            <button type="button" :disabled="session.reviewSaving" class="rounded-lg border border-border px-4 py-2.5 text-sm text-text-muted transition hover:text-text disabled:opacity-50" @click="session.closeReview()">← Estudio</button>
            <div>
              <p class="font-mono text-[10px] uppercase tracking-[0.2em] text-accent">{{ session.brief.projectName }}</p>
              <h1 id="review-title" class="mt-1 font-display text-2xl">Revisión de imágenes</h1>
            </div>
          </div>
          <div class="flex items-center gap-6">
            <p class="text-sm text-text-muted">{{ session.reviewEntries.length - session.reviewPending.length }} de {{ session.reviewEntries.length }} revisadas · {{ session.reviewPending.length }} pendientes<span v-if="session.reviewRegeneratingCount" class="ml-3 text-accent">· {{ session.reviewRegeneratingCount }} regenerando</span></p>
            <button type="button" :disabled="session.reviewSaving" class="rounded-lg border border-border px-4 py-2.5 text-sm transition hover:border-accent disabled:opacity-50" @click="session.closeReview()">Guardar y salir</button>
          </div>
        </header>
        <header class="flex shrink-0 items-center justify-between gap-2 border-b border-border px-4 pt-[env(safe-area-inset-top)] lg:hidden">
          <button type="button" :disabled="session.reviewSaving" aria-label="Salir de revisión" class="px-3" @click="session.closeReview()">×</button>
          <p class="min-w-0 text-sm">{{ session.reviewEntries.length - session.reviewPending.length }} de {{ session.reviewEntries.length }} revisadas</p>
          <button type="button" :aria-expanded="mobileOptions" aria-controls="review-options" class="px-3" @click="mobileOptions = !mobileOptions">Filtros</button>
        </header>
        <div id="review-options" class="shrink-0 flex-wrap items-center gap-3 border-b border-border px-4 py-3 lg:flex lg:px-8" :class="mobileOptions ? 'flex' : 'hidden'">
          <label for="review-scope" class="text-sm text-text-muted">Revisar</label>
          <select id="review-scope" :value="session.reviewScope" :disabled="session.reviewSaving" class="rounded-lg border border-border bg-surface px-3 py-2 text-sm text-text" @change="session.setReviewScope(($event.target as HTMLSelectElement).value as 'all' | 'current' | 'latest')">
            <option value="all">Todas las pendientes</option>
            <option value="current">Sólo versiones actuales</option>
            <option value="latest" :disabled="!session.reviewHasLatestBatch">Última tanda con imágenes</option>
          </select>
          <span class="text-xs text-text-muted">{{ session.reviewScope === 'latest' ? 'Tanda al abrir la revisión. Las nuevas imágenes se añaden al final.' : !session.reviewHasLatestBatch ? 'Última tanda se habilita al recibir imágenes generadas en esta sesión.' : 'Cambiar el filtro conserva las evaluaciones.' }}</span>
        </div>
        <div class="h-1 shrink-0 bg-surface-2" role="progressbar" aria-label="Imágenes revisadas" :aria-valuenow="session.reviewEntries.length - session.reviewPending.length" :aria-valuemax="session.reviewEntries.length" :aria-valuemin="0">
          <div class="h-full bg-accent transition-[width] duration-200" :style="{ width: `${session.reviewEntries.length ? (session.reviewEntries.length - session.reviewPending.length) / session.reviewEntries.length * 100 : 0}%` }" />
        </div>

        <div v-if="session.reviewCurrent" class="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-3 py-3 lg:grid lg:grid-cols-[180px_minmax(0,1fr)_230px] lg:gap-7 lg:overflow-visible lg:px-8 lg:py-7">
          <aside class="hidden min-h-0 overflow-y-auto lg:block" aria-label="Imágenes pendientes">
            <p class="font-mono text-[10px] uppercase tracking-[0.18em] text-text-muted">Cola de revisión</p>
            <p class="mt-2 text-xs text-text-muted">Sólo sin revisar</p>
            <ol class="mt-6 space-y-3">
              <li v-for="entry in queuePreview" :key="entry.key" class="border-l-2 px-3 py-3" :class="entry.key === session.reviewCurrent.key ? 'border-accent bg-accent/10' : 'border-border'" :aria-current="entry.key === session.reviewCurrent.key ? 'step' : undefined">
                <p class="text-xs" :class="entry.key === session.reviewCurrent.key ? 'text-text' : 'text-text-muted'">{{ entry.conceptTitle }}</p>
                <p class="mt-1.5 text-[11px] text-text-muted">{{ entry.ratio }} · {{ entry.variant.label }}</p>
              </li>
            </ol>
            <p v-if="session.reviewAvailable.length > queuePreview.length" class="mt-4 text-xs text-text-muted">Y {{ session.reviewAvailable.length - queuePreview.length }} más</p>
          </aside>
          <div class="relative flex min-h-[140px] flex-1 items-center justify-center overflow-hidden rounded-xl border border-border bg-surface/30 p-1 lg:min-h-0 lg:p-5">
            <img :key="session.reviewCurrent.key" :src="session.reviewCurrent.variant.imageUrl" :alt="`${session.reviewCurrent.conceptTitle}, ${session.reviewCurrent.ratio}, ${session.reviewCurrent.variant.label}`" class="h-full max-h-[60dvh] w-full object-contain lg:max-h-none" @error="imageFailed = true; imageReady = false" @load="imageFailed = false; imageReady = true">
            <p v-if="!imageReady && !imageFailed" role="status" class="absolute text-sm text-text-muted">Cargando imagen…</p>
          </div>
          <div class="shrink-0 px-1 lg:hidden">
            <h2 class="font-display text-xl">{{ session.reviewCurrent.conceptTitle }}</h2>
            <p class="mt-1 text-xs text-text-muted">{{ session.reviewCurrent.ratio }} · {{ session.reviewCurrent.variant.label }} · {{ session.brief.projectName }}</p>
            <p v-if="imageFailed" role="alert" class="mt-2 text-sm text-danger">No se pudo cargar la imagen. Déjala para después o vuelve a intentarlo.</p>
          </div>
          <aside class="hidden overflow-y-auto py-3 lg:block">
            <span class="rounded border border-border px-2.5 py-1.5 font-mono text-[10px] text-accent">Sin revisar</span>
            <h2 class="mt-7 font-display text-2xl leading-tight">{{ session.reviewCurrent.conceptTitle }}</h2>
            <dl class="mt-5 space-y-3 text-sm">
              <div><dt class="text-text-muted">Concepto</dt><dd class="mt-1">{{ String(session.reviewCurrent.conceptIndex + 1).padStart(2, '0') }}</dd></div>
              <div><dt class="text-text-muted">Formato</dt><dd class="mt-1 font-mono">{{ session.reviewCurrent.ratio }}</dd></div>
              <div><dt class="text-text-muted">Versión</dt><dd class="mt-1">{{ session.reviewCurrent.variant.label }}</dd></div>
              <div><dt class="text-text-muted">Generada</dt><dd class="mt-1 text-xs">{{ formatDate(session.reviewCurrent.variant.createdAt) }}</dd></div>
            </dl>
            <div class="mt-7 border-t border-border pt-5 text-xs leading-6 text-text-muted">
              <p>Al evaluar, aparece la siguiente imagen pendiente.</p>
              <p class="mt-3">Al regenerar, esta imagen se marca como mala y puedes seguir revisando. La nueva versión irá al final cuando esté lista.</p>
            </div>
            <p v-if="imageFailed" role="alert" class="mt-4 text-xs leading-5 text-danger">No se pudo cargar la imagen. Puedes dejarla para después o salir e intentarlo de nuevo.</p>
          </aside>
        </div>

        <div v-else class="flex min-h-0 flex-1 flex-col overflow-y-auto px-4 py-6 text-center sm:px-8 sm:py-10">
          <div class="my-auto w-full max-w-3xl shrink-0 self-center">
            <p class="font-mono text-xs uppercase tracking-[0.25em] text-accent">{{ session.reviewPending.length ? 'Progreso guardado' : 'Revisión completa' }}</p>
            <h2 class="mt-5 font-display text-3xl sm:text-5xl">{{ session.reviewPending.length ? 'Lo retomamos después.' : 'Todo revisado.' }}</h2>
            <p class="mt-5 text-sm text-text-muted">{{ session.reviewPending.length ? 'Las imágenes que dejaste para después siguen pendientes.' : 'Cada imagen tiene ahora tu evaluación.' }}</p>
            <div class="mt-9 grid gap-3 sm:grid-cols-3">
              <div v-for="stat in stats" :key="stat.label" class="min-w-0 rounded-xl border border-border bg-surface px-7 py-5">
                <p class="font-display text-4xl" :class="stat.color">{{ stat.count }}</p><p class="mt-2 text-sm text-text-muted">{{ stat.label }}</p>
              </div>
            </div>
            <p v-if="session.reviewRegeneratingCount" role="status" class="mt-6 text-sm text-accent">{{ session.reviewRegeneratingCount }} {{ session.reviewRegeneratingCount === 1 ? 'imagen sigue regenerándose' : 'imágenes siguen regenerándose' }}. Las nuevas versiones quedarán en pendientes cuando estén listas.</p>
            <div class="mt-8 flex flex-wrap justify-center gap-3">
              <button v-if="session.reviewPending.length" type="button" class="rounded-lg border border-accent bg-accent/10 px-5 py-3 text-sm text-accent" @click="session.openReview()">Retomar pendientes</button>
              <button type="button" :disabled="session.reviewSaving" aria-keyshortcuts="Enter" class="rounded-lg border border-border px-5 py-3 text-sm transition hover:border-accent disabled:opacity-50" @click="session.closeReview()">Volver al estudio <kbd class="ml-4 text-[10px] text-text-muted">ENTER</kbd></button>
            </div>
            <p class="mt-7 text-xs text-text-muted">Las evaluaciones se guardan. Las imágenes permanecen en el proyecto.</p>
          </div>
        </div>

        <div v-if="error" role="alert" class="mx-8 mb-4 rounded-lg border border-danger/40 bg-danger/10 px-5 py-3 text-sm text-danger">{{ error }}</div>
        <StudioRegenerationTray review :disabled="session.reviewSaving" @navigate="session.closeReview()" />
        <footer class="review-footer mobile-safe-footer flex shrink-0 flex-col gap-2 border-t border-border bg-surface px-3 py-3 lg:min-h-24 lg:flex-row lg:items-center lg:justify-between lg:gap-5 lg:px-8 lg:py-5">
          <div class="flex w-full items-center justify-between gap-3 lg:w-auto lg:justify-start">
            <button type="button" :disabled="session.reviewSaving || !session.reviewCanUndo" class="rounded-lg border border-border px-4 py-2.5 text-sm transition hover:border-accent disabled:opacity-40" @click="session.reviewUndo()">↶ Deshacer</button>
            <button v-if="session.reviewCurrent" type="button" :disabled="session.reviewSaving" class="rounded-lg border border-border px-4 text-sm text-text-muted lg:hidden" @click="session.reviewSkip()">Después →</button>
            <p role="status" aria-live="polite" class="hidden max-w-[240px] text-xs text-text-muted lg:block">{{ session.reviewSaving ? 'Guardando evaluación…' : session.reviewMessage || 'Se guarda al evaluar · Ctrl / ⌘ Z para deshacer' }}</p>
          </div>
          <div v-if="session.reviewCurrent" class="review-rating-row flex w-full flex-wrap items-center justify-center gap-2 lg:w-auto lg:flex-nowrap lg:gap-4">
            <button type="button" :disabled="session.reviewSaving" class="hidden rounded-lg border border-border px-4 py-2.5 text-sm text-text-muted transition hover:text-text disabled:opacity-40 lg:block" @click="session.reviewSkip()">Después <kbd class="ml-4 text-[10px]">ESPACIO</kbd></button>
            <StudioReviewControls :disabled="session.reviewSaving || !imageReady" shortcuts regenerate :regenerate-disabled="!session.reviewCanRegenerate" @regenerate="session.reviewRegenerate()" @rate="session.reviewRate($event)" />
          </div>
        </footer>
      </div>
    </dialog>
  </Teleport>
</template>

<script setup lang="ts">
const mobileOptions = ref(false)
import type { StudioReviewSession } from '../../composables/useStudioReview'
import StudioReviewControls from './StudioReviewControls.vue'
import StudioRegenerationTray from './StudioRegenerationTray.vue'
const props = defineProps<{ session: StudioReviewSession }>()
const error = computed(() => props.session.reviewError || props.session.reviewRegenerationError)
const dialog = ref<HTMLDialogElement | null>(null)
const imageFailed = ref(false)
const imageReady = ref(false)
const queuePreview = computed(() => props.session.reviewCurrent
  ? [props.session.reviewCurrent, ...props.session.reviewAvailable.filter(entry => entry.key !== props.session.reviewCurrent?.key)].slice(0, 5)
  : [])
const stats = computed(() => [
  { label: 'Buenas', count: props.session.reviewEntries.filter(entry => entry.variant.reviewRating === 'good').length, color: 'text-accent' },
  { label: 'Malas', count: props.session.reviewEntries.filter(entry => entry.variant.reviewRating === 'bad').length, color: 'text-danger' },
  { label: 'Pendientes', count: props.session.reviewPending.length, color: 'text-text' }
])
watch(() => props.session.reviewCurrent?.key, async () => {
  imageFailed.value = false
  imageReady.value = false
  await nextTick()
  dialog.value?.focus()
})
watch(() => props.session.reviewSaving, async (saving, wasSaving) => {
  if (!saving && wasSaving) {
    await nextTick()
    if (!dialog.value?.contains(document.activeElement)) dialog.value?.focus()
  }
})
function formatDate(value: string) {
  return new Intl.DateTimeFormat('es', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(value))
}
function onKeydown(event: KeyboardEvent) {
  if (event.defaultPrevented || event.repeat || props.session.reviewSaving) return
  const target = event.target as HTMLElement
  if (target.closest('input, textarea, select, [contenteditable="true"]')) return
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z' && !event.shiftKey) {
    event.preventDefault()
    return props.session.reviewUndo()
  }
  if (event.ctrlKey || event.metaKey || event.altKey) return
  if (!props.session.reviewCurrent) {
    if (event.key === 'Enter' && !target.closest('button, a')) {
      event.preventDefault()
      props.session.closeReview()
    }
    return
  }
  if (event.key.toLowerCase() === 'r' && props.session.reviewCanRegenerate && imageReady.value) {
    event.preventDefault()
    return props.session.reviewRegenerate()
  } else if (['ArrowLeft', 'ArrowRight'].includes(event.key) && imageReady.value) {
    event.preventDefault()
    return props.session.reviewRate(event.key === 'ArrowRight' ? 'good' : 'bad')
  } else if (event.code === 'Space' && !target.closest('button, a')) {
    event.preventDefault()
    props.session.reviewSkip()
  }
}
useBodyScrollLock(() => true)
onMounted(() => {
  dialog.value?.showModal()
  // Keep Space available for deferring an image, without overriding button activation.
  dialog.value?.focus()
})
onBeforeUnmount(() => {
  dialog.value?.close()
})
</script>

<style scoped>
@media (max-width: 1023px) {
  .review-footer :deep(kbd) { display: none; }
  .review-rating-row :deep([role="group"]) { flex: 1; justify-content: center; gap: 6px; }
  .review-rating-row :deep([role="group"] button) { flex: 1; min-width: 0; padding: 10px 8px; margin-left: 0; gap: 5px; white-space: nowrap; }
}
</style>

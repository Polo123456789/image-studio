<template>
  <Teleport to="body">
    <dialog ref="dialog" aria-labelledby="discard-bad-title" class="m-auto w-[min(92vw,560px)] max-h-[85dvh] overflow-y-auto rounded-xl border border-border bg-surface p-6 text-text backdrop:bg-black/70" @cancel.prevent="!saving && emit('close')">
      <h2 id="discard-bad-title" class="font-display text-2xl">¿Eliminar {{ concepts.length }} {{ concepts.length === 1 ? 'concepto' : 'conceptos' }}?</h2>
      <p class="mt-4 text-sm leading-6 text-text-muted">Todos tienen únicamente imágenes evaluadas como malas. Dejarán de aparecer en el proyecto y en la biblioteca. Sus imágenes se conservarán.</p>
      <ul class="mt-5 divide-y divide-border rounded-lg border border-border px-4">
        <li v-for="concept in concepts" :key="concept.id" class="py-3 text-sm">
          {{ concept.title }}
          <span v-if="concept.creativeStyleName" class="mt-1 block text-xs text-text-muted">{{ concept.creativeStyleName }}</span>
          <span class="mt-1 block text-xs text-text-muted">{{ imageCount(concept) }} {{ imageCount(concept) === 1 ? 'imagen mala' : 'imágenes malas' }}</span>
        </li>
      </ul>
      <section v-if="styles.length" class="mt-5 rounded-lg border border-border bg-surface-2/40 p-4" aria-label="Pausar estilos">
        <label class="flex items-start gap-3 text-sm font-medium">
          <input v-model="pauseStyles" type="checkbox" :disabled="saving" class="mt-1 accent-accent">
          <span>Pausar estilos en esta campaña<span class="mt-1 block text-xs font-normal leading-5 text-text-muted">No se usarán para generar nuevos conceptos hasta que los reactives. Seguirán disponibles en las demás campañas.</span></span>
        </label>
        <fieldset v-if="pauseStyles" :disabled="saving" class="mt-4 space-y-3 border-t border-border pt-4">
          <legend class="float-left mb-3 w-full text-xs text-text-muted">Elige cuáles pausar</legend>
          <label v-for="style in styles" :key="style.id" class="flex clear-both items-start gap-3 py-1 text-sm">
            <input v-model="selectedStyleIds" type="checkbox" :value="style.id" class="mt-1 accent-accent">
            <span>{{ style.name }}<span class="mt-1 block text-xs text-text-muted">{{ style.conceptCount }} {{ style.conceptCount === 1 ? 'concepto que vas a eliminar' : 'conceptos que vas a eliminar' }}</span>
              <span v-if="style.goodImageCount" class="mt-2 block text-xs text-danger">También tiene {{ style.goodImageCount }} {{ style.goodImageCount === 1 ? 'imagen buena' : 'imágenes buenas' }} en esta campaña.</span>
            </span>
          </label>
        </fieldset>
      </section>
      <p class="mt-5 text-xs text-text-muted" aria-live="polite">{{ concepts.length === 1 ? 'Se eliminará 1 concepto' : `Se eliminarán ${concepts.length} conceptos` }}<template v-if="pauseIds.length"> y {{ pauseIds.length === 1 ? 'se pausará 1 estilo' : `se pausarán ${pauseIds.length} estilos` }}</template>.</p>
      <p v-if="error" role="alert" class="mt-4 text-sm text-danger">{{ error }}</p>
      <div class="sticky bottom-0 mt-6 flex flex-wrap justify-end gap-3 bg-surface py-3">
        <button ref="cancel" type="button" :disabled="saving" class="rounded-lg border border-border px-4 py-2.5 text-sm disabled:opacity-50" @click="emit('close')">Cancelar</button>
        <button type="button" :disabled="saving" class="rounded-lg border border-danger/40 bg-danger/10 px-4 py-2.5 text-sm text-danger disabled:opacity-50" @click="emit('confirm', pauseIds)">{{ saving ? 'Eliminando...' : pauseIds.length ? `Eliminar y pausar ${pauseIds.length} ${pauseIds.length === 1 ? 'estilo' : 'estilos'}` : `Eliminar ${concepts.length} ${concepts.length === 1 ? 'concepto' : 'conceptos'}` }}</button>
      </div>
    </dialog>
  </Teleport>
</template>

<script setup lang="ts">
import type { StudioConcept, StudioPausedCreativeStyle } from '../../../shared/types/studio'
import { studioDiscardStyleChoices } from '#shared/studio-creative-styles'
const props = defineProps<{ concepts: StudioConcept[]; allConcepts: StudioConcept[]; pausedStyles: StudioPausedCreativeStyle[]; saving: boolean; error: string }>()
const emit = defineEmits<{ close: []; confirm: [pauseStyleIds: number[]] }>()
const styles = computed(() => studioDiscardStyleChoices(props.allConcepts, props.concepts, props.pausedStyles))
const pauseStyles = ref(true)
const selectedStyleIds = ref(styles.value.filter(style => !style.goodImageCount).map(style => style.id))
const pauseIds = computed(() => pauseStyles.value ? selectedStyleIds.value.filter(id => styles.value.some(style => style.id === id)) : [])
const dialog = ref<HTMLDialogElement | null>(null)
const cancel = ref<HTMLButtonElement | null>(null)
const imageCount = (concept: StudioConcept) => concept.formats.flatMap(format => format.variants).filter(variant => variant.imageUrl?.trim()).length
useBodyScrollLock(() => true)
onMounted(() => {
  dialog.value?.showModal()
  cancel.value?.focus()
})
onBeforeUnmount(() => {
  dialog.value?.close()
})
</script>

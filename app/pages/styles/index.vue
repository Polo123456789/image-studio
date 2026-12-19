<template>
  <div class="px-6 py-8 sm:px-8 sm:py-10 lg:px-12 lg:py-12">
    <div class="mx-auto max-w-7xl">
      <!-- Page header -->
      <header class="mb-10 flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p class="font-mono text-[10px] uppercase tracking-[0.3em] text-accent">Guias de estilo</p>
          <h1 class="mt-3 font-display text-3xl text-text">Biblioteca de guias</h1>
          <p class="mt-2 max-w-2xl text-sm leading-6 text-text-muted">
            Documentos markdown reutilizables para direccion visual. Cada guia puede ser global o estar asociada a una marca.
          </p>
        </div>

        <div class="flex flex-wrap items-center gap-2">
          <span class="rounded-lg border border-border bg-surface px-3 py-1.5 text-xs tabular-nums text-text-muted">
            {{ guides.length }} {{ guides.length === 1 ? 'guia' : 'guias' }}
          </span>
          <span class="rounded-lg border border-border bg-surface px-3 py-1.5 text-xs tabular-nums text-text-muted">
            {{ globalGuidesCount }} globales
          </span>
          <span class="rounded-lg border border-border bg-surface px-3 py-1.5 text-xs tabular-nums text-text-muted">
            {{ brandGuidesCount }} de marca
          </span>
        </div>
      </header>

      <NuxtLink to="/styles/reverse-engineer" class="mb-5 flex min-h-12 items-center justify-center rounded-xl border border-accent/30 px-4 text-sm text-accent xl:hidden">Crear guía desde imágenes →</NuxtLink>
      <!-- Loading state -->
      <div v-if="pending" class="rounded-2xl border border-border bg-surface px-6 py-12 text-center text-sm text-text-muted">
        Cargando guias de estilo...
      </div>

      <!-- Main layout -->
      <div v-else class="space-y-6">
        <!-- Reverse engineering CTA banner -->
        <section class="hidden overflow-hidden rounded-2xl border border-accent/20 xl:block bg-gradient-to-r from-accent/[0.06] to-transparent shadow-sm">
          <div class="flex flex-col gap-5 px-6 py-6 lg:flex-row lg:items-center lg:justify-between">
            <div class="flex items-start gap-4">
              <div class="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-accent/12">
                <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" class="text-accent"><path d="M14.5 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V7.5L14.5 2z" /><polyline points="14 2 14 8 20 8" /><path d="M12 18v-6" /><path d="M9 15l3-3 3 3" /></svg>
              </div>
              <div>
                <h2 class="text-base font-medium text-text">Reconstruir una guia desde referencias</h2>
                <p class="mt-1.5 max-w-xl text-sm leading-6 text-text-muted">
                  Sube posts o anuncios temporales de una marca, deja que Gemini Flash sintetice el patron visual
                  y guarda el resultado en la biblioteca solo si vale la pena.
                </p>
              </div>
            </div>

            <NuxtLink
              to="/styles/reverse-engineer"
              class="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg bg-accent px-5 py-2.5 text-sm font-medium text-bg transition hover:opacity-90"
            >
              Abrir ingenieria inversa
              <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6" /></svg>
            </NuxtLink>
          </div>
        </section>

        <!-- Content grid: list + editor -->
        <div class="grid gap-6 xl:grid-cols-[360px_minmax(0,1fr)]">
          <!-- ─── List panel ─────────────────────────────────────────── -->
          <CatalogListPanel
            v-model:search="listSearch"
            kind="guide"
            :items="guides"
            :selected-id="selectedGuideId"
            :mobile-editor="mobileEditor"
            :matches="(item, term) => item.name.toLowerCase().includes(term) || !!item.brandName?.toLowerCase().includes(term)"
            @create="startCreate"
            @select="selectGuide"
          >
            <template #default="{ item: guide }">
              <div class="flex items-center gap-2">
                <p class="min-w-0 flex-1 truncate text-sm text-text">{{ guide.name }}</p>
                <span
                  class="shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium"
                  :class="guide.brandId
                    ? 'bg-accent/12 text-accent'
                    : 'bg-surface-2 text-text-muted'"
                >
                  {{ guide.brandId ? (guide.brandName ?? 'Marca') : 'Global' }}
                </span>
              </div>
              <p class="mt-2 line-clamp-2 whitespace-pre-wrap text-xs leading-4 text-text-muted">
                {{ guide.content }}
              </p>
            </template>
            <template #empty>
              <div class="flex flex-col items-center gap-4 px-6 py-14 text-center">
                  <div class="flex h-12 w-12 items-center justify-center rounded-2xl bg-surface-2">
                    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" class="text-text-muted"><path d="M14.5 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V7.5L14.5 2z" /><polyline points="14 2 14 8 20 8" /><line x1="16" y1="13" x2="8" y2="13" /><line x1="16" y1="17" x2="8" y2="17" /><polyline points="10 9 9 9 8 9" /></svg>
                  </div>
                  <div>
                    <p class="text-sm text-text">Biblioteca vacia</p>
                    <p class="mt-1.5 text-xs leading-5 text-text-muted">
                      Crea la primera guia para reutilizarla en el estudio.
                    </p>
                  </div>
                </div>
            </template>
          </CatalogListPanel>

          <!-- ─── Editor panel ───────────────────────────────────────── -->
          <CatalogEditorPanel
            :brand="false"
            v-model:mobile-editor="mobileEditor"
            v-model:selection="brandSelection"
            :form="form"
            :options="brandOptions"
            :is-editing="isEditing"
            :saving="saving"
            :can-save="canSave"
            :feedback="feedback"
            :feedback-class="feedbackClass"
            @save="saveGuide"
            @remove="removeGuide"
            @reset="resetForm"
          >
          </CatalogEditorPanel>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { createCatalogEditorActions, createCatalogSelection } from '~/utils/catalog-editor-actions'
import type { BrandOption } from '../../../shared/types/brands'
import type { StyleGuidePayload, StyleGuideRecord, StyleGuidesResponse } from '../../../shared/types/style-guides'

import CatalogListPanel from '~/components/base/CatalogListPanel.vue'
import CatalogEditorPanel from '~/components/base/CatalogEditorPanel.vue'
import { getRequestErrorMessage } from '~/utils/http-errors'

const { data, pending } = await useFetch<StyleGuidesResponse>('/api/style-guides')

const mobileEditor = ref(false)
const form = reactive({
  name: '',
  content: ''
})

const selectedGuideId = ref<number | null>(null)
const creatingGuide = ref(false)
const brandSelection = ref('')
const saving = ref(false)
const feedback = ref('')
const feedbackTone = ref<'success' | 'error'>('success')
const listSearch = ref('')

const guides = computed(() => data.value?.guides ?? [])
const brandOptions = computed<BrandOption[]>(() => data.value?.brands ?? [])
const selectedGuide = computed(() => guides.value.find((guide) => guide.id === selectedGuideId.value) ?? null)
const isEditing = computed(() => selectedGuide.value !== null && !creatingGuide.value)
const globalGuidesCount = computed(() => guides.value.filter((guide) => guide.brandId === null).length)
const brandGuidesCount = computed(() => guides.value.filter((guide) => guide.brandId !== null).length)

const canSave = computed(() => Boolean(form.name.trim() && form.content.trim()))
const feedbackClass = computed(() => feedbackTone.value === 'success' ? 'text-accent' : 'text-danger')

const { hydrateForm, select: selectGuide, startCreate, resetForm, reconcile } = createCatalogSelection(
  () => data.value?.guides,
  { selectedId: selectedGuideId, creating: creatingGuide, mobileEditor, feedback },
  guide => {
    form.name = guide?.name ?? ''
    form.content = guide?.content ?? ''
    brandSelection.value = String(guide?.brandId ?? '')
  }
)
watchEffect(reconcile)

function getPayload(): StyleGuidePayload {
  return {
    name: form.name,
    content: form.content,
    brandId: brandSelection.value ? Number(brandSelection.value) : null
  }
}

function getErrorMessage(error: unknown) {
  return getRequestErrorMessage(error, 'No se pudo guardar la guia.')
}

const { save: saveGuide, remove: removeGuide } = createCatalogEditorActions('guide', {
  items: guides, selectedId: selectedGuideId, creating: creatingGuide,
  saving, feedback, feedbackTone, canSave, getPayload, hydrateForm, startCreate, getErrorMessage,
  write: next => {
    data.value = {
      guides: next,
      brands: brandOptions.value
    }
  }
}, $fetch, message => window.confirm(message))
</script>

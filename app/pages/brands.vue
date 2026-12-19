<template>
  <div class="px-6 py-8 sm:px-8 sm:py-10 lg:px-12 lg:py-12">
    <div class="mx-auto max-w-7xl">
      <!-- Header -->
      <header class="mb-10">
        <p class="font-mono text-[10px] uppercase tracking-[0.3em] text-accent">Marcas</p>
        <h1 class="mt-3 font-display text-3xl text-text">Gestion de marcas</h1>
        <p class="mt-3 max-w-2xl text-sm leading-6 text-text-muted">
          Define marcas como contexto reutilizable, con una guia por defecto
          y recursos propios que luego se priorizan en el studio.
        </p>

        <!-- Stats -->
        <div class="mt-5 flex flex-wrap items-center gap-3">
          <div class="flex items-center gap-2 rounded-lg border border-border bg-surface px-4 py-2">
            <span class="font-mono text-lg text-text">{{ brands.length }}</span>
            <span class="text-xs text-text-muted">{{ brands.length === 1 ? 'marca' : 'marcas' }}</span>
          </div>
          <div class="flex items-center gap-2 rounded-lg border border-border bg-surface px-4 py-2">
            <span class="font-mono text-lg text-text">{{ brandsWithDefaultGuide }}</span>
            <span class="text-xs text-text-muted">con guia</span>
          </div>
          <div class="flex items-center gap-2 rounded-lg border border-border bg-surface px-4 py-2">
            <span class="font-mono text-lg text-text">{{ totalAssets }}</span>
            <span class="text-xs text-text-muted">assets propios</span>
          </div>
          <div class="flex items-center gap-2 rounded-lg border border-border bg-surface px-4 py-2">
            <span class="font-mono text-lg text-text">{{ totalGuides }}</span>
            <span class="text-xs text-text-muted">guias propias</span>
          </div>
        </div>
      </header>

      <!-- Loading -->
      <div v-if="pending" class="rounded-xl border border-border bg-surface px-6 py-16 text-center text-sm text-text-muted">
        Cargando marcas...
      </div>

      <!-- Main layout -->
      <div v-else class="grid gap-6 xl:grid-cols-[360px_minmax(0,1fr)]">
        <!-- List panel -->
        <CatalogListPanel
          v-model:search="listSearch"
          kind="brand"
          :items="brands"
          :selected-id="selectedBrandId"
          :mobile-editor="mobileEditor"
          :matches="(item, term) => [item.name, item.description || '', item.defaultStyleGuideName || ''].join(' ').toLowerCase().includes(term)"
          @create="startCreate"
          @select="selectBrand"
        >
          <template #default="{ item: brand }">
            <div class="flex items-start gap-3">
              <!-- Brand initial -->
              <span
                class="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-xs font-medium"
                :class="selectedBrandId === brand.id
                  ? 'bg-accent/20 text-accent'
                  : 'bg-surface-2 text-text-muted'"
              >
                {{ brand.name.charAt(0).toUpperCase() }}
              </span>

              <div class="min-w-0 flex-1">
                <div class="flex items-center justify-between gap-2">
                  <p class="truncate text-sm text-text">{{ brand.name }}</p>
                  <span class="shrink-0 font-mono text-[10px] text-text-muted">
                    {{ brand.assetCount }}A &middot; {{ brand.styleGuideCount }}G
                  </span>
                </div>

                <p class="mt-0.5 text-xs text-text-muted">
                  <span v-if="brand.defaultStyleGuideName" class="inline-flex items-center gap-1">
                    <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="text-accent"><polyline points="20 6 9 17 4 12" /></svg>
                    {{ brand.defaultStyleGuideName }}
                  </span>
                  <span v-else class="opacity-50">Sin guia por defecto</span>
                </p>

                <p v-if="brand.description" class="mt-1.5 line-clamp-2 text-xs leading-5 text-text-muted/70">
                  {{ brand.description }}
                </p>
              </div>
            </div>
          </template>
          <template #empty>
            <div class="flex flex-col items-center gap-3 px-6 py-12 text-center">
              <div class="flex h-10 w-10 items-center justify-center rounded-full border border-border bg-surface-2">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" class="text-text-muted"><path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6" /><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18" /><path d="M4 22h16" /><path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22" /><path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22" /><path d="M18 2H6v7a6 6 0 0 0 12 0V2Z" /></svg>
              </div>
              <div>
                <p class="text-sm text-text">Todavia no hay marcas</p>
                <p class="mt-1 text-xs leading-4 text-text-muted">
                  Crea la primera marca para reutilizar su contexto en el studio.
                </p>
              </div>
            </div>
          </template>
        </CatalogListPanel>

        <!-- Editor panel -->
        <CatalogEditorPanel
            :brand="true"
            v-model:mobile-editor="mobileEditor"
            v-model:selection="defaultStyleGuideSelection"
            :form="form"
            :options="availableDefaultGuides"
            :is-editing="isEditing"
            :saving="saving"
            :can-save="canSave"
            :feedback="feedback"
            :feedback-class="feedbackClass"
            @save="saveBrand"
            @remove="removeBrand"
            @reset="resetForm"
          >
            <!-- Visible resources summary -->
            <div class="grid gap-4 md:grid-cols-2">
              <div class="rounded-xl border border-border bg-surface-2/40 p-4">
                <div class="flex items-center gap-2">
                  <div class="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-surface-2 text-text-muted">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V7.5L14.5 2z" /><polyline points="14 2 14 8 20 8" /></svg>
                  </div>
                  <p class="text-xs font-medium text-text">Guias visibles</p>
                  <span class="ml-auto font-mono text-xs text-accent">{{ availableDefaultGuides.length }}</span>
                </div>
                <p class="mt-2 text-xs leading-5 text-text-muted">
                  {{ visibleGuidesSummary }}
                </p>
              </div>

              <div class="rounded-xl border border-border bg-surface-2/40 p-4">
                <div class="flex items-center gap-2">
                  <div class="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-surface-2 text-text-muted">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" /><polyline points="3.29 7 12 12 20.71 7" /><line x1="12" y1="22" x2="12" y2="12" /></svg>
                  </div>
                  <p class="text-xs font-medium text-text">Assets visibles</p>
                  <span class="ml-auto font-mono text-xs text-accent">{{ visibleAssetsCount }}</span>
                </div>
                <p class="mt-2 text-xs leading-5 text-text-muted">
                  {{ visibleAssetsSummary }}
                </p>
              </div>
            </div>

          </CatalogEditorPanel>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { createCatalogEditorActions, createCatalogSelection } from '~/utils/catalog-editor-actions'
import type { AssetRecord, AssetsResponse } from '../../shared/types/assets'
import type { BrandPayload, BrandRecord, BrandsResponse } from '../../shared/types/brands'
import type { StyleGuideRecord, StyleGuidesResponse } from '../../shared/types/style-guides'

import CatalogListPanel from '~/components/base/CatalogListPanel.vue'
import CatalogEditorPanel from '~/components/base/CatalogEditorPanel.vue'
import { getRequestErrorMessage } from '~/utils/http-errors'

const { data, pending } = await useFetch<BrandsResponse>('/api/brands')
const { data: styleGuideData } = await useFetch<StyleGuidesResponse>('/api/style-guides')
const { data: assetData } = await useFetch<AssetsResponse>('/api/assets')

const mobileEditor = ref(false)
const form = reactive({
  name: '',
  description: ''
})

const selectedBrandId = ref<number | null>(null)
const creatingBrand = ref(false)
const defaultStyleGuideSelection = ref('')
const saving = ref(false)
const feedback = ref('')
const feedbackTone = ref<'success' | 'error'>('success')
const listSearch = ref('')

const brands = computed(() => data.value?.brands ?? [])
const guides = computed<StyleGuideRecord[]>(() => styleGuideData.value?.guides ?? [])
const assets = computed<AssetRecord[]>(() => assetData.value?.assets ?? [])
const selectedBrand = computed(() => brands.value.find((brand) => brand.id === selectedBrandId.value) ?? null)
const isEditing = computed(() => selectedBrand.value !== null && !creatingBrand.value)
const canSave = computed(() => Boolean(form.name.trim()))
const feedbackClass = computed(() => feedbackTone.value === 'success' ? 'text-accent' : 'text-danger')
const brandsWithDefaultGuide = computed(() => brands.value.filter((brand) => brand.defaultStyleGuideId !== null).length)
const totalAssets = computed(() => brands.value.reduce((sum, brand) => sum + brand.assetCount, 0))
const totalGuides = computed(() => brands.value.reduce((sum, brand) => sum + brand.styleGuideCount, 0))

const availableDefaultGuides = computed(() =>
  guides.value.filter(guide => guide.brandId === null || guide.brandId === selectedBrandId.value)
)

const visibleGuidesSummary = computed(() => {
  return selectedBrandId.value === null
    ? 'Guias globales disponibles al crear la marca. Despues podras agregar guias propias y seguir reutilizando las globales.'
    : 'Guias visibles entre globales y propias. La guia asignada se aplica por defecto cuando esta marca se selecciona en el studio.'
})

const visibleAssetsCount = computed(() => {
  return selectedBrandId.value === null
    ? assets.value.filter((asset) => asset.brandId === null).length
    : assets.value.filter((asset) => asset.brandId === null || asset.brandId === selectedBrandId.value).length
})

const visibleAssetsSummary = computed(() => {
  return selectedBrandId.value === null
    ? 'Assets globales reutilizables. Los assets propios se suman una vez creada la marca.'
    : 'Assets visibles entre globales y propios. En el studio, los assets de esta marca salen primero al abrir el selector.'
})

watch(availableDefaultGuides, (nextGuides) => {
  if (!defaultStyleGuideSelection.value) {
    return
  }

  if (!nextGuides.some((guide) => String(guide.id) === defaultStyleGuideSelection.value)) {
    defaultStyleGuideSelection.value = ''
  }
})

const { hydrateForm, select: selectBrand, startCreate, resetForm, reconcile } = createCatalogSelection(
  () => data.value?.brands,
  { selectedId: selectedBrandId, creating: creatingBrand, mobileEditor, feedback },
  brand => {
    form.name = brand?.name ?? ''
    form.description = brand?.description || ''
    defaultStyleGuideSelection.value = String(brand?.defaultStyleGuideId ?? '')
  }
)
watchEffect(reconcile)

function getPayload(): BrandPayload {
  return {
    name: form.name,
    description: form.description,
    defaultStyleGuideId: defaultStyleGuideSelection.value ? Number(defaultStyleGuideSelection.value) : null
  }
}

function getErrorMessage(error: unknown) {
  return getRequestErrorMessage(error, 'No se pudo guardar la marca.')
}

const { save: saveBrand, remove: removeBrand } = createCatalogEditorActions('brand', {
  items: brands, selectedId: selectedBrandId, creating: creatingBrand,
  saving, feedback, feedbackTone, canSave, getPayload, hydrateForm, startCreate, getErrorMessage,
  write: next => {
    data.value = {
      brands: next
    }
  }
}, $fetch, message => window.confirm(message))
</script>

<template>
  <div class="px-6 py-8 sm:px-8 sm:py-10 lg:px-12 lg:py-12">
    <div class="mx-auto max-w-7xl">
      <NuxtLink
        to="/styles"
        class="mb-6 inline-flex items-center gap-1.5 text-xs text-text-muted transition hover:text-text"
      >
        <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6" /></svg>
        Volver a guias
      </NuxtLink>

      <header class="mb-10 flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p class="font-mono text-[10px] uppercase tracking-[0.3em] text-accent">Guias de estilo</p>
          <h1 class="mt-3 font-display text-3xl text-text">Ingenieria inversa</h1>
          <p class="mt-3 max-w-3xl text-sm leading-6 text-text-muted">
            Sube varios posts o anuncios de una marca, agrega contexto si hace falta y Gemini Flash
            devolvera una guia de estilo tecnica lista para reutilizar o guardar.
          </p>
        </div>

        <div class="flex flex-wrap items-center gap-2">
          <span class="flex items-center gap-1.5 rounded-lg border border-border bg-surface px-3 py-1.5 text-xs text-text-muted">
            <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10" /><polyline points="12 6 12 12 16 14" /></svg>
            Analisis efimero
          </span>
          <span class="flex items-center gap-1.5 rounded-lg border border-border bg-surface px-3 py-1.5 text-xs tabular-nums text-text-muted">
            <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2" ry="2" /><circle cx="8.5" cy="8.5" r="1.5" /><polyline points="21 15 16 10 5 21" /></svg>
            Hasta {{ session.maxFiles }} imagenes
          </span>
        </div>
      </header>

      <nav aria-label="Pasos del análisis" class="mb-5 flex gap-2 xl:hidden">
        <button type="button" class="flex-1 rounded-lg border border-border px-3" :aria-pressed="!showResult" @click="showResult = false">1. Referencias</button>
        <button type="button" class="flex-1 rounded-lg border border-border px-3 disabled:opacity-40" :disabled="!session.generatedContent && !session.isGenerating" :aria-pressed="showResult" @click="showResult = true">2. Resultado</button>
      </nav>
      <div v-if="showResult && session.generationFeedback && session.generationFeedbackTone === 'error'" role="alert" class="mb-4 break-words rounded-xl border border-danger/40 bg-danger/10 px-4 py-3 text-sm text-danger xl:hidden">
        <p>{{ session.generationFeedback }}</p>
        <button type="button" class="mt-3 rounded-lg border border-danger/40 px-3" @click="showResult = false">Volver a referencias</button>
      </div>
      <div class="grid gap-6 xl:grid-cols-[minmax(0,420px)_minmax(0,1fr)]">
        <ReverseEngineerInputPanel
          :class="showResult ? 'hidden xl:block' : ''"
          :session="session"
        />

        <ReverseEngineerOutputPanel
          :class="showResult ? '' : 'hidden xl:block'"
          :session="session"
        />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
const showResult = ref(false)
import ReverseEngineerInputPanel from '~/components/styles/ReverseEngineerInputPanel.vue'
import ReverseEngineerOutputPanel from '~/components/styles/ReverseEngineerOutputPanel.vue'

const session = reactive(useReverseEngineerStyleGuide())
watch(() => session.generatedContent, content => { if (content) showResult.value = true })
</script>

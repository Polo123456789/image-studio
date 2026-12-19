<template>
  <AppModal :open="Boolean(session.promptModalConceptId)" label="Editar prompt" @close="session.closePromptModal()">
      <div class="flex shrink-0 items-start justify-between gap-4 border-b border-border px-6 py-5">
        <div>
          <p class="font-mono text-[10px] uppercase tracking-[0.25em] text-accent">Editor de prompt</p>
          <h2 class="mt-2 text-lg font-medium text-text">
            {{ session.promptModalConcept?.title }} &middot; {{ session.promptModalConcept?.selectedRatio }}
          </h2>
          <p class="mt-2 text-sm leading-6 text-text-muted">
            {{ session.promptModalDescription }}
          </p>
        </div>

        <button
          type="button"
          aria-label="Cerrar editor de prompt"
          class="rounded border border-border p-1.5 text-text-muted transition hover:border-text-muted hover:text-text"
          @click="session.closePromptModal()"
        >
          <svg aria-hidden="true" class="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2"><path stroke-linecap="round" stroke-linejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
        </button>
      </div>

      <div class="min-h-0 flex-1 overflow-y-auto px-6 py-5">
        <AppTextarea
          v-model="session.modalPromptDraft"
          :rows="18"
          :disabled="!session.promptModalFormat"
          placeholder="Describe composicion, texto, tono y montaje."
        />
      </div>

      <div class="mobile-safe-footer flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-border px-6 py-4">
        <button
          type="button"
          class="text-xs text-text-muted transition hover:text-text disabled:opacity-40"
          :disabled="!session.promptModalConcept"
          @click="session.resetPrompt(session.promptModalConceptId || '')"
        >
          Restaurar original
        </button>

        <div class="flex gap-3">
          <button
            type="button"
            class="rounded-lg border border-border px-4 py-2 text-sm text-text-muted transition hover:border-text-muted hover:text-text"
            @click="session.closePromptModal()"
          >
            Cancelar
          </button>

          <AppButton
            type="button"
            :disabled="!session.promptModalFormat"
            @click="session.savePromptModal()"
          >
            Guardar prompt
          </AppButton>
        </div>
      </div>
  </AppModal>
</template>

<script setup lang="ts">
import AppModal from '~/components/base/AppModal.vue'
import type { StudioEditorSession } from '~/composables/useStudioConceptEditor'

import AppButton from '~/components/base/AppButton.vue'
import AppTextarea from '~/components/base/AppTextarea.vue'

defineProps<{ session: StudioEditorSession }>()
</script>

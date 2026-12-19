<template>
  <form class="space-y-12" @submit.prevent="submit">
    <nav aria-label="Secciones del brief" class="grid grid-cols-3 gap-2 lg:hidden">
      <button v-for="(label, index) in ['1. Brief', '2. Referencias', '3. Salida']" :key="label" type="button" :disabled="busy" :aria-current="briefStep === index + 1 ? 'step' : undefined" class="rounded-lg border px-2 text-xs" :class="briefStep === index + 1 ? 'border-accent bg-accent/10 text-accent' : 'border-border text-text-muted'" @click="briefStep = index + 1">{{ label }}</button>
    </nav>
    <div class="space-y-8 lg:space-y-12" :class="briefStep === 1 ? '' : 'hidden lg:block'">
      <slot name="mode" />
      <StudioBriefIdentityFields
        v-model:selected-brand-id="fields.selectedBrandId"
        :form="fields.form"
        :brand-options="fields.brandOptions"
        :goals="studioGoals"
      />
      <StudioBriefContentFields
        v-model:selected-media="fields.selectedMedia"
        :form="fields.form"
        :media-channels="studioMediaChannels"
        :plain-brief-description="plainBriefDescription"
      />
    </div>
    <div :class="briefStep === 2 ? '' : 'hidden lg:block'">
      <div class="grid gap-8 sm:grid-cols-2">
        <StudioStyleGuideSection
          v-model:selected-guide-id="fields.selectedStyleGuideId"
          v-model:notes="fields.form.styleGuideNotes"
          :guides="fields.availableStyleGuides"
          :brand-name="fields.selectedBrandName"
        />

        <div class="space-y-8">
          <StudioCreativeStyleSection
            v-model:selected-style-id="fields.form.creativeStyleId"
            :styles="fields.styles"
            :selected-guide-id="fields.selectedStyleGuideId"
          />

          <StudioAssetSection
            v-model:selected-asset-ids="fields.selectedAssetIds"
            :assets="fields.assets"
            :brands="fields.brandOptions"
            :brand-name="fields.selectedBrandName"
            @assets-uploaded="$emit('assetsUploaded')"
          />
        </div>
      </div>
    </div>
    <div class="space-y-8" :class="briefStep === 3 ? '' : 'hidden lg:block'">
      <StudioBriefOutputFields v-model:selected-ratios="fields.selectedRatios" :form="fields.form" />
      <div class="border-t border-border pt-8">
        <p class="text-sm leading-6 text-text-muted">{{ summaryText }}</p>
        <div class="mt-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <slot name="actions" />
        </div>
        <slot name="progress" />
      </div>
    </div>
    <slot name="draft" />
    <div class="mobile-actions flex flex-wrap items-center justify-between gap-3 lg:hidden">
      <button type="button" class="rounded-lg border border-border px-3 text-sm disabled:opacity-40" :disabled="briefStep === 1 || busy" @click="briefStep--">← Anterior</button>
      <button v-if="briefStep < 3" type="button" class="rounded-lg bg-accent px-4 text-sm text-bg" @click="briefStep++">Continuar →</button>
    </div>
  </form>
</template>

<script setup lang="ts">
import type { StudioBriefFields } from '../../composables/useStudioBriefForm'
import { studioGoals, studioMediaChannels } from '../../utils/studio-brief'

defineProps<{ fields: StudioBriefFields, busy: boolean, plainBriefDescription: string, summaryText: string }>()
const emit = defineEmits<{ assetsUploaded: [], finish: [] }>()
const briefStep = defineModel<number>('step', { required: true })

function submit() {
  if (window.matchMedia('(max-width: 1023px)').matches && briefStep.value < 3) {
    briefStep.value++
    return
  }
  emit('finish')
}
</script>

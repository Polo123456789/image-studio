<template>
  <div class="grid gap-8 sm:grid-cols-3">
    <StudioFieldSection title="Formatos">
      <StudioChipMultiSelect v-model="selectedRatios" :options="studioAspectRatios" />
    </StudioFieldSection>

    <StudioFieldSection title="Resolucion final">
      <AppSelect v-model="form.resolution">
        <option v-for="resolution in studioResolutions" :key="resolution" :value="resolution">
          {{ resolution }}
        </option>
      </AppSelect>
      <p v-if="form.resolution.includes('4K')" class="mt-2 text-xs leading-5 text-text-muted">
        Primero se generan previews en 1K. Aprueba cada formato para generar su final 4K.
      </p>
    </StudioFieldSection>

    <StudioFieldSection title="Conceptos a proponer">
      <AppSelect v-model="form.conceptCount">
        <option v-for="count in studioConceptCounts" :key="count" :value="count">
          {{ count }} conceptos
        </option>
      </AppSelect>
    </StudioFieldSection>
  </div>
</template>

<script setup lang="ts">
import type { StudioBriefFormState } from '../../utils/studio-brief'
import { studioAspectRatios, studioResolutions, studioConceptCounts } from '../../utils/studio-brief'
import AppSelect from '../base/AppSelect.vue'
import StudioChipMultiSelect from './StudioChipMultiSelect.vue'
import StudioFieldSection from './StudioFieldSection.vue'

defineProps<{ form: StudioBriefFormState }>()
const selectedRatios = defineModel<string[]>('selectedRatios', { required: true })
</script>

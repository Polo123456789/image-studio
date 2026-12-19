<template>
  <StudioFieldSection
    title="Marca"
    hint="Opcional"
    description="Si eliges una marca, su contexto guiara el estudio."
  >
    <AppSelect v-model="selectedBrandId">
      <option value="">Sin marca asociada</option>
      <option v-for="brand in brandOptions" :key="brand.id" :value="String(brand.id)">
        {{ brand.name }}
      </option>
    </AppSelect>
  </StudioFieldSection>

  <StudioFieldSection
    title="Nombre del proyecto"
    description="Se usara para identificar el trabajo y crear la carpeta de imagenes."
  >
    <AppInput
      v-model="form.projectName"
      type="text"
      placeholder="Ej. Lanzamiento verano - bebida energetica"
    />
  </StudioFieldSection>

  <StudioFieldSection
    title="Objetivo principal"
    description="Define una meta clara: vender, captar leads, destacar producto o reforzar marca."
  >
    <AppSelect v-model="form.goal">
      <option value="">Seleccionar objetivo</option>
      <option v-for="goal in goals" :key="goal" :value="goal">
        {{ goal }}
      </option>
    </AppSelect>
  </StudioFieldSection>
</template>

<script setup lang="ts">
import type { BrandOption } from '../../../shared/types/brands'
import type { StudioBriefFormState } from '../../utils/studio-brief'
import AppInput from '../base/AppInput.vue'
import AppSelect from '../base/AppSelect.vue'
import StudioFieldSection from './StudioFieldSection.vue'

defineProps<{
  form: StudioBriefFormState
  brandOptions: BrandOption[]
  goals: string[]
}>()
const selectedBrandId = defineModel<string>('selectedBrandId', { required: true })
</script>

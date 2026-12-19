<template>
  <template v-if="form.briefMode === 'guided'">
    <StudioFieldSection
      title="Que queremos que la audiencia piense o haga"
      description="Define la accion o cambio de percepcion esperado en quien vea el anuncio."
    >
      <AppTextarea
        v-model="form.audienceAction"
        :rows="4"
        placeholder="Ej. Que perciban el producto como la opcion premium mas limpia para su rutina diaria."
      />
    </StudioFieldSection>

    <StudioFieldSection
      title="Mensaje clave"
      description="Claro, util para vender y consistente con el tono visual que generaremos."
    >
      <AppTextarea
        v-model="form.keyMessage"
        :rows="4"
        placeholder="Ej. Energia limpia que se nota, sin sacrificar sabor ni sofisticacion."
      />
    </StudioFieldSection>
  </template>

  <StudioFieldSection
    v-else
    title="Brief"
    :description="plainBriefDescription"
  >
    <AppTextarea
      v-model="form.plainBrief"
      :rows="9"
      placeholder="Ej. Campana para lanzar una bebida energetica premium. Publico: profesionales jovenes. Queremos comunicar energia limpia, sabor sofisticado y practicidad para oficina..."
    />
  </StudioFieldSection>

  <StudioFieldSection
    title="Medio de difusion"
    description="Selecciona todos los canales donde se usaran estas imagenes."
  >
    <StudioChipMultiSelect v-model="selectedMedia" :options="mediaChannels" />
  </StudioFieldSection>

  <StudioFieldSection
    v-if="form.briefMode === 'guided'"
    title="Contexto adicional"
    hint="Opcional"
    description="Detalles del producto, promociones, tono, competidores o cualquier referencia relevante."
  >
    <AppTextarea
      v-model="form.additionalContext"
      :rows="5"
      placeholder="Ej. Producto pensado para oficina, promocion 2x1 durante el primer mes, evitar lenguaje agresivo."
    />
  </StudioFieldSection>
</template>

<script setup lang="ts">
import type { StudioBriefFormState } from '../../utils/studio-brief'
import AppTextarea from '../base/AppTextarea.vue'
import StudioFieldSection from './StudioFieldSection.vue'
import StudioChipMultiSelect from './StudioChipMultiSelect.vue'

defineProps<{
  form: StudioBriefFormState
  mediaChannels: string[]
  plainBriefDescription: string
}>()
const selectedMedia = defineModel<string[]>('selectedMedia', { required: true })
</script>

<template>
  <form class="space-y-12" @submit.prevent="submit">
    <nav aria-label="Secciones del brief" class="grid grid-cols-3 gap-2 lg:hidden">
      <button v-for="(label, index) in ['1. Brief', '2. Referencias', '3. Salida']" :key="label" type="button" :disabled="busy" :aria-current="briefStep === index + 1 ? 'step' : undefined" class="rounded-lg border px-2 text-xs" :class="briefStep === index + 1 ? 'border-accent bg-accent/10 text-accent' : 'border-border text-text-muted'" @click="briefStep = index + 1">{{ label }}</button>
    </nav>
    <div class="space-y-8 lg:space-y-12" :class="briefStep === 1 ? '' : 'hidden lg:block'">
      <slot name="mode" />
      <StudioFieldSection
        title="Marca"
        hint="Opcional"
        description="Si eliges una marca, su contexto guiara el estudio."
      >
        <AppSelect v-model="fields.selectedBrandId">
          <option value="">Sin marca asociada</option>
          <option v-for="brand in fields.brandOptions" :key="brand.id" :value="String(brand.id)">
            {{ brand.name }}
          </option>
        </AppSelect>
      </StudioFieldSection>

      <StudioFieldSection
        title="Nombre del proyecto"
        description="Se usara para identificar el trabajo y crear la carpeta de imagenes."
      >
        <AppInput
          v-model="fields.form.projectName"
          type="text"
          placeholder="Ej. Lanzamiento verano - bebida energetica"
        />
      </StudioFieldSection>

      <StudioFieldSection
        title="Objetivo principal"
        description="Define una meta clara: vender, captar leads, destacar producto o reforzar marca."
      >
        <AppSelect v-model="fields.form.goal">
          <option value="">Seleccionar objetivo</option>
          <option v-for="goal in studioGoals" :key="goal" :value="goal">
            {{ goal }}
          </option>
        </AppSelect>
      </StudioFieldSection>
      <template v-if="fields.form.briefMode === 'guided'">
        <StudioFieldSection
          title="Que queremos que la audiencia piense o haga"
          description="Define la accion o cambio de percepcion esperado en quien vea el anuncio."
        >
          <AppTextarea
            v-model="fields.form.audienceAction"
            :rows="4"
            placeholder="Ej. Que perciban el producto como la opcion premium mas limpia para su rutina diaria."
          />
        </StudioFieldSection>

        <StudioFieldSection
          title="Mensaje clave"
          description="Claro, util para vender y consistente con el tono visual que generaremos."
        >
          <AppTextarea
            v-model="fields.form.keyMessage"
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
          v-model="fields.form.plainBrief"
          :rows="9"
          placeholder="Ej. Campana para lanzar una bebida energetica premium. Publico: profesionales jovenes. Queremos comunicar energia limpia, sabor sofisticado y practicidad para oficina..."
        />
      </StudioFieldSection>

      <StudioFieldSection
        title="Medio de difusion"
        description="Selecciona todos los canales donde se usaran estas imagenes."
      >
        <StudioChipMultiSelect v-model="fields.selectedMedia" :options="studioMediaChannels" />
      </StudioFieldSection>

      <StudioFieldSection
        v-if="fields.form.briefMode === 'guided'"
        title="Contexto adicional"
        hint="Opcional"
        description="Detalles del producto, promociones, tono, competidores o cualquier referencia relevante."
      >
        <AppTextarea
          v-model="fields.form.additionalContext"
          :rows="5"
          placeholder="Ej. Producto pensado para oficina, promocion 2x1 durante el primer mes, evitar lenguaje agresivo."
        />
      </StudioFieldSection>
    </div>
    <div :class="briefStep === 2 ? '' : 'hidden lg:block'">
      <div class="grid gap-8 sm:grid-cols-2">
        <StudioStyleGuideSection
          v-model:selected-guide-id="fields.selectedStyleGuideId"
          v-model:notes="fields.form.styleGuideNotes"
          :guides="fields.guides"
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
      <div class="grid gap-8 sm:grid-cols-3">
        <StudioFieldSection title="Formatos">
          <StudioChipMultiSelect v-model="fields.selectedRatios" :options="studioAspectRatios" />
        </StudioFieldSection>

        <StudioFieldSection title="Resolucion final">
          <AppSelect v-model="fields.form.resolution">
            <option v-for="resolution in studioResolutions" :key="resolution" :value="resolution">
              {{ resolution }}
            </option>
          </AppSelect>
          <p v-if="fields.form.resolution.includes('4K')" class="mt-2 text-xs leading-5 text-text-muted">
            Primero se generan previews en 1K. Aprueba cada formato para generar su final 4K.
          </p>
        </StudioFieldSection>

        <StudioFieldSection title="Conceptos a proponer">
          <AppSelect v-model="fields.form.conceptCount">
            <option v-for="count in studioConceptCounts" :key="count" :value="count">
              {{ count }} conceptos
            </option>
          </AppSelect>
        </StudioFieldSection>
      </div>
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
import { studioResolutions } from '#shared/utils/studio-generation'
import AppInput from '../base/AppInput.vue'
import AppSelect from '../base/AppSelect.vue'
import AppTextarea from '../base/AppTextarea.vue'
import StudioFieldSection from './StudioFieldSection.vue'
import StudioChipMultiSelect from './StudioChipMultiSelect.vue'
import StudioAssetSection from './StudioAssetSection.vue'
import StudioStyleGuideSection from './StudioStyleGuideSection.vue'
import StudioCreativeStyleSection from './StudioCreativeStyleSection.vue'
import { studioGoals, studioMediaChannels, studioAspectRatios, studioConceptCounts } from '../../utils/studio-brief'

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

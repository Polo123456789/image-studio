<template>
  <section :class="['overflow-hidden border border-border bg-surface', brand ? 'rounded-xl' : 'rounded-2xl shadow-sm', mobileEditor ? '' : 'hidden xl:block']">
    <button type="button" class="m-4 rounded-lg border border-border px-4 py-2 text-sm text-text-muted xl:hidden" @click="mobileEditor = false">{{ brand ? '← Cambiar marca' : '← Cambiar guía' }}</button>
    <div :class="['border-b border-border', brand ? 'px-5 py-4' : 'px-6 py-5']">
      <div class="flex items-center justify-between gap-3">
        <div>
          <p class="font-mono text-[10px] uppercase tracking-[0.25em] text-accent">
            {{ isEditing ? 'Editando' : brand ? 'Nueva marca' : 'Nueva guia' }}
          </p>
          <h2 :class="['mt-1.5 text-text', brand ? 'text-lg' : 'text-xl']">
            {{ isEditing ? form.name || 'Sin nombre' : brand ? 'Crear marca' : 'Crear guia de estilo' }}
          </h2>
        </div>
        <div v-if="!brand && isEditing" class="flex items-center gap-2">
          <button
            type="button"
            class="rounded-lg border border-danger/30 px-3 py-1.5 text-xs text-danger transition hover:border-danger hover:bg-danger/8"
            :disabled="saving"
            @click="$emit('remove')"
          >
            Eliminar
          </button>
        </div>
        <button
          v-else-if="isEditing"
          type="button"
          class="rounded border border-danger/30 px-3 py-1.5 text-xs text-danger transition hover:border-danger hover:bg-danger/8"
          :disabled="saving"
          @click="$emit('remove')"
        >
          Eliminar
        </button>
      </div>
    </div>
    <form :class="['space-y-5', brand ? 'px-5 py-5' : 'px-6 py-6']" @submit.prevent="$emit('save')">
      <div :class="['grid gap-4', brand ? 'lg:grid-cols-[minmax(0,1fr)_260px]' : 'lg:grid-cols-[minmax(0,1fr)_200px]']">
        <label class="block text-xs font-medium text-text-muted">
          Nombre
          <AppInput
            v-model="form.name"
            class="mt-1.5"
            maxlength="120"
            :placeholder="brand ? 'Ej. Verda, Orbit, Casa Atlas' : 'Ej. Estilo editorial producto premium'"
          />
        </label>
        <label class="block text-xs font-medium text-text-muted">
          {{ brand ? 'Guia por defecto' : 'Alcance' }}
          <AppSelect v-model="selection" class="mt-1.5">
            <option value="">{{ brand ? 'Sin guia asignada' : 'Global' }}</option>
            <option v-for="option in options" :key="option.id" :value="String(option.id)">
              {{ option.name }}
            </option>
          </AppSelect>
        </label>
      </div>
      <label class="block text-xs font-medium text-text-muted">
        {{ brand ? 'Descripcion' : 'Contenido' }}
        <AppTextarea
          v-model="form[brand ? 'description' : 'content']"
          :class="brand ? 'mt-1.5' : 'mt-1.5 min-h-[320px] font-mono text-[13px] leading-6'"
          :rows="brand ? 5 : 16"
          :placeholder="brand ? 'Tono, territorio visual, productos o reglas que distinguen a esta marca.' : '# Direccion de arte\n\n- Paleta\n- Iluminacion\n- Restricciones\n- Composicion'"
        />
      </label>
      <slot />
      <div class="mobile-form-actions mobile-actions flex items-center justify-between gap-4 border-t border-border pt-5">
        <button
          type="button"
          class="text-xs text-text-muted transition hover:text-text"
          @click="$emit('reset')"
        >
          {{ isEditing ? 'Descartar cambios' : 'Limpiar' }}
        </button>
        <div class="flex items-center gap-3">
          <p v-if="feedback" class="text-xs" :class="feedbackClass">
            {{ feedback }}
          </p>
          <AppButton type="submit" :disabled="saving || !canSave">
            {{ saving ? 'Guardando...' : isEditing ? 'Guardar' : 'Crear' }}
          </AppButton>
        </div>
      </div>
    </form>
  </section>
</template>

<script setup lang="ts">
import AppButton from './AppButton.vue'
import AppInput from './AppInput.vue'
import AppSelect from './AppSelect.vue'
import AppTextarea from './AppTextarea.vue'

defineProps<{
  brand: boolean
  form: { name: string, description?: string, content?: string }
  options: { id: number, name: string }[]
  isEditing: boolean
  saving: boolean
  canSave: boolean
  feedback: string
  feedbackClass: string
}>()
const selection = defineModel<string>('selection', { required: true })
const mobileEditor = defineModel<boolean>('mobileEditor', { required: true })
defineEmits<{ save: [], remove: [], reset: [] }>()
</script>

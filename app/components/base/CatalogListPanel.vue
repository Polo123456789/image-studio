<script setup lang="ts" generic="T extends { id: number }">
import AppInput from './AppInput.vue'

const props = defineProps<{
  kind: 'brand' | 'guide' | 'style'
  items: T[]
  selectedId: number | null
  mobileEditor?: boolean
  matches: (item: T, term: string) => boolean
}>()
const emit = defineEmits<{ create: [], select: [id: number] }>()
const search = defineModel<string>('search', { required: true })
const filtered = computed(() => {
  const term = search.value.trim().toLowerCase()
  return term ? props.items.filter(item => props.matches(item, term)) : props.items
})
const guide = computed(() => props.kind === 'guide')
const creative = computed(() => props.kind === 'style')
</script>

<template>
  <section
    class="overflow-hidden border border-border"
    :class="[
      creative ? 'bg-surface-2/30' : 'flex flex-col bg-surface',
      guide ? 'rounded-2xl shadow-sm' : 'rounded-xl',
      mobileEditor && 'hidden xl:flex'
    ]"
  >
    <div class="border-b border-border" :class="guide ? 'px-5 py-4' : 'px-4 py-3'">
      <div class="flex items-center justify-between gap-3">
        <component :is="creative ? 'h4' : 'h2'" class="text-sm font-medium text-text">
          {{ creative ? 'Disponibles' : guide ? 'Guardadas' : 'Registradas' }}
        </component>
        <button
          type="button"
          class="flex items-center gap-1.5 border border-border px-2.5 py-1.5 text-xs text-text-muted transition hover:border-accent/40 hover:text-text"
          :class="guide ? 'rounded-lg' : 'rounded'"
          @click="emit('create')"
        >
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" /></svg>
          {{ creative ? 'Nuevo' : 'Nueva' }}
        </button>
      </div>
      <div v-if="items.length > 3" class="mt-3">
        <AppInput
          v-model="search"
          :placeholder="creative ? 'Filtrar por nombre...' : guide ? 'Filtrar por nombre o marca...' : 'Filtrar por nombre o guia...'"
          class="!py-2 !text-xs"
        />
      </div>
    </div>
    <div v-if="filtered.length" class="overflow-y-auto p-2" :class="creative ? 'max-h-[540px]' : 'max-h-[65vh] flex-1'">
      <button
        v-for="item in filtered"
        :key="item.id"
        type="button"
        class="mb-1.5 w-full border text-left transition last:mb-0"
        :class="[
          guide ? 'rounded-xl px-4 py-3.5' : creative ? 'rounded-lg px-3 py-3' : 'rounded-lg px-3.5 py-3',
          selectedId === item.id ? 'border-accent/40 bg-accent/8'
            : creative ? 'border-transparent hover:bg-surface-2' : 'border-transparent hover:bg-surface-2/70'
        ]"
        @click="emit('select', item.id)"
      >
        <slot :item="item" />
      </button>
    </div>
    <div v-else-if="search && (!guide || items.length)" class="text-center text-sm text-text-muted" :class="guide ? 'px-5 py-10' : 'px-4 py-8'">
      Sin resultados para "{{ search }}"
    </div>
    <slot v-else name="empty" />
  </section>
</template>

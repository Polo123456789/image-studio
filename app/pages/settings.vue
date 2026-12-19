<template>
  <div class="px-6 py-8 sm:px-8 sm:py-10 lg:px-12 lg:py-12">
    <div class="mx-auto max-w-4xl">
      <header class="mb-12 flex flex-col gap-5 border-b border-border pb-8 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p class="font-mono text-[10px] uppercase tracking-[0.3em] text-accent">Configuracion</p>
          <h2 class="mt-3 font-display text-3xl text-text">
            Proveedor y system prompts
          </h2>
          <p class="mt-3 max-w-2xl text-sm leading-6 text-text-muted">
            Define la llave de Gemini y los prompts base que moldean como el estudio propone conceptos, genera imagenes y reconstruye guias de estilo desde referencias.
          </p>
        </div>

        <div class="flex flex-wrap items-center gap-3">
          <span
            class="rounded-full px-3 py-1.5 text-xs font-medium"
            :class="settingsStateClass"
          >
            Gemini API key: {{ settingsStateLabel }}
          </span>
        </div>
      </header>

      <div v-if="pending" class="rounded-2xl border border-border bg-surface px-6 py-8 text-sm text-text-muted">
        Cargando configuracion...
      </div>

      <div v-else class="space-y-8">
        <nav aria-label="Secciones de configuración" class="lg:hidden">
          <button v-if="mobileSettingsSection !== 'index'" type="button" class="mb-4 rounded-lg border border-border px-4 text-sm text-text-muted" @click="mobileSettingsSection = 'index'">← Todas las secciones</button>
          <div v-else class="divide-y divide-border rounded-xl border border-border bg-surface">
            <button v-for="section in settingsSections" :key="section.key" type="button" class="flex w-full items-center justify-between px-4 py-4 text-left text-sm" @click="mobileSettingsSection = section.key">{{ section.label }} <span aria-hidden="true">→</span></button>
          </div>
        </nav>
        <section :class="mobileSettingsSection === 'geminiApiKey' ? '' : 'hidden lg:block'" class="overflow-hidden rounded-2xl border border-border bg-surface shadow-sm">
          <div class="border-b border-border px-6 py-5">
            <p class="font-mono text-[10px] uppercase tracking-[0.25em] text-accent">Proveedor</p>
            <h3 class="mt-2 text-xl text-text">Gemini</h3>
            <p class="mt-2 max-w-2xl text-sm leading-6 text-text-muted">
              La llave se guarda en la base local del estudio. Si quieres puedes reemplazarla en cualquier momento.
            </p>
          </div>

          <div class="px-6 py-6">
            <label class="block text-sm font-medium text-text">
              API key
            </label>
            <p class="mt-2 text-sm leading-6 text-text-muted">
              Formato esperado: clave de Gemini para llamadas server-side.
            </p>
            <AppInput
              v-model="form.geminiApiKey"
              class="mt-4"
              type="password"
              autocomplete="off"
              placeholder="Pega aqui tu Gemini API key"
            />
          </div>
        </section>

        <section v-for="section in promptSections" :key="section.key" :class="mobileSettingsSection === section.key ? '' : 'hidden lg:block'" class="overflow-hidden rounded-2xl border border-border bg-surface shadow-sm">
          <div class="border-b border-border px-6 py-5">
            <p class="font-mono text-[10px] uppercase tracking-[0.25em] text-accent">Prompt base</p>
            <h3 class="mt-2 text-xl text-text">
              {{ section.title }}
            </h3>
            <p class="mt-2 max-w-2xl text-sm leading-6 text-text-muted">
              {{ section.description }}
            </p>
          </div>
          <div class="px-6 py-6">
            <AppTextarea
              v-model="form[section.key]"
              :rows="section.rows"
              :placeholder="section.placeholder"
            ></AppTextarea>
          </div>
        </section>

        <CreativeStylesManager
          :class="mobileSettingsSection === 'creative' ? '' : 'hidden lg:block'"
          :model-value="creativeStylesData?.styles ?? []"
          @update:model-value="updateCreativeStyles"
        />

        <section :class="mobileSettingsSection === 'backup' ? '' : 'hidden lg:block'" class="overflow-hidden rounded-2xl border border-border bg-surface shadow-sm">
          <div class="border-b border-border px-6 py-5">
            <p class="font-mono text-[10px] uppercase tracking-[0.25em] text-accent">Respaldo</p>
            <h3 class="mt-2 text-xl text-text">Exportar e importar todo el estudio</h3>
            <p class="mt-2 max-w-2xl text-sm leading-6 text-text-muted">
              El backup incluye base local, assets, referencias, imagenes generadas y la Gemini API key. Importarlo reemplaza por completo el estado actual del estudio.
            </p>
          </div>

          <div class="space-y-5 px-6 py-6">
            <div class="flex flex-col gap-4 rounded-2xl border border-border bg-surface-2/60 px-5 py-5 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p class="text-sm text-text">Exportar respaldo completo</p>
                <p class="mt-1 text-sm leading-6 text-text-muted">
                  Descarga un ZIP con `local.db`, uploads y configuracion sensible para restaurarlo despues en esta misma app.
                </p>
              </div>

              <AppButton type="button" :disabled="exportingBackup || restoreStatus?.restoreInProgress" @click="exportBackup">
                {{ exportingBackup ? 'Preparando backup...' : 'Exportar backup' }}
              </AppButton>
            </div>

            <div class="rounded-2xl border border-danger/25 bg-danger/6 px-5 py-5">
              <div class="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <p class="text-sm text-danger">Importar backup y sobreescribir todo</p>
                  <p class="mt-1 text-sm leading-6 text-text-muted">
                    Esta accion destruye el estado actual y lo reemplaza por el del archivo importado. Antes de restaurar, el sistema crea un snapshot temporal para rollback si algo falla.
                  </p>
                </div>

                <span
                  class="rounded-full px-3 py-1.5 text-xs font-medium"
                  :class="restoreStatus?.restoreInProgress ? 'bg-danger/12 text-danger' : 'bg-surface-2 text-text-muted'"
                >
                  {{ restoreStatus?.restoreInProgress ? 'Restauracion en curso' : 'Sin restauracion activa' }}
                </span>
              </div>

              <div class="mt-5 flex flex-col gap-4 sm:flex-row sm:items-center">
                <label class="flex-1 cursor-pointer rounded-xl border border-border bg-surface px-4 py-3 transition focus-within:ring-2 focus-within:ring-accent hover:border-danger/35">
                  <span class="block text-sm text-text">Archivo de backup</span>
                  <span class="mt-1 block text-sm text-text-muted">
                    {{ selectedBackupFile?.name || 'Selecciona un archivo .zip exportado desde Image Studio' }}
                  </span>
                  <input class="sr-only" type="file" accept=".zip,application/zip" @change="onBackupFileSelected">
                </label>

                <button
                  type="button"
                  class="rounded border border-danger/35 px-4 py-2.5 text-sm text-danger transition hover:bg-danger/10 disabled:cursor-not-allowed disabled:opacity-50"
                  :disabled="!selectedBackupFile || restoringBackup || restoreStatus?.restoreInProgress"
                  @click="openRestoreModal"
                >
                  {{ restoringBackup ? 'Restaurando...' : 'Importar y sobreescribir' }}
                </button>
              </div>

              <p v-if="backupFeedback" class="mt-4 text-sm" :class="backupFeedbackClass">
                {{ backupFeedback }}
              </p>
            </div>
          </div>
        </section>

        <div :class="editableSettingsSection ? '' : 'hidden lg:flex'" class="mobile-actions flex flex-col gap-3 rounded-2xl border border-border bg-surface-2/70 px-6 py-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p class="text-sm text-text">Guardar configuracion activa</p>
            <p class="mt-1 text-sm leading-6 text-text-muted">
              Estos valores empezaran a usarse en las siguientes generaciones del estudio.
            </p>
          </div>

          <div class="flex items-center gap-3">
            <button
              type="button"
              class="rounded border border-border px-4 py-2.5 text-sm text-text-muted transition hover:border-text-muted hover:text-text"
              @click="resetForm"
            >
              Restaurar cargado
            </button>

            <AppButton type="button" class="lg:hidden" @click="saveSettings" :disabled="saving || !canSaveSection">
              {{ saving ? 'Guardando...' : 'Guardar cambios' }}
            </AppButton>
            <AppButton type="button" class="hidden lg:inline-flex" @click="saveSettings" :disabled="saving || !canSave">
              {{ saving ? 'Guardando...' : 'Guardar cambios' }}
            </AppButton>
          </div>
        </div>

        <p v-if="feedback" role="status" class="text-sm" :class="feedbackClass">
          {{ feedback }}
        </p>
      </div>

      <AppModal :open="isRestoreModalOpen" size="lg" label="Confirmar restauración" @close="closeRestoreModal">
        <div class="shrink-0 border-b border-border px-5 py-4">
          <div class="flex items-start justify-between gap-4">
            <div>
              <p class="font-mono text-[10px] uppercase tracking-[0.25em] text-danger">Accion destructiva</p>
              <h3 class="mt-2 text-lg text-text">Sobrescribir estudio completo</h3>
              <p class="mt-2 text-sm leading-6 text-text-muted">
                Vas a reemplazar base, assets, referencias, imagenes generadas, marcas, proyectos, prompts y Gemini API key con el contenido del backup seleccionado.
              </p>
            </div>

            <button
              type="button"
              aria-label="Cerrar confirmación de restauración"
              class="rounded-lg border border-border p-2 text-text-muted transition hover:border-text-muted hover:text-text"
              @click="closeRestoreModal"
            >
              <svg class="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 18L18 6M6 6l12 12" /></svg>
            </button>
          </div>
        </div>

        <div class="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-5">
          <div class="rounded-xl border border-danger/25 bg-danger/8 px-4 py-4 text-sm leading-6 text-text-muted">
            Escribe <span class="font-mono text-danger">SOBREESCRIBIR</span> para confirmar. El archivo seleccionado es <span class="font-mono text-text">{{ selectedBackupFile?.name || 'sin archivo' }}</span>.
          </div>

          <div>
            <label class="block text-sm font-medium text-text">
              Confirmacion
            </label>
            <AppInput
              v-model="restoreConfirmation"
              class="mt-3"
              type="text"
              placeholder="Escribe SOBREESCRIBIR"
            />
          </div>
        </div>

        <div class="mobile-safe-footer flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-border px-5 py-4">
          <p class="text-xs text-text-muted">
            Si la restauracion termina bien, recargaremos la aplicacion.
          </p>

          <div class="flex items-center gap-3">
            <button
              type="button"
              class="rounded border border-border px-4 py-2 text-sm text-text-muted transition hover:border-text-muted hover:text-text"
              :disabled="restoringBackup"
              @click="closeRestoreModal"
            >
              Cancelar
            </button>

            <button
              type="button"
              class="rounded border border-danger/35 px-4 py-2 text-sm text-danger transition hover:bg-danger/10 disabled:cursor-not-allowed disabled:opacity-50"
              :disabled="restoringBackup || !canConfirmRestore"
              @click="importBackup"
            >
              {{ restoringBackup ? 'Restaurando...' : 'Confirmar restore' }}
            </button>
          </div>
        </div>
      </AppModal>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { BackupImportResponse, BackupStatusResponse } from '../../shared/types/backup'
import type { CreativeStylesResponse } from '../../shared/types/creative-styles'
import type { AppSettingsPayload, AppSettingsResponse } from '../../shared/types/settings'

import CreativeStylesManager from '~/components/settings/CreativeStylesManager.vue'
import AppButton from '~/components/base/AppButton.vue'
import AppInput from '~/components/base/AppInput.vue'
import AppModal from '~/components/base/AppModal.vue'
import AppTextarea from '~/components/base/AppTextarea.vue'

const { data, pending } = await useFetch<AppSettingsResponse>('/api/settings')
const { data: creativeStylesData } = await useFetch<CreativeStylesResponse>('/api/creative-styles')
const { data: restoreStatus, refresh: refreshRestoreStatus } = await useFetch<BackupStatusResponse>('/api/backup/status')

const promptSections = [
  { key: 'conceptGeneratorPrompt', label: 'Prompt de conceptos', title: 'Generador de conceptos', rows: 8,
    description: 'Se antepone a la instruccion dinamica del brief cuando Gemini redacta la tanda inicial de conceptos y prompts por formato.',
    placeholder: 'Define el rol, tono y criterios del generador de conceptos.' },
  { key: 'imageGeneratorPrompt', label: 'Prompt de imágenes', title: 'Generador de imagenes', rows: 8,
    description: 'Se usa como system prompt comun para generar artes antes del prompt visual especifico de cada variante.',
    placeholder: 'Define el marco base para la generacion visual.' },
  { key: 'styleGuideReverseEngineeringPrompt', label: 'Prompt de ingeniería inversa', title: 'Ingenieria inversa de guias', rows: 12,
    description: 'Se usa antes de analizar referencias visuales temporales para convertirlas en una guia de estilo tecnica reutilizable.',
    placeholder: 'Define la estructura y criterios para reconstruir una guia de estilo desde imagenes de referencia.' }
] as const

const loadedSnapshot = ref<AppSettingsPayload>({
  geminiApiKey: '',
  conceptGeneratorPrompt: '',
  imageGeneratorPrompt: '',
  styleGuideReverseEngineeringPrompt: ''
})
const form = reactive({ ...loadedSnapshot.value })

const mobileSettingsSection = ref('index')
const settingsSections = [
  { key: 'geminiApiKey', label: 'Proveedor Gemini' },
  ...promptSections,
  { key: 'creative', label: 'Estilos creativos' },
  { key: 'backup', label: 'Copias de seguridad' },
]
const editableSettingsSection = computed(() =>
  Object.hasOwn(form, mobileSettingsSection.value) ? mobileSettingsSection.value as keyof AppSettingsPayload : null
)
const saving = ref(false)
const feedback = ref('')
const feedbackTone = ref<'success' | 'error'>('success')
const exportingBackup = ref(false)
const restoringBackup = ref(false)
const selectedBackupFile = ref<File | null>(null)
const backupFeedback = ref('')
const backupFeedbackTone = ref<'success' | 'error'>('success')
const isRestoreModalOpen = ref(false)
const restoreConfirmation = ref('')

watch(data, (settings) => {
  if (!settings) return
  loadedSnapshot.value = {
    geminiApiKey: '',
    conceptGeneratorPrompt: settings.conceptGeneratorPrompt,
    imageGeneratorPrompt: settings.imageGeneratorPrompt,
    styleGuideReverseEngineeringPrompt: settings.styleGuideReverseEngineeringPrompt
  }
  if (!saving.value) Object.assign(form, loadedSnapshot.value)
}, { immediate: true, flush: 'sync' })

function validPrompts(payload: AppSettingsPayload) {
  return promptSections.every(({ key }) => payload[key].trim())
}

const sectionPayload = computed(() => {
  const key = editableSettingsSection.value
  return key ? { ...loadedSnapshot.value, [key]: form[key] } : loadedSnapshot.value
})
const canSave = computed(() => validPrompts(form))
const canSaveSection = computed(() => validPrompts(sectionPayload.value))

const settingsStateLabel = computed(() => data.value?.hasGeminiApiKey ? 'Activa' : 'Pendiente')
const settingsStateClass = computed(() => data.value?.hasGeminiApiKey
  ? 'bg-accent/15 text-accent'
  : 'bg-danger/10 text-danger')

const feedbackClass = computed(() => feedbackTone.value === 'success' ? 'text-accent' : 'text-danger')
const backupFeedbackClass = computed(() => backupFeedbackTone.value === 'success' ? 'text-accent' : 'text-danger')
const canConfirmRestore = computed(() => restoreConfirmation.value.trim() === 'SOBREESCRIBIR' && Boolean(selectedBackupFile.value))

function updateCreativeStyles(styles: CreativeStylesResponse['styles']) {
  if (creativeStylesData.value) {
    creativeStylesData.value.styles = styles
  }
}

function mobileField() {
  return window.matchMedia('(max-width: 1023px)').matches ? editableSettingsSection.value : null
}

function restoreFields(key: keyof AppSettingsPayload | null) {
  if (key) form[key] = loadedSnapshot.value[key]
  else Object.assign(form, loadedSnapshot.value)
}

function resetForm() {
  restoreFields(mobileField())
  feedback.value = ''
}

function onBackupFileSelected(event: Event) {
  selectedBackupFile.value = (event.target as HTMLInputElement | null)?.files?.[0] ?? null
  backupFeedback.value = ''
}

function openRestoreModal() {
  if (!selectedBackupFile.value || restoreStatus.value?.restoreInProgress) {
    return
  }

  restoreConfirmation.value = ''
  isRestoreModalOpen.value = true
}

function closeRestoreModal() {
  if (restoringBackup.value) {
    return
  }

  isRestoreModalOpen.value = false
  restoreConfirmation.value = ''
}

async function exportBackup() {
  if (exportingBackup.value || restoreStatus.value?.restoreInProgress) {
    return
  }

  exportingBackup.value = true
  backupFeedback.value = ''

  try {
    const response = await $fetch.raw('/api/backup/export', {
      method: 'GET',
      responseType: 'blob'
    })
    const blob = response._data

    if (!(blob instanceof Blob)) {
      throw new Error('No se pudo preparar el backup completo.')
    }

    const objectUrl = URL.createObjectURL(blob)
    const contentDisposition = response.headers.get('content-disposition') || ''
    const fileNameMatch = contentDisposition.match(/filename="([^"]+)"/i)
    const fileName = fileNameMatch?.[1] || 'image-studio-backup.zip'
    const link = document.createElement('a')

    link.href = objectUrl
    link.download = fileName
    document.body.appendChild(link)
    link.click()
    link.remove()
    URL.revokeObjectURL(objectUrl)

    backupFeedback.value = 'Backup exportado.'
    backupFeedbackTone.value = 'success'
  }
  catch (error) {
    backupFeedback.value = await getDownloadErrorMessage(error, 'No se pudo exportar el backup completo.')
    backupFeedbackTone.value = 'error'
  }
  finally {
    exportingBackup.value = false
  }
}

async function importBackup() {
  if (!selectedBackupFile.value || !canConfirmRestore.value || restoringBackup.value) {
    return
  }

  restoringBackup.value = true
  backupFeedback.value = ''

  try {
    const formData = new FormData()

    formData.set('backup', selectedBackupFile.value)

    await $fetch<BackupImportResponse>('/api/backup/import', {
      method: 'POST',
      body: formData
    })

    backupFeedback.value = 'Backup restaurado. Recargando estudio...'
    backupFeedbackTone.value = 'success'
    isRestoreModalOpen.value = false
    restoreConfirmation.value = ''
    await refreshRestoreStatus()
    window.location.reload()
  }
  catch (error) {
    backupFeedback.value = getRequestErrorMessage(error, 'No se pudo importar el backup.')
    backupFeedbackTone.value = 'error'
    await refreshRestoreStatus()
  }
  finally {
    restoringBackup.value = false
  }
}

async function saveSettings() {
  if (saving.value) return
  const section = mobileField()
  const payload = section ? sectionPayload.value : form
  if (!validPrompts(payload)) {
    feedback.value = 'Completa el prompt antes de guardar.'
    feedbackTone.value = 'error'
    return
  }
  saving.value = true
  feedback.value = ''

  try {
    const response = await $fetch<AppSettingsResponse>('/api/settings', {
      method: 'POST',
      body: { ...payload }
    })

    data.value = response
    restoreFields(section)
    feedback.value = 'Configuracion guardada.'
    feedbackTone.value = 'success'
  }
  catch (error) {
    feedback.value = getRequestErrorMessage(error, 'No se pudo guardar la configuracion.')
    feedbackTone.value = 'error'
  }
  finally {
    saving.value = false
  }
}
</script>

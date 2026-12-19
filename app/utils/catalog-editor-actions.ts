import type { Ref } from 'vue'
import { createCrudActionRunner } from './crud-action'

type CatalogState<T, P> = {
  items: Readonly<Ref<T[]>>
  selectedId: Ref<number | null>
  creating: Ref<boolean>
  saving: Ref<boolean>
  feedback: Ref<string>
  feedbackTone: Ref<'success' | 'error'>
  canSave: Readonly<Ref<boolean>>
  getPayload: () => P
  write: (items: T[]) => void
  hydrateForm: (id: number) => void
  startCreate: () => void
  getErrorMessage: (error: unknown) => string
}

export function createCatalogEditorActions<T extends { id: number }, P>(
  kind: 'brand' | 'guide',
  state: CatalogState<T, P>,
  request: (url: string, options: { method: 'POST' | 'PUT' | 'DELETE', body?: P }) => Promise<unknown>,
  confirm: (message: string) => boolean
) {
  const {
    items, selectedId, creating, saving, feedback, feedbackTone, canSave,
    getPayload, write, hydrateForm, startCreate, getErrorMessage
  } = state
  const brand = kind === 'brand'
  const path = brand ? '/api/brands' : '/api/style-guides'
  const run = createCrudActionRunner(saving, feedback, feedbackTone)
  async function save() {
    if (!canSave.value) {
      feedback.value = brand ? 'Completa al menos el nombre antes de guardar.' : 'Completa nombre y contenido antes de guardar.'
      feedbackTone.value = 'error'
      return
    }
    let inserting = false
    await run(() => {
      const payload = getPayload()
      inserting = selectedId.value === null
      return request(inserting ? path : `${path}/${selectedId.value}`, {
        method: inserting ? 'POST' : 'PUT',
        body: payload
      }) as Promise<T>
    }, record => {
      write(inserting ? [record, ...items.value] : items.value.map(item => item.id === record.id ? record : item))
      if (inserting) creating.value = false
      hydrateForm(record.id)
      feedback.value = brand
        ? inserting ? 'Marca creada.' : 'Marca actualizada.'
        : inserting ? 'Guia creada.' : 'Guia actualizada.'
      feedbackTone.value = 'success'
    }, getErrorMessage)
  }
  async function remove() {
    if (selectedId.value === null) return
    if (!confirm(brand
      ? 'Se eliminara esta marca. Sus assets y guias quedaran globales. Esta accion no se puede deshacer.'
      : 'Se eliminara esta guia de estilo. Esta accion no se puede deshacer.')) return
    let deletedId: number | null = null
    await run(() => {
      deletedId = selectedId.value
      return request(`${path}/${deletedId}`, { method: 'DELETE' })
    }, () => {
      write(items.value.filter(item => item.id !== deletedId))
      feedbackTone.value = 'success'
      feedback.value = brand ? 'Marca eliminada. Sus recursos quedaron disponibles como globales.' : 'Guia eliminada.'
      if (items.value.length > 0) hydrateForm(items.value[0]!.id)
      else {
        startCreate()
        if (!brand) feedback.value = 'Guia eliminada.'
      }
    }, getErrorMessage)
  }
  return { save, remove }
}

export function createCatalogSelection<T extends { id: number }>(
  records: () => T[] | undefined,
  { selectedId, creating, mobileEditor, feedback }: {
    selectedId: Ref<number | null>
    creating: Ref<boolean>
    mobileEditor: Ref<boolean>
    feedback: Ref<string>
  },
  fill: (record: T | null) => void
) {
  function hydrateForm(id: number) {
    const item = records()?.find(entry => entry.id === id)
    if (!item) return
    creating.value = false
    selectedId.value = item.id
    fill(item)
    feedback.value = ''
  }

  function select(id: number) {
    mobileEditor.value = true
    hydrateForm(id)
  }

  function startCreate() {
    mobileEditor.value = true
    creating.value = true
    selectedId.value = null
    fill(null)
    feedback.value = ''
  }

  function resetForm() {
    if (selectedId.value === null) startCreate()
    else hydrateForm(selectedId.value)
  }

  function reconcile() {
    const items = records()
    if (!items) return
    const id = selectedId.value
    if (id === null && creating.value) return
    if (id !== null && items.some(item => item.id === id)) return
    if (items.length) hydrateForm(items[0]!.id)
    else if (id !== null) startCreate()
  }

  return { hydrateForm, select, startCreate, resetForm, reconcile }
}

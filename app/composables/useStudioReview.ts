import { filterRecord } from '../utils/records'
import { computed, ref, watch, type Ref, type UnwrapNestedRefs } from 'vue'
import { getRequestErrorMessage } from '../utils/http-errors'
import type { StudioConcept, StudioConfirmedReviewRatings, StudioReviewRating, StudioReviewResponse, StudioVariant } from '../../shared/types/studio'
import { studioReviewEntries, studioReviewKey, type StudioReviewEntry } from '../utils/studio-review'

interface ReviewChange {
  key: string
  rating: StudioReviewRating
}

export function useStudioReview(
  concepts: Ref<StudioConcept[]>,
  projectSlug: Ref<string>,
  regenerate?: (entry: StudioReviewEntry) => Promise<void>,
  canRegenerate: (entry: StudioReviewEntry) => boolean = () => true,
  confirmedReviewRatings: Ref<StudioConfirmedReviewRatings> = ref({})
) {
  const reviewScope = ref<'all' | 'current' | 'latest'>('all')
  const latestKeys = ref<string[]>([])
  const sessionLatestKeys = ref<string[]>([])
  const reviewOpen = ref(false)
  const reviewSaving = ref(false)
  const reviewError = ref('')
  const reviewMessage = ref('')
  const deferredKeys = ref(new Set<string>())
  const currentKey = ref<string | null>(null)
  const history = ref<ReviewChange[]>([])
  const confirmedExclusions = new Set<string>()
  const regeneratingKeys = ref(new Set<string>())
  const regenerationErrors = ref<Record<string, string>>({})
  const sessionActive = ref(false)
  const queueOrder = ref(new Set<string>())
  const allEntries = computed(() => studioReviewEntries(concepts.value))
  const byKey = computed(() => new Map(allEntries.value.map(entry => [entry.key, entry])))
  // Legacy regenerations excluded unrated sources; keep them out of review totals.
  const scopeKeys = computed(() => new Set(reviewScope.value === 'latest' ? (sessionActive.value ? sessionLatestKeys.value : latestKeys.value) : concepts.value.flatMap(concept => concept.formats.map(format => studioReviewKey(concept.id, format.ratio, format.activeVariantId || '')))))
  const eligible = computed(() => allEntries.value.filter(entry => entry.variant.reviewRating
    || (!entry.variant.reviewExcluded && !regeneratingKeys.value.has(entry.key))))
  const reviewEntries = computed(() => reviewScope.value === 'all' ? eligible.value : eligible.value.filter(entry => scopeKeys.value.has(entry.key)))
  const reviewTotalPending = computed(() => eligible.value.filter(entry => !entry.variant.reviewRating).length)
  const reviewPending = computed(() => reviewEntries.value.filter(entry => !entry.variant.reviewRating))
  const reviewAvailable = computed(() => {
    if (!sessionActive.value) return []
    const order = new Map(Array.from(queueOrder.value, (key, index) => [key, index] as const))
    return reviewPending.value.filter(entry => !deferredKeys.value.has(entry.key))
      .sort((a, b) => (order.get(a.key) ?? -1) - (order.get(b.key) ?? -1))
  })
  const reviewCurrent = computed(() => reviewAvailable.value.find(entry => entry.key === currentKey.value) || reviewAvailable.value[0])
  const lastChange = computed(() => history.value.findLast(change => byKey.value.has(change.key)))
  const reviewCanUndo = computed(() => Boolean(lastChange.value))
  const reviewRegeneratingCount = computed(() => regeneratingKeys.value.size)
  const reviewRegenerationError = computed(() => Object.values(regenerationErrors.value).join(' '))
  const reviewCanRegenerate = computed(() => Boolean(regenerate && reviewCurrent.value && !reviewSaving.value && canRegenerate(reviewCurrent.value)))

  watch(reviewPending, pending => {
    if (!sessionActive.value) return
    for (const entry of pending) queueOrder.value.add(entry.key)
    if (!pending.some(entry => !deferredKeys.value.has(entry.key))) sessionActive.value = false
  }, { flush: 'sync' })

  function mapVersions(concept: StudioConcept, apply: (key: string, variant: StudioVariant) => StudioVariant): StudioConcept {
    return {
      ...concept,
      formats: concept.formats.map(format => ({
        ...format,
        variants: format.variants.map(variant => apply(studioReviewKey(concept.id, format.ratio, variant.id), variant))
      }))
    }
  }

  // A generation response can have been serialized before a review was saved.
  function mergeReviewConcept(concept: StudioConcept) {
    const confirmed = confirmedReviewRatings.value[projectSlug.value] || {}
    return mapVersions(concept, (key, variant) => {
      if (variant.reviewExcluded) confirmedExclusions.add(key)
      return {
        ...variant,
        ...(Object.hasOwn(confirmed, key) ? { reviewRating: confirmed[key]! } : {}),
        ...(confirmedExclusions.has(key) ? { reviewExcluded: true } : {})
      }
    })
  }

  async function saveReview(entry: StudioReviewEntry, rating: StudioReviewRating, recordHistory = true) {
    if (reviewSaving.value || !projectSlug.value) return false
    const slug = projectSlug.value
    reviewSaving.value = true
    reviewError.value = ''
    reviewMessage.value = ''
    try {
      const current = byKey.value.get(entry.key)
      if (!current) throw new Error('La imagen ya no está disponible en este proyecto.')
      const previousRating = current.variant.reviewRating ?? null
      const response = await $fetch<StudioReviewResponse>(`/api/studio/projects/${encodeURIComponent(slug)}/review`, {
        method: 'PUT',
        timeout: 15_000,
        body: { conceptId: entry.conceptId, ratio: entry.ratio, variantId: entry.variant.id, rating }
      })
      if (projectSlug.value !== slug) return false
      confirmedReviewRatings.value = {
        ...confirmedReviewRatings.value,
        [slug]: { ...confirmedReviewRatings.value[slug], [entry.key]: response.rating }
      }
      concepts.value = concepts.value.map(concept => mapVersions(concept, (key, variant) =>
        key === entry.key ? { ...variant, reviewRating: response.rating } : variant))
      if (recordHistory) history.value.push({ key: entry.key, rating: previousRating })
      reviewMessage.value = rating === null ? 'Evaluación retirada. La imagen vuelve a pendientes.' : 'Evaluación guardada.'
      return true
    } catch (error) {
      reviewError.value = getRequestErrorMessage(error, 'No se pudo guardar la evaluación. Intenta de nuevo.')
      return false
    } finally {
      reviewSaving.value = false
    }
  }

  function reviewInline(conceptId: string, ratio: string, variantId: string, rating: Exclude<StudioReviewRating, null>) {
    const entry = byKey.value.get(studioReviewKey(conceptId, ratio, variantId))
    if (!entry) return
    return saveReview(entry, entry.variant.reviewRating === rating ? null : rating)
  }

  async function reviewRate(rating: Exclude<StudioReviewRating, null>) {
    const entry = reviewCurrent.value
    if (!entry) return
    if (await saveReview(entry, rating)) currentKey.value = null
  }

  async function reviewUndo() {
    if (reviewSaving.value) return
    const change = lastChange.value
    const entry = change && byKey.value.get(change.key)
    if (!change || !entry) return
    if (await saveReview(entry, change.rating, false)) {
      history.value.splice(history.value.lastIndexOf(change), 1)
      deferredKeys.value.delete(change.key)
      queueOrder.value.add(change.key)
      sessionActive.value = reviewPending.value.some(item => !deferredKeys.value.has(item.key))
      currentKey.value = change.key
      reviewMessage.value = 'Última evaluación deshecha.'
    }
  }

  function reviewSkip() {
    if (reviewSaving.value || !reviewCurrent.value) return
    deferredKeys.value.add(reviewCurrent.value.key)
    currentKey.value = null
    if (!reviewAvailable.value.length) sessionActive.value = false
    reviewMessage.value = 'La imagen sigue pendiente para después.'
  }

  function recordReviewBatch(batch: StudioConcept[]) {
    const added = studioReviewEntries(batch).filter(entry => !byKey.value.has(entry.key)).map(entry => entry.key)
    if (added.length) {
      if (sessionActive.value && reviewScope.value === 'latest') sessionLatestKeys.value = [...sessionLatestKeys.value, ...added]
      latestKeys.value = added
    }
  }
  function setReviewScope(scope: 'all' | 'current' | 'latest') {
    if (reviewSaving.value || (scope === 'latest' && !latestKeys.value.length)) return
    reviewScope.value = scope
    openReview()
  }
  const reviewHasLatestBatch = computed(() => latestKeys.value.length > 0)

  function openReview() {
    sessionLatestKeys.value = [...latestKeys.value]
    deferredKeys.value.clear()
    reviewError.value = ''
    reviewMessage.value = ''
    queueOrder.value = new Set(reviewPending.value.map(entry => entry.key))
    sessionActive.value = Boolean(queueOrder.value.size)
    reviewOpen.value = true
  }

  function closeReview() {
    if (!reviewSaving.value) {
      sessionActive.value = false
      reviewOpen.value = false
    }
  }

  function clearRegenerationError(conceptId: string, ratio: string, variantId: string) {
    const key = studioReviewKey(conceptId, ratio, variantId)
    regenerationErrors.value = filterRecord(regenerationErrors.value, ([entryKey]) => entryKey !== key)
  }

  async function reviewMarkRegenerationSourceBad(conceptId: string, ratio: string, variantId: string) {
    const entry = byKey.value.get(studioReviewKey(conceptId, ratio, variantId))
    if (!entry) {
      reviewError.value = 'La imagen ya no está disponible en este proyecto.'
      return false
    }
    if (entry.variant.reviewRating === 'bad') return true
    return saveReview(entry, 'bad')
  }

  async function reviewRegenerate(entry = reviewCurrent.value) {
    if (!entry || !regenerate || reviewSaving.value || regeneratingKeys.value.has(entry.key) || !canRegenerate(entry)) return
    const slug = projectSlug.value
    if (!await reviewMarkRegenerationSourceBad(entry.conceptId, entry.ratio, entry.variant.id)) return
    clearRegenerationError(entry.conceptId, entry.ratio, entry.variant.id)
    queueOrder.value.delete(entry.key)
    currentKey.value = null
    regeneratingKeys.value.add(entry.key)
    reviewMessage.value = 'Regenerando en segundo plano. Puedes seguir revisando.'
    void regenerate(entry).then(() => {
      if (projectSlug.value !== slug) return
      reviewMessage.value = sessionActive.value ? 'Nueva versión añadida al final de la cola.' : 'Nueva versión lista en pendientes.'
    }).catch(error => {
      if (projectSlug.value !== slug) return
      regenerationErrors.value = {
        ...regenerationErrors.value,
        [entry.key]: `${entry.conceptTitle} (${entry.ratio}): ${getRequestErrorMessage(error, 'No se pudo regenerar. La imagen conserva la evaluación mala.')}`
      }
    }).finally(() => {
      regeneratingKeys.value.delete(entry.key)
    })
  }

  function reviewRegenerateInline(conceptId: string, ratio: string, variantId: string) {
    const entry = byKey.value.get(studioReviewKey(conceptId, ratio, variantId))
    if (entry) reviewRegenerate(entry)
  }

  return {
    reviewTotalPending, reviewScope, reviewHasLatestBatch, setReviewScope, recordReviewBatch,
    reviewOpen, reviewSaving, reviewError, reviewMessage,
    clearRegenerationError, reviewMarkRegenerationSourceBad, reviewRegeneratingCount, reviewRegenerationError, reviewCanRegenerate, reviewRegenerate, reviewRegenerateInline,
    reviewEntries, reviewPending, reviewAvailable, reviewCurrent, reviewCanUndo,
    reviewInline, reviewRate, reviewUndo, reviewSkip, openReview, closeReview, mergeReviewConcept
  }
}

export type StudioReviewSession = UnwrapNestedRefs<ReturnType<typeof useStudioReview>> & {
  brief: { projectName: string }
}

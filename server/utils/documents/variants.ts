import { createError } from 'h3'
import type { StudioConceptFormat } from '../../../shared/types/studio'
import { parseStudioReviewPayload } from '../studio/reviews'
import type { createProjectDocumentStore } from './store'

export function requireVariant(format: StudioConceptFormat, id: string) {
  const variant = format.variants.find(item => item.id === id)
  if (!variant) throw createError({ statusCode: 400, statusMessage: 'Variant not found for selected format' })
  return variant
}

export function createDocumentVariantActions(store: ReturnType<typeof createProjectDocumentStore>) {
  function edit(
    slug: string,
    conceptId: string,
    ratio: string,
    apply: (format: StudioConceptFormat) => void,
    touch = true
  ) {
    const saved = store.mutate(slug, project => {
      const concept = project.concepts.find(item => item.id === conceptId)
      if (!concept) throw createError({ statusCode: 404, statusMessage: 'Concept not found' })
      const format = concept.formats.find(item => item.ratio === ratio)
      if (!format) throw createError({ statusCode: 400, statusMessage: 'Concept format not found' })
      apply(format)
    }, undefined, touch)
    return saved.project.concepts.find(item => item.id === conceptId)!
  }

  function select(slug: string, conceptId: string, ratio: string, id: string) {
    edit(slug, conceptId, ratio, format => {
      requireVariant(format, id)
      format.activeVariantId = id
    })
  }

  function review(slug: string, input: unknown) {
    const payload = parseStudioReviewPayload(input)
    edit(slug, payload.conceptId, payload.ratio, format => {
      const variant = requireVariant(format, payload.variantId)
      if (!variant.imageUrl.trim()) throw createError({ statusCode: 400, statusMessage: 'No hay una imagen para revisar.' })
      variant.reviewRating = payload.rating
    }, false)
    return { rating: payload.rating }
  }

  function prompt(slug: string, conceptId: string, ratio: string, text: string) {
    return edit(slug, conceptId, ratio, format => { format.promptDraft = text })
  }

  return { select, review, prompt }
}

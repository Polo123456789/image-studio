import { createError } from 'h3'
import { canDiscardBadStudioConcept } from '../../../shared/review-status'
import type { StudioConcept, StudioVariantMode } from '../../../shared/types/studio'
import { createGeneratedVariant } from '../studio/variants'
import { validateStudioConcepts } from '../studio/briefs'
import type { createProjectDocumentStore } from './store'
import { requireVariant } from './variants'
import { replaceDocumentConcepts } from './replace'

type Outcome = {
  reviewSourceId?: string
  ratio: string
  promptDraft: string
  image: Parameters<typeof createGeneratedVariant>[5] | null
  generationError: string | null
}
export function createDocumentBulkActions(store: ReturnType<typeof createProjectDocumentStore>) {
  function append(slug: string, input: StudioConcept[]) {
    const concepts: StudioConcept[] = []
    replaceDocumentConcepts(concepts, [], validateStudioConcepts(input))
    if (!concepts.length) return []
    const saved = store.mutate(slug, (project, archived) => {
      const existing = new Set([...project.concepts, ...archived].map(concept => concept.id))
      if (concepts.some(concept => existing.has(concept.id))) {
        throw createError({ statusCode: 409, statusMessage: 'Concept already exists in this project' })
      }
      project.concepts.push(...concepts)
    })
    return concepts.map(concept => saved.project.concepts.find(item => item.id === concept.id)!)
  }

  function generate(slug: string, conceptId: string, outcomes: Outcome[], resolution: string, mode: StudioVariantMode = 'final') {
    const saved = store.mutate(slug, (project, _archived, registerVariant) => {
      const concept = project.concepts.find(c => c.id === conceptId)
      if (!concept) throw createError({ statusCode: 404, statusMessage: 'Concept not found' })
      const entries = outcomes.map(outcome => {
        const format = concept.formats.find(f => f.ratio === outcome.ratio)
        if (!format) throw createError({ statusCode: 400, statusMessage: 'Concept format not found' })
        if (outcome.reviewSourceId) requireVariant(format, outcome.reviewSourceId)
        return { outcome, format }
      })
      for (const { outcome, format } of entries) {
        format.promptDraft = outcome.promptDraft
        if (!outcome.image) {
          format.generationError = outcome.generationError || 'No se pudo generar esta imagen.'
          continue
        }
        const variant = createGeneratedVariant(conceptId, outcome.ratio, format.variants.length+1, mode, outcome.promptDraft, outcome.image, resolution)
        registerVariant(concept.id, format.ratio, variant.id)
        format.variants.unshift({ ...variant, reviewRating: null, reviewExcluded: false })
        format.activeVariantId = variant.id
        format.generationError = null
      }
      if (!concept.approvedAt && mode === 'final' && outcomes.some(o => o.image)) concept.approvedAt = new Date().toISOString()
    })
    return saved.project.concepts.find(c => c.id === conceptId)!
  }

  function discardBad(slug: string, ids: unknown) {
    if (!Array.isArray(ids) || !ids.length || ids.length > 1000 || !ids.every(id => typeof id === 'string' && id.trim()) || new Set(ids).size !== ids.length) {
      throw createError({ statusCode: 400, statusMessage: 'Selecciona conceptos válidos para eliminar.' })
    }
    let removed: string[] = []
    store.mutate(slug, (project, archived) => {
      const selected = project.concepts.filter(c => ids.includes(c.id))
      if (selected.length !== ids.length || selected.some(c => !canDiscardBadStudioConcept(c))) {
        throw createError({ statusCode: 409, statusMessage: 'Los conceptos cambiaron. Actualiza la página y revisa cuáles tienen todas las imágenes malas.' })
      }
      removed = selected.map(c => c.id)
      archived.push(...selected)
      project.concepts = project.concepts.filter(c => !ids.includes(c.id))
    })
    return removed
  }
  return { generate, discardBad, append }
}

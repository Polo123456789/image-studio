import { createError } from 'h3'
import type { StudioConcept, StudioVariant } from '../../../shared/types/studio'

export function documentTimestamp(value: string | Date = new Date()) {
  const time = typeof value === 'string' ? new Date(value).getTime() : value.getTime()
  return new Date(Math.floor(time / 1000) * 1000).toISOString()
}

// Match the normalized upsert: update image fields, retain creation/review history.
function mergeVariant(input: StudioVariant, previous?: StudioVariant): StudioVariant {
  return {
    id: input.id,
    label: input.label,
    mode: input.mode,
    prompt: input.prompt,
    imageUrl: input.imageUrl,
    thumbnailUrl: input.thumbnailUrl,
    imageMimeType: input.imageMimeType ?? null,
    imageFileSize: input.imageFileSize ?? null,
    imageWidth: input.imageWidth ?? null,
    imageHeight: input.imageHeight ?? null,
    imageHash: input.imageHash ?? null,
    createdAt: previous?.createdAt ?? documentTimestamp(input.createdAt),
    reviewRating: previous?.reviewRating ?? null,
    reviewExcluded: previous?.reviewExcluded ?? false
  }
}

export function replaceDocumentConcepts(active: StudioConcept[], archived: StudioConcept[], input: StudioConcept[]) {
  if (new Set(input.map(concept => concept.id)).size !== input.length) throw createError({ statusCode: 400, statusMessage: 'Hay conceptos duplicados en el payload.' })
  const previous = new Map([...active, ...archived].map(concept => [concept.id, concept]))
  const next = input.map(concept => {
    const old = previous.get(concept.id)
    const ratios = new Set(concept.formats.map(format => format.ratio))
    const formats = new Map((old?.formats || []).filter(format => ratios.has(format.ratio)).map(format => [format.ratio, format]))
    for (const format of concept.formats) {
      const variants = new Map((formats.get(format.ratio)?.variants || []).map(variant => [variant.id, variant]))
      for (const variant of format.variants) variants.set(variant.id, mergeVariant(variant, variants.get(variant.id)))
      formats.set(format.ratio, { ...format, variants: [...variants.values()] })
    }
    return { ...concept, selectedRatio: formats.keys().next().value || '1:1', formats: [...formats.values()] }
  })
  const retained = new Set(input.map(concept => concept.id))
  archived.splice(0, archived.length, ...[...previous.values()].filter(concept => !retained.has(concept.id)))
  active.splice(0, active.length, ...next)
}

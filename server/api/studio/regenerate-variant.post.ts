import type { StudioConceptMutationResponse, StudioRegenerateVariantPayload } from '../../../shared/types/studio'

import {
  getStudioConceptById,
  getStudioProjectBySlug,
  reviewStudioVariant
} from '../../utils/studio/repository'
import { getStudioExplorationSettings } from '../../../shared/utils/studio-generation'
import { generateStudioVariant } from '../../utils/studio-generation'

export default defineEventHandler(async (event): Promise<StudioConceptMutationResponse> => {
  const payload = await readBody<StudioRegenerateVariantPayload>(event)
  if (payload.fromReview !== undefined && typeof payload.fromReview !== 'boolean') {
    throw createError({ statusCode: 400, statusMessage: 'La solicitud de regeneración es inválida.' })
  }
  if (payload.fromReview && (!payload.sourceVariantId || payload.targetSize !== undefined)) {
    throw createError({ statusCode: 400, statusMessage: 'Selecciona la versión que quieres regenerar desde revisión.' })
  }
  const project = getStudioProjectBySlug(payload.projectSlug)
  const generation = getStudioExplorationSettings(project.brief.resolution)
  const storedConcept = getStudioConceptById(project, payload.conceptId)
  const storedFormat = storedConcept.formats.find((format) => format.ratio === payload.ratio)

  if (!storedFormat) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Concept format not found'
    })
  }

  if (payload.targetSize !== undefined && !['1K', '2K', '4K'].includes(payload.targetSize)) {
    throw createError({ statusCode: 400, statusMessage: 'Selecciona un tamaño valido: 1K, 2K o 4K.' })
  }
  const source = payload.sourceVariantId
    ? storedFormat.variants.find(variant => variant.id === payload.sourceVariantId)
    : storedFormat.variants.find(variant => variant.id === storedFormat.activeVariantId)
  if ((payload.sourceVariantId && !source) || (payload.targetSize && !source?.imageUrl)) {
    throw createError({ statusCode: 400, statusMessage: 'Selecciona una imagen de este formato como referencia.' })
  }
  const currentSize = source?.label.match(/\b(1K|2K|4K)\b/)?.[1]
  const resolution = payload.targetSize || currentSize || generation.resolution
  const mode = payload.targetSize ? 'final' : source?.mode || generation.mode

  if (payload.fromReview && source!.reviewRating !== 'bad') {
    reviewStudioVariant(payload.projectSlug, {
      conceptId: payload.conceptId, ratio: payload.ratio, variantId: source!.id, rating: 'bad'
    })
  }

  return generateStudioVariant(payload, project.brief.assetIds, {
    mode,
    resolution,
    prompt: payload.targetSize || payload.fromReview ? source!.prompt : payload.prompt,
    failurePrompt: payload.prompt,
    referenceImageUrl: payload.targetSize ? source!.imageUrl : undefined,
    reviewSourceId: payload.fromReview ? source!.id : undefined
  })
})

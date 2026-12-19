import { randomUUID } from 'node:crypto'

import type {
  StudioBriefPayload,
  StudioConcept,
  StudioConceptFormat,
  StudioVariantMode,
  StudioConceptSeed
} from '../../shared/types/studio'
import { getStudioExplorationSettings } from '../../shared/utils/studio-generation'
import { saveStudioConceptGeneratedVariants } from './studio/repository'
import { createGeneratedVariant } from './studio/variants'
import { generateConceptSeeds, generateFinalImage } from './gemini'
import { storeStudioImage } from './generated-images'
import { logServerError } from './error-logging'
import { getStudioGenerationErrorMessage } from './studio/generation-errors'

export async function generateStoredFinalImageResult(
  prompt: string,
  aspectRatio: string,
  resolution: string,
  assetIds: number[] = [],
  context: Record<string, string> = {},
  referenceImageUrl?: string
) {
  const format = { ratio: aspectRatio, promptDraft: prompt }
  try {
    const generated = await generateFinalImage(prompt, aspectRatio, resolution, assetIds, referenceImageUrl)
    return {
      ...format,
      image: await storeStudioImage(generated.data),
      generationError: null
    }
  }
  catch (error) {
    const generationError = getStudioGenerationErrorMessage(error)

    logServerError('[studio.image.generation.failed]', error, {
      ...context,
      aspectRatio,
      generationError
    })

    return {
      ...format,
      image: null,
      generationError
    }
  }
}

export async function generateStudioVariant(
  { projectSlug, conceptId, ratio }: { projectSlug: string, conceptId: string, ratio: string },
  assetIds: number[] | undefined,
  options: {
    mode: StudioVariantMode
    resolution: string
    prompt: string
    failurePrompt: string
    referenceImageUrl?: string
    reviewSourceId?: string
    strategy?: 'reference' | 'prompt'
  }
) {
  const { prompt, resolution, strategy, mode } = options
  const result = await generateStoredFinalImageResult(
    prompt, ratio, resolution, assetIds ?? [],
    strategy ? { conceptId, operation: 'finalize-variant', strategy } : { conceptId, operation: 'regenerate-variant' },
    options.referenceImageUrl
  )
  const concept = saveStudioConceptGeneratedVariants(projectSlug, conceptId, [{
    ...result,
    promptDraft: result.image ? prompt : options.failurePrompt,
    reviewSourceId: result.image ? options.reviewSourceId : undefined
  }], resolution, mode)
  return { concept }
}

export async function generateStudioConcepts(brief: StudioBriefPayload) {
  const seeds = await generateConceptSeeds(brief)
  if (!seeds.length) {
    throw createError({ statusCode: 502, statusMessage: 'Gemini did not generate any concepts' })
  }
  return Promise.all(seeds.slice(0, brief.conceptCount).map(seed => createGeneratedConcept(brief, seed)))
}

async function createGeneratedConcept(brief: StudioBriefPayload, seed: StudioConceptSeed): Promise<StudioConcept> {
  const generation = getStudioExplorationSettings(brief.resolution)
  const conceptId = `concept-${randomUUID()}`
  const sourceRatio = brief.aspectRatios[0] || '1:1'
  const formats: StudioConceptFormat[] = brief.aspectRatios.map((ratio) => ({
    ratio,
    isPreviewSource: false,
    promptDraft: seed.variantPrompts[ratio] || seed.variantPrompts[sourceRatio] || '',
    generationError: null,
    variants: [],
    activeVariantId: null
  }))
  const firstFormat = formats[0]

  let approvedAt: string | null = null

  if (firstFormat) {
    const result = await generateStoredFinalImageResult(
      firstFormat.promptDraft,
      firstFormat.ratio,
      generation.resolution,
      brief.assetIds ?? [],
      { conceptId, operation: 'initial-concept' }
    )

    if (result.image) {
      const variant = createGeneratedVariant(
        conceptId,
        firstFormat.ratio,
        1,
        generation.mode,
        firstFormat.promptDraft,
        result.image,
        generation.resolution
      )

      firstFormat.variants = [variant]
      firstFormat.activeVariantId = variant.id
      if (generation.mode === 'final') approvedAt = new Date().toISOString()
    }
    else {
      firstFormat.generationError = result.generationError
    }
  }

  return {
    id: conceptId,
    title: seed.title,
    subtitle: seed.subtitle,
    rationale: seed.rationale,
    creativeStyleId: seed.creativeStyleId ?? brief.creativeStyleId ?? null,
    creativeStyleName: seed.creativeStyleName ?? null,
    selectedRatio: sourceRatio,
    approvedAt,
    formats
  }
}

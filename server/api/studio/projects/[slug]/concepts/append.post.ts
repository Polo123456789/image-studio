import { guardDotProject, reserveHumanGeneration } from '../../../../../utils/dot/guards'
import type { StudioAppendConceptsPayload, StudioConceptResponse } from '../../../../../../shared/types/studio'

import { generateConceptSeeds } from '../../../../../utils/gemini'
import { requireSlugParam } from '../../../../../utils/http'
import { createGeneratedConcept } from '../../../../../utils/studio-generation'
import { appendStudioConcepts, getStudioProjectBySlug } from '../../../../../utils/studio/repository'

export default defineEventHandler(async (event): Promise<StudioConceptResponse> => {
  const slug = requireSlugParam(event)
  guardDotProject(slug)
  const payload = await readBody<StudioAppendConceptsPayload>(event)
  const project = getStudioProjectBySlug(slug)
  reserveHumanGeneration(slug)
  const brief = project.brief
  const conceptCount = Math.max(1, Math.floor(payload.count || 0))
  const seedConcepts = await generateConceptSeeds({
    ...brief,
    conceptCount
  }, project.pausedCreativeStyles.map(style => style.id))

  if (!seedConcepts.length) {
    throw createError({
      statusCode: 502,
      statusMessage: 'Gemini did not generate any concepts'
    })
  }

  const generatedConcepts = await Promise.all(
    seedConcepts.slice(0, conceptCount).map((concept) => createGeneratedConcept(brief, concept))
  )

  return {
    concepts: appendStudioConcepts(slug, generatedConcepts)
  }
})

import type { StudioAppendConceptsPayload, StudioConceptResponse } from '../../../../../../shared/types/studio'

import { requireSlugParam } from '../../../../../utils/http'
import { generateStudioConcepts } from '../../../../../utils/studio-generation'
import { appendStudioConcepts, getStudioProjectBySlug } from '../../../../../utils/studio/repository'

export default defineEventHandler(async (event): Promise<StudioConceptResponse> => {
  const slug = requireSlugParam(event)
  const payload = await readBody<StudioAppendConceptsPayload>(event)
  const project = getStudioProjectBySlug(slug)
  const brief = project.brief
  const conceptCount = Math.max(1, Math.floor(payload.count || 0))
  const concepts = await generateStudioConcepts({ ...brief, conceptCount })
  return { concepts: appendStudioConcepts(slug, concepts) }
})

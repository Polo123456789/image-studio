import type { StudioDiscardBadConceptsResponse } from '../../../../../../shared/types/studio'
import { requireSlugParam } from '../../../../../utils/http'
import { discardBadStudioConcepts, getStudioProjectBySlug } from '../../../../../utils/studio/repository'

export default defineEventHandler(async (event): Promise<StudioDiscardBadConceptsResponse> => {
  const slug = requireSlugParam(event)
  const payload = await readBody<unknown>(event)
  const body = payload && typeof payload === 'object' && !Array.isArray(payload) ? payload as Record<string, unknown> : {}
  const discardedConceptIds = discardBadStudioConcepts(slug, body.conceptIds, body.pauseStyleIds)
  const { brief, pausedCreativeStyles } = getStudioProjectBySlug(slug)
  return { discardedConceptIds, brief, pausedCreativeStyles }
})

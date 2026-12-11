import type { StudioCreativeStylePausePayload, StudioCreativeStylePauseResponse } from '../../../../../shared/types/studio'
import { requireSlugParam } from '../../../../utils/http'
import { updateStudioProjectCreativeStylePause } from '../../../../utils/studio/repository'

export default defineEventHandler(async (event): Promise<StudioCreativeStylePauseResponse> => {
  const slug = requireSlugParam(event)
  const payload = await readBody<StudioCreativeStylePausePayload>(event)
  const { brief, pausedCreativeStyles } = updateStudioProjectCreativeStylePause(slug, payload)
  return { brief, pausedCreativeStyles }
})

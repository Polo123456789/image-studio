import type { StudioConceptResponse, StudioGenerateConceptsPayload } from '../../../shared/types/studio'

import { generateStudioConcepts } from '../../utils/studio-generation'
import { saveStudioConcepts, updateStudioProjectBrief } from '../../utils/studio/repository'

export default defineEventHandler(async (event): Promise<StudioConceptResponse> => {
  const payload = await readBody<StudioGenerateConceptsPayload>(event)

  const brief = payload.brief

  updateStudioProjectBrief(payload.projectSlug, brief)

  const concepts = await generateStudioConcepts(brief)
  saveStudioConcepts(payload.projectSlug, concepts)
  return { concepts }
})

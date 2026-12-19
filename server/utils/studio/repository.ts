import { documentWorkspace } from '../../db/client'
import { createDocumentRepository } from '../documents/repository'

export const {
  createStudioProject, getStudioProjectBySlug, getStudioConceptById,
  updateStudioProjectBrief, saveStudioConcepts, appendStudioConcepts,
  updateStudioConceptSelectedVariant, updateStudioConceptFormatPrompt,
  discardStudioConcept, discardBadStudioConcepts,
  saveStudioConceptGeneratedVariants,
  reviewStudioVariant, listStudioProjects, listPaginatedStudioProjects
} = createDocumentRepository(documentWorkspace)

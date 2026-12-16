import { defaultStudioResolution } from '#shared/utils/studio-generation'
import type { StudioRegenerationTask } from '../utils/studio-regenerations'
import type { StudioBriefPayload, StudioConcept, StudioConfirmedReviewRatings, StudioProject, StudioPausedCreativeStyle } from '../../shared/types/studio'
import { studioReviewKey } from '../utils/studio-review'

const defaultBrief = (): StudioBriefPayload => ({
  briefMode: 'guided',
  brandId: null,
  brand: '',
  projectName: '',
  goal: 'Aumentar ventas',
  plainBrief: '',
  audienceAction: '',
  keyMessage: '',
  additionalContext: '',
  assetIds: [],
  styleGuideId: null,
  styleGuideNotes: '',
  creativeStyleId: null,
  resolution: defaultStudioResolution,
  conceptCount: 3,
  mediaChannels: ['Google Ads', 'Instagram Stories'],
  aspectRatios: ['1:1', '9:16']
})

export function useStudioSession() {
  const regenerationTasks = useState<StudioRegenerationTask[]>('studio-regeneration-tasks', () => [])
  const dotState = useState<StudioProject['dotState']>('studio-dot-state', () => null)
  const projectSlug = useState<string>('studio-project-slug', () => '')
  const brief = useState<StudioBriefPayload>('studio-brief', defaultBrief)
  const concepts = useState<StudioConcept[]>('studio-concepts', () => [])
  const pausedCreativeStyles = useState<StudioPausedCreativeStyle[]>('studio-paused-creative-styles', () => [])
  const hasGeneratedConcepts = useState<boolean>('studio-has-generated-concepts', () => false)
  const confirmedReviewRatings = useState<StudioConfirmedReviewRatings>('studio-confirmed-review-ratings', () => ({}))
  const isGeneratingConcepts = useState<boolean>('studio-is-generating-concepts', () => false)
  const generationMessage = useState<string>('studio-generation-message', () => '')

  function setProject(project: StudioProject) {
    // A fetched project is authoritative; all editor instances must share this baseline.
    confirmedReviewRatings.value = {
      ...confirmedReviewRatings.value,
      [project.slug]: Object.fromEntries(project.concepts.flatMap(concept => concept.formats.flatMap(format =>
        format.variants.map(variant => [studioReviewKey(concept.id, format.ratio, variant.id), variant.reviewRating ?? null])
      )))
    }
    dotState.value = project.dotState ?? null
    projectSlug.value = project.slug
    brief.value = project.brief
    concepts.value = project.concepts
    pausedCreativeStyles.value = project.pausedCreativeStyles || []
    hasGeneratedConcepts.value = project.hasGeneratedConcepts
  }

  function clearProject() {
    dotState.value = null
    projectSlug.value = ''
    brief.value = defaultBrief()
    concepts.value = []
    pausedCreativeStyles.value = []
    hasGeneratedConcepts.value = false
    isGeneratingConcepts.value = false
    generationMessage.value = ''
  }

  return {
    dotState,
    regenerationTasks,
    projectSlug,
    brief,
    concepts,
    pausedCreativeStyles,
    hasGeneratedConcepts,
    confirmedReviewRatings,
    isGeneratingConcepts,
    generationMessage,
    setProject,
    clearProject
  }
}

export type StudioBriefMode = 'guided' | 'plain'

export type StudioConfirmedReviewRatings = Record<string, Record<string, StudioReviewRating>>

export interface StudioBriefPayload {
  briefMode?: StudioBriefMode
  brandId: number | null
  brand: string
  projectName: string
  goal: string
  plainBrief?: string
  audienceAction: string
  keyMessage: string
  additionalContext: string
  assetIds?: number[]
  styleGuideId?: number | null
  styleGuideIds?: number[]
  styleGuideNotes?: string
  creativeStyleId?: number | null
  resolution: string
  conceptCount: number
  mediaChannels: string[]
  aspectRatios: string[]
}

export type StudioDotState = 'draft' | 'running' | 'ready' | 'partial' | 'failed' | 'unknown'

export interface StudioProject {
  dotState: StudioDotState | null
  id: number
  slug: string
  brief: StudioBriefPayload
  concepts: StudioConcept[]
  pausedCreativeStyles: StudioPausedCreativeStyle[]
  hasGeneratedConcepts: boolean
  createdAt: string
  updatedAt: string
}

export interface StudioPausedCreativeStyle {
  id: number
  name: string
}

export interface StudioCreativeStylePausePayload {
  creativeStyleId: number
  paused: boolean
}

export interface StudioCreativeStylePauseResponse {
  pausedCreativeStyles: StudioPausedCreativeStyle[]
  brief: StudioBriefPayload
}

export interface StudioProjectListItem {
  id: number
  slug: string
  projectName: string
  goal: string
  conceptCount: number
  hasFinalVariants: boolean
  thumbnailUrl: string | null
  createdAt: string
  updatedAt: string
}

export interface StudioProjectListPagination {
  page: number
  pageSize: number
  totalProjects: number
  totalPages: number
  hasPreviousPage: boolean
  hasNextPage: boolean
}

export interface StudioProjectListResponse {
  projects: StudioProjectListItem[]
  pagination: StudioProjectListPagination
}

export interface StudioProjectResponse {
  project: StudioProject
}

export interface StudioConceptMutationResponse {
  concept: StudioConcept
}

export interface StudioConceptListMutationResponse {
  concepts: StudioConcept[]
}

export interface StudioCreateProjectPayload {
  brief: StudioBriefPayload
}

export interface StudioUpdateProjectBriefPayload {
  brief: StudioBriefPayload
}

export interface StudioSaveConceptsPayload {
  concepts: StudioConcept[]
}

export interface StudioUpdateFormatSelectionPayload {
  conceptId: string
  ratio: string
  activeVariantId: string
}

export interface StudioUpdateFormatPromptPayload {
  conceptId: string
  ratio: string
  promptDraft: string
}

export interface StudioDiscardConceptPayload {
  conceptId: string
}

export interface StudioDiscardBadConceptsResponse extends StudioCreativeStylePauseResponse {
  discardedConceptIds: string[]
}

export interface StudioGenerateConceptsPayload {
  projectSlug: string
  brief: StudioBriefPayload
}

export interface StudioAppendConceptsPayload {
  count: number
}

export type StudioReviewRating = 'good' | 'bad' | null

export interface StudioReviewPayload {
  conceptId: string
  ratio: string
  variantId: string
  rating: StudioReviewRating
}

export interface StudioReviewResponse {
  rating: StudioReviewRating
}

export type StudioVariantMode = 'preview' | 'final'

export interface StudioVariant {
  /** Missing on older backups; treated as unreviewed. */
  reviewRating?: StudioReviewRating
  /** Legacy review regenerations excluded the source without rating it. */
  reviewExcluded?: boolean
  id: string
  label: string
  mode: StudioVariantMode
  prompt: string
  imageUrl: string
  thumbnailUrl: string | null
  imageMimeType?: 'image/jpeg' | 'image/png' | null
  imageFileSize?: number | null
  imageWidth?: number | null
  imageHeight?: number | null
  imageHash?: string | null
  createdAt: string
}

export interface StudioConceptFormat {
  ratio: string
  isPreviewSource: boolean
  promptDraft: string
  generationError: string | null
  variants: StudioVariant[]
  activeVariantId: string | null
}

export interface StudioConcept {
  id: string
  title: string
  subtitle: string
  rationale: string
  creativeStyleId?: number | null
  creativeStyleName?: string | null
  selectedRatio: string
  approvedAt: string | null
  formats: StudioConceptFormat[]
}

export interface StudioConceptResponse {
  concepts: StudioConcept[]
}

export type StudioImageSize = '1K' | '2K' | '4K'

export interface StudioRegenerateVariantPayload {
  fromReview?: boolean
  targetSize?: StudioImageSize
  sourceVariantId?: string
  projectSlug: string
  conceptId: string
  ratio: string
  prompt: string
}

export type StudioFinalizationStrategy = 'reference' | 'prompt'

export interface StudioFinalizeVariantPayload {
  projectSlug: string
  conceptId: string
  ratio: string
  previewVariantId: string
  strategy: StudioFinalizationStrategy
}

export interface StudioConceptSeed {
  creativeStyleId?: number | null
  creativeStyleName?: string | null
  title: string
  subtitle: string
  rationale: string
  variantPrompts: Record<string, string>
}

export interface StudioGeneratePendingFormatsPayload {
  projectSlug: string
  conceptId: string
}

export interface StudioExportSummaryItem {
  conceptId: string
  conceptTitle: string
  ratio: string
  fileName: string
}

export interface StudioExportResponse {
  files: StudioExportSummaryItem[]
}

export interface LibraryImageVersion {
  id: string
  label: string
  mode: StudioVariantMode
  prompt: string
  imageUrl: string
  thumbnailUrl: string | null
  createdAt: string
}

export interface LibraryImageItem {
  id: string
  name: string
  projectSlug: string
  projectName: string
  conceptId: string
  conceptTitle: string
  conceptSubtitle: string
  ratio: string
  currentMode: StudioVariantMode
  createdAt: string
  updatedAt: string
  currentVersionId: string
  versions: LibraryImageVersion[]
  collectionKeys: string[]
}

export interface LibraryFolderItem {
  id: string
  name: string
  projectSlug: string
  imageCount: number
  updatedAt: string
  coverImageUrl: string | null
}

export interface LibraryCollectionItem {
  id: string
  name: string
  imageCount: number
}

export interface LibraryResponse {
  folders: LibraryFolderItem[]
  collections: LibraryCollectionItem[]
  images: LibraryImageItem[]
  pagination: LibraryPagination
  totalVersions: number
}

export interface LibraryPagination {
  page: number
  pageSize: number
  totalImages: number
  totalPages: number
  hasPreviousPage: boolean
  hasNextPage: boolean
}

export interface LibraryImageDetailResponse {
  image: LibraryImageItem
}

import { createError } from 'h3'
import type { StudioConcept, StudioProject, StudioProjectListItem, StudioProjectListResponse } from '../../../shared/types/studio'
import { normalizeStudioBriefPayload } from '../studio/briefs'
import { createDocumentVariantActions } from './variants'
import { createDocumentBulkActions } from './bulk'
import type { openDocumentWorkspace } from './bootstrap'

// This is the replacement repository, not a second write path. Resolve the current
// store for every call so a successful restore cannot leave a closed connection.
export function createDocumentRepository(workspace: ReturnType<typeof openDocumentWorkspace>) {
  const actions = () => createDocumentVariantActions(workspace.store)
  const bulk = () => createDocumentBulkActions(workspace.store)
  function getStudioProjectBySlug(slug: string): StudioProject {
    return workspace.store.get(slug).project
  }
  function getStudioConceptById(target: StudioProject | string, conceptId: string): StudioConcept {
    const project = typeof target === 'string' ? getStudioProjectBySlug(target) : target
    const concept = project.concepts.find(item => item.id === conceptId)
    if (!concept) throw createError({ statusCode: 404, statusMessage: 'Concept not found' })
    return concept
  }
  async function createStudioProject(brief: unknown) {
    return workspace.store.create(brief).project
  }
  function updateStudioProjectBrief(slug: string, brief: unknown) {
    return workspace.store.mutate(slug, project => { project.brief = normalizeStudioBriefPayload(brief) }).project
  }
  function saveStudioConcepts(slug: string, concepts: StudioConcept[]) {
    return workspace.store.replace(slug, concepts).project
  }
  function discardStudioConcept(slug: string, conceptId: string) {
    return workspace.store.mutate(slug, (project, archived) => {
      const index = project.concepts.findIndex(concept => concept.id === conceptId)
      if (index < 0) throw createError({ statusCode: 404, statusMessage: 'Concept not found' })
      archived.push(...project.concepts.splice(index, 1))
    }).project.concepts
  }
  function summary(project: StudioProject, includeThumbnail: boolean): StudioProjectListItem {
    const formats = project.concepts.flatMap(concept => concept.formats.map(format => ({
      format,
      id: Number(workspace.store.formatId(project.slug, concept.id, format.ratio))
    }))).sort((left, right) => left.id - right.id)
    const variants = formats.flatMap(row => row.format.variants)
    const final = variants.find(variant => variant.mode === 'final')
    const fallback = includeThumbnail && !final ? variants[0] : null
    const finalUrl = final?.thumbnailUrl || final?.imageUrl || null
    return {
      id: project.id,
      slug: project.slug,
      projectName: project.brief.projectName,
      goal: project.brief.goal,
      conceptCount: project.concepts.length,
      hasFinalVariants: Boolean(finalUrl),
      thumbnailUrl: includeThumbnail ? finalUrl || fallback?.thumbnailUrl || fallback?.imageUrl || null : null,
      createdAt: project.createdAt,
      updatedAt: project.updatedAt
    }
  }
  function projects(limit?: number, offset = 0) {
    const statement = 'SELECT slug FROM project_documents ORDER BY updated_at DESC,id DESC'
    const rows = limit === undefined ? workspace.database.prepare(statement).all()
      : workspace.database.prepare(statement + ' LIMIT ? OFFSET ?').all(limit, offset)
    return (rows as { slug: string }[]).map(row => getStudioProjectBySlug(row.slug))
  }
  function listStudioProjects() {
    return workspace.database.transaction(() => projects().map(project => summary(project, false)))()
  }
  function listPaginatedStudioProjects(page: number, pageSize = 6): StudioProjectListResponse {
    return workspace.database.transaction(() => {
      const totalProjects = (workspace.database.prepare('SELECT count(*) AS n FROM project_documents').get() as { n: number }).n
      const totalPages = Math.max(1, Math.ceil(totalProjects / pageSize))
      const safePage = Number.isInteger(page) && page > 0 ? Math.min(page, totalPages) : 1
      return {
        projects: projects(pageSize, (safePage - 1) * pageSize).map(project => summary(project, true)),
        pagination: { page: safePage, pageSize, totalProjects, totalPages, hasPreviousPage: safePage > 1, hasNextPage: safePage < totalPages }
      }
    })()
  }
  return {
    createStudioProject,
    getStudioProjectBySlug,
    getStudioConceptById,
    updateStudioProjectBrief,
    saveStudioConcepts,
    discardStudioConcept,
    listStudioProjects,
    listPaginatedStudioProjects,
    appendStudioConcepts: (...args: Parameters<ReturnType<typeof bulk>['append']>) => bulk().append(...args),
    updateStudioConceptSelectedVariant: (...args: Parameters<ReturnType<typeof actions>['select']>) => actions().select(...args),
    updateStudioConceptFormatPrompt: (...args: Parameters<ReturnType<typeof actions>['prompt']>) => actions().prompt(...args),
    saveStudioConceptGeneratedVariants: (...args: Parameters<ReturnType<typeof bulk>['generate']>) => bulk().generate(...args),
    discardBadStudioConcepts: (...args: Parameters<ReturnType<typeof bulk>['discardBad']>) => bulk().discardBad(...args),
    reviewStudioVariant: (...args: Parameters<ReturnType<typeof actions>['review']>) => actions().review(...args)
  }
}

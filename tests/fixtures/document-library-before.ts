import { createError } from 'h3'
import type { LibraryImageItem, LibraryResponse, LibraryCollectionItem } from '../../shared/types/studio'
import type { LibraryQuery } from '../../server/utils/library'
import type { LibraryImageVersion } from '../../shared/types/studio'

type LibraryProject = {
  id: number
  slug: string
  updatedAt: string
  brief: { projectName: string }
  concepts: { id: string, title: string, subtitle: string,
    formats: { ratio: string, activeVariantId: string | null, variants: LibraryImageVersion[] }[] }[]
}
export type LibrarySource = {
  all(): LibraryProject[]
  variantOrder(slug: string, concept: string, ratio: string, variant: string | null): number
  formatId(slug: string, concept: string, ratio: string): string
}

export function createLibrary(store: LibrarySource) {
  function rows() {
    return store.all().flatMap(project => project.concepts.flatMap(concept => concept.formats.map(format => ({
      project,
      concept,
      format,
      id: store.formatId(project.slug, concept.id, format.ratio)
    })))).map(row => ({ ...row, rank: store.variantOrder(row.project.slug, row.concept.id, row.format.ratio, row.format.activeVariantId) }))
  }

  function keys(row: ReturnType<typeof rows>[number]) {
    const result = [`ratio:${row.format.ratio}`]
    if (row.format.variants.some(v => v.mode === 'final')) result.push('artes', `entrega:${row.format.ratio}`)
    if (row.format.variants.some(v => v.mode === 'preview')) result.push('previews-legado', `legado:${row.format.ratio}`)
    return result
  }

  function summary(row: ReturnType<typeof rows>[number], detail = false): LibraryImageItem {
    const current = row.format.variants.find(v => v.id === row.format.activeVariantId)!
    const versions = (detail ? row.format.variants : [current]).map(v => ({
      id: v.id,
      label: v.label,
      mode: v.mode,
      prompt: v.prompt,
      imageUrl: v.imageUrl,
      thumbnailUrl: v.thumbnailUrl,
      createdAt: v.createdAt
    }))
    return {
      id: row.id,
      name: `${row.concept.title} ${row.format.ratio}`,
      projectSlug: row.project.slug,
      projectName: row.project.brief.projectName,
      conceptId: row.concept.id,
      conceptTitle: row.concept.title,
      conceptSubtitle: row.concept.subtitle,
      ratio: row.format.ratio,
      currentMode: current.mode,
      createdAt: detail ? versions.at(-1)!.createdAt : current.createdAt,
      updatedAt: detail ? versions[0]!.createdAt : current.createdAt,
      currentVersionId: current.id,
      versions,
      collectionKeys: keys(row)
    }
  }

  function get(input: LibraryQuery = {}): LibraryResponse {
    const all = rows(), projects = store.all()
    const collections = new Map<string, LibraryCollectionItem>()
    for (const row of all.filter(row => row.format.variants.length)) {
      for (const key of keys(row)) {
        const name = key === 'previews-legado' ? 'Previews' : key.startsWith('legado:') ? `Previews ${row.format.ratio}` : key
        const previous = collections.get(key)
        collections.set(key, { id: key, name, imageCount: (previous?.imageCount || 0) + 1 })
      }
    }
    const latest = (row: typeof all[number]) => row.format.variants.reduce((max, v) => v.createdAt > max ? v.createdAt : max, '')
    const term = input.query?.trim().replace(/[A-Z]/g, char => char.toLowerCase())
    const literal = (value: string) => value.replace(/[A-Z]/g, char => char.toLowerCase())
    const selected = all.filter(row => row.format.variants.some(v => v.id === row.format.activeVariantId)
      && (!input.folder || input.folder === 'all' || row.project.slug === input.folder)
      && (!input.collection || keys(row).includes(input.collection))
      && (!term || [row.project.brief.projectName, row.concept.title, row.concept.subtitle, ...row.format.variants.map(v => v.prompt)].some(text => literal(text).includes(term))))
    selected.sort((left, right) => {
      const primary = input.sort === 'versions' ? right.format.variants.length - left.format.variants.length
        : input.sort === 'project' ? Buffer.compare(Buffer.from(left.project.brief.projectName), Buffer.from(right.project.brief.projectName)) : 0
      return primary || latest(right).localeCompare(latest(left)) || right.rank - left.rank
    })
    const pageSize = Math.max(1, Math.min(100, Math.floor(input.pageSize || 40)))
    const totalImages = selected.length, totalPages = Math.max(1, Math.ceil(totalImages / pageSize))
    const page = Math.min(totalPages, Math.max(1, Math.floor(input.page || 1)))
    return {
      folders: [...projects].sort((a,b) => b.updatedAt.localeCompare(a.updatedAt) || b.id-a.id).map(project => {
        const projectRows = all.filter(row => row.project.slug === project.slug)
        const versions = projectRows.flatMap(row => row.format.variants.map((variant, index) => ({ variant, rank: store.variantOrder(project.slug,row.concept.id,row.format.ratio,variant.id), index })))
          .sort((a,b) => b.variant.createdAt.localeCompare(a.variant.createdAt) || b.rank-a.rank || a.index-b.index)
        const cover = versions[0]?.variant
        return {
          id: project.slug,
          name: project.brief.projectName,
          projectSlug: project.slug,
          imageCount: projectRows.filter(row => row.format.variants.length).length,
          updatedAt: project.updatedAt,
          coverImageUrl: cover ? cover.thumbnailUrl ?? cover.imageUrl : null }
      }),
      collections: [...collections.values()].sort((a,b) => b.imageCount-a.imageCount || a.name.localeCompare(b.name)),
      totalVersions: all.reduce((sum,row) => sum+row.format.variants.length,0),
      images: selected.slice((page-1)*pageSize,page*pageSize).map(row => summary(row)),
      pagination: {
        page,
        pageSize,
        totalImages,
        totalPages,
        hasPreviousPage: page>1,
        hasNextPage: page<totalPages
      }
    }
  }

  function detail(id: string) {
    const row = rows().find(row => row.id === id && row.format.variants.some(v => v.id === row.format.activeVariantId))
    if (!row) throw createError({ statusCode: 404, statusMessage: 'Imagen no encontrada.' })
    return summary(row, true)
  }
  return { get, detail }
}

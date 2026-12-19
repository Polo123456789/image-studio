import { createError } from 'h3'
import type { LibraryImageItem, LibraryResponse, LibraryCollectionItem } from '../../../shared/types/studio'
import type { LibraryQuery } from '../library'

import type { createProjectDocumentStore } from '../documents/store'

export function createDocumentLibrary(store: ReturnType<typeof createProjectDocumentStore>) {
  function rows(snapshot: ReturnType<typeof store.librarySnapshot>) {
    return snapshot.projects.flatMap(project => project.concepts.flatMap(concept => concept.formats.map(format => ({
      project,
      concept,
      format,
      ...snapshot.formatOrder(project.slug, concept.id, format.ratio)
    })))).map(row => ({ ...row, rank: row.variantOrder(row.format.activeVariantId) }))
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
    const snapshot = store.librarySnapshot(), { projects } = snapshot, all = rows(snapshot)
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
        let cover: LibraryImageItem['versions'][number] | undefined, coverRank = 0, coverIndex = 0
        for (const row of projectRows) for (const [index, variant] of row.format.variants.entries()) {
          const order = cover ? variant.createdAt.localeCompare(cover.createdAt) : 1
          if (order < 0) continue
          const rank = row.variantOrder(variant.id)
          if (order > 0 || rank > coverRank || rank === coverRank && index < coverIndex) { cover = variant; coverRank = rank; coverIndex = index }
        }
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
    const row = rows(store.librarySnapshot()).find(row => row.id === id && row.format.variants.some(v => v.id === row.format.activeVariantId))
    if (!row) throw createError({ statusCode: 404, statusMessage: 'Imagen no encontrada.' })
    return summary(row, true)
  }
  return { get, detail }
}

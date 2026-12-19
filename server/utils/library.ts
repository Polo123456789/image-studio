import { documentWorkspace } from '../db/client'
import { createDocumentLibrary } from './studio/library'
export interface LibraryQuery {
  page?: number
  pageSize?: number
  folder?: string
  collection?: string
  query?: string
  sort?: 'recent' | 'versions' | 'project'
}
export function getLibraryData(input: LibraryQuery = {}) {
  return createDocumentLibrary(documentWorkspace.store).get(input)
}
export function getLibraryImageDetail(formatId: number) {
  return createDocumentLibrary(documentWorkspace.store).detail(String(formatId))
}

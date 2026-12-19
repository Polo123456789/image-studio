import { unlink } from 'node:fs/promises'
import { extname } from 'node:path'

export const supportedImageMimeTypes = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif'])

export function slugifyFilePart(value: string) {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\w.-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase()
}

export function uploadExtension(fileName: string, mimeType: string) {
  const existingExtension = extname(fileName).toLowerCase()

  if (existingExtension) {
    return existingExtension
  }

  if (mimeType === 'image/png') return '.png'
  if (mimeType === 'image/webp') return '.webp'
  if (mimeType === 'image/gif') return '.gif'

  return '.jpg'
}

export async function unlinkIfPresent(path: string) {
  try {
    await unlink(path)
  } catch (error) {
    if (!(error instanceof Error) || !('code' in error) || error.code !== 'ENOENT') throw error
  }
}

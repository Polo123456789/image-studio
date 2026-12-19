import { readFile } from 'node:fs/promises'
import { extname } from 'node:path'
import { createError, defineEventHandler, getRouterParam, setHeader } from 'h3'

const imageMimeTypes: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp'
}

interface ImageFileOptions {
  resolvePath: (file: string) => string
  notFound: string
  extraMimeTypes?: Record<string, string>
  nosniff?: boolean
}

export function createImageFileHandler({ resolvePath, notFound, extraMimeTypes, nosniff = true }: ImageFileOptions) {
  return defineEventHandler(async (event) => {
    const file = getRouterParam(event, 'file')?.trim()
    if (!file) throw createError({ statusCode: 404, statusMessage: notFound })

    const path = resolvePath(file)
    const data = await readFile(path).catch(error => {
      if (error.code === 'ENOENT') throw createError({ statusCode: 404, statusMessage: notFound })
      throw error
    })

    const ext = extname(path).toLowerCase()
    setHeader(event, 'Content-Type', extraMimeTypes?.[ext] || imageMimeTypes[ext] || 'application/octet-stream')
    setHeader(event, 'Cache-Control', 'public, max-age=31536000, immutable')
    if (nosniff) setHeader(event, 'X-Content-Type-Options', 'nosniff')
    return data
  })
}

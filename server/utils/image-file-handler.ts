import { readFile } from 'node:fs/promises'
import { extname } from 'node:path'
import { createError, defineEventHandler, getRouterParam, setHeader } from 'h3'

const imageMimeTypes: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp'
}

export function createImageFileHandler(
  prefix: string,
  resolvePath: (url: string) => string,
  notFoundMessage: string,
  extraMimeTypes: Record<string, string> = {},
  options: { nosniff?: boolean } = {}
) {
  return defineEventHandler(async (event) => {
    const requestedFile = getRouterParam(event, 'file')?.trim()
    if (!requestedFile) {
      throw createError({ statusCode: 404, statusMessage: notFoundMessage })
    }
    const filePath = resolvePath(`${prefix}${requestedFile}`)
    try {
      const data = await readFile(filePath)
      const extension = extname(filePath).toLowerCase()
      setHeader(event, 'Content-Type', extraMimeTypes[extension] || imageMimeTypes[extension] || 'application/octet-stream')
      setHeader(event, 'Cache-Control', 'public, max-age=31536000, immutable')
      if (options.nosniff !== false) {
        setHeader(event, 'X-Content-Type-Options', 'nosniff')
      }
      return data
    }
    catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
        throw createError({ statusCode: 404, statusMessage: notFoundMessage })
      }
      throw error
    }
  })
}

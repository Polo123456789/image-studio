import { readFile } from 'node:fs/promises'
import archiver from 'archiver'
import { selectStudioExportImages, type StudioExportScope } from '../../../../../shared/studio-export'

import { resolveAssetFilePath } from '../../../../utils/assets'
import { getStoredImageExtension, inspectStudioImage, readStoredStudioImage } from '../../../../utils/generated-images'
import { getStudioProjectBySlug } from '../../../../utils/studio/repository'

interface ZipEntry {
  fileName: string
  data: Buffer
}

function normalizeFilePart(value: string) {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'concepto'
}

function sanitizeRatio(ratio: string) {
  return ratio
    .replace(/[^0-9]+/g, 'x')
    .replace(/^x+|x+$/g, '') || 'sin-ratio'
}

async function readVariantImage(imageUrl: string) {
  if (imageUrl.startsWith('data:') || imageUrl.startsWith('/uploads/generated/')) {
    return readStoredStudioImage(imageUrl)
  }
  if (imageUrl.startsWith('/uploads/assets/')) return readFile(resolveAssetFilePath(imageUrl))
  throw createError({ statusCode: 500, statusMessage: 'Formato de imagen no soportado.' })
}

function createZip(entries: ZipEntry[]): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const archive = archiver('zip', { zlib: { level: 6 }, forceLocalTime: true })
    const chunks: Buffer[] = []
    const fail = (error: Error) => {
      reject(error)
      archive.abort()
    }
    archive.on('data', (chunk: Buffer) => chunks.push(chunk))
    archive.once('error', fail)
    archive.once('warning', fail)
    archive.once('end', () => resolve(Buffer.concat(chunks)))
    for (const entry of entries) {
      archive.append(entry.data, { name: entry.fileName })
    }
    archive.finalize().catch(fail)
  })
}

export default defineEventHandler(async (event) => {
  const slug = getRouterParam(event, 'slug')?.trim()

  if (!slug) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Missing project slug'
    })
  }

  const project = getStudioProjectBySlug(slug)
  const scope = getQuery(event).scope ?? 'good'
  if (!['good', 'mixed', 'all'].includes(scope as string)) {
    throw createError({ statusCode: 400, statusMessage: 'Selecciona una opción de exportación válida.' })
  }
  const usedFileNames = new Set<string>()
  const entries: ZipEntry[] = []

  for (const { concept, format, variant } of selectStudioExportImages(project.concepts, scope as StudioExportScope)) {
    const data = await readVariantImage(variant.imageUrl)
    const inspected = await inspectStudioImage(data)
    const extension = variant.imageUrl.startsWith('/uploads/generated/')
      ? getStoredImageExtension(variant.imageUrl)
      : inspected.extension
    const baseFileName = `${normalizeFilePart(concept.title)}-${sanitizeRatio(format.ratio)}`
    let fileName = `${baseFileName}${extension}`
    let duplicateIndex = 2

    while (usedFileNames.has(fileName)) {
      fileName = `${baseFileName}-${duplicateIndex}${extension}`
      duplicateIndex += 1
    }

    usedFileNames.add(fileName)
    entries.push({
      fileName,
      data
    })
  }

  if (!entries.length) {
    throw createError({
      statusCode: 400,
      statusMessage: 'No hay artes activos que coincidan con esta opción de exportación.'
    })
  }

  const zipBuffer = await createZip(entries)
  const exportName = `${normalizeFilePart(project.brief.projectName || project.slug)}-conceptos.zip`

  setHeader(event, 'Content-Type', 'application/zip')
  setHeader(event, 'Content-Disposition', `attachment; filename="${exportName}"`)
  setHeader(event, 'Content-Length', zipBuffer.length)
  setHeader(event, 'Cache-Control', 'no-store')

  return zipBuffer
})

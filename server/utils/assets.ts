import { slugifyFilePart, supportedImageMimeTypes, unlinkIfPresent, uploadExtension } from './upload-files'
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { extname, relative, resolve, sep } from 'node:path'

import { GoogleGenAI, Type } from '@google/genai'
import { asc, eq, inArray } from 'drizzle-orm'

import type { AssetRecord, AssetsResponse, AssetUpdatePayload, AssetUploadItem, AssetUploadResponse } from '../../shared/types/assets'
import { db } from '../db/client'
import { assets, brands } from '../db/schema'
import { getBrandOptions } from './brands'
import { getServerAppSettings } from './settings'
import { uploadsRootDirectory } from './storage-paths'

export const assetsDirectory = resolve(uploadsRootDirectory, 'assets')
const assetDescriptionModel = 'gemini-3.5-flash-lite'

export function getAssetRelativeFilePath(storedFileName: string) {
  return `/uploads/assets/${storedFileName}`
}

export function resolveAssetFilePath(fileUrl: string) {
  const prefix = '/uploads/assets/'
  if (!fileUrl.startsWith(prefix)) {
    throw createError({ statusCode: 400, statusMessage: 'Ruta de asset no soportada.' })
  }
  const filePath = resolve(assetsDirectory, fileUrl.slice(prefix.length))
  const pathRelativeToRoot = relative(assetsDirectory, filePath)
  if (!pathRelativeToRoot || pathRelativeToRoot.startsWith('..') || pathRelativeToRoot.includes(`..${sep}`)) {
    throw createError({ statusCode: 400, statusMessage: 'Ruta de asset no permitida.' })
  }
  return filePath
}

function toIsoString(value: Date) {
  return value.toISOString()
}

function normalizeTags(value: string[] | null | undefined) {
  return Array.from(new Set((value || []).map((tag) => tag.trim()).filter(Boolean)))
}

function parseTags(value: string) {
  try {
    const parsed = JSON.parse(value) as unknown

    if (!Array.isArray(parsed)) {
      return []
    }

    return normalizeTags(parsed.filter((item): item is string => typeof item === 'string'))
  }
  catch {
    return []
  }
}

function normalizeAssetRecord(record: {
  asset: typeof assets.$inferSelect
  brand: typeof brands.$inferSelect | null
}): AssetRecord {
  return {
    id: record.asset.id,
    name: record.asset.name,
    originalFileName: record.asset.originalFileName,
    fileUrl: record.asset.filePath,
    mimeType: record.asset.mimeType,
    fileSize: record.asset.fileSize,
    hash: record.asset.hash,
    description: record.asset.description,
    tags: parseTags(record.asset.tags),
    brandId: record.asset.brandId,
    brandName: record.brand?.name ?? null,
    createdAt: toIsoString(record.asset.createdAt),
    updatedAt: toIsoString(record.asset.updatedAt)
  }
}

function buildStoredFileName(hash: string, originalFileName: string, mimeType: string) {
  return `${hash}${uploadExtension(originalFileName, mimeType)}`
}

function ensureBrandExists(brandId: number | null) {
  if (brandId === null) {
    return null
  }

  const brand = db.query.brands.findFirst({
    where: eq(brands.id, brandId)
  }).sync()

  if (!brand) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Selected brand does not exist'
    })
  }

  return brand
}

function parseBrandId(value: string) {
  if (!value.trim()) {
    return null
  }

  const parsed = Number(value)

  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Selected brand is invalid'
    })
  }

  return parsed
}

function isUniqueHashConstraintError(error: unknown) {
  if (typeof error !== 'object' || error === null) {
    return false
  }

  const maybeCode = 'code' in error ? error.code : undefined
  const maybeMessage = 'message' in error ? error.message : undefined

  return maybeCode === 'SQLITE_CONSTRAINT_UNIQUE'
    && typeof maybeMessage === 'string'
    && maybeMessage.includes('assets.hash')
}

function getAssetAiClient() {
  const settings = getServerAppSettings()
  const apiKey = settings.geminiApiKey || process.env.GEMINI_API_KEY

  if (!apiKey) {
    return null
  }

  return new GoogleGenAI({ apiKey })
}

async function describeAssetWithAi(buffer: Buffer, mimeType: string, originalFileName: string) {
  const client = getAssetAiClient()

  if (!client || !supportedImageMimeTypes.has(mimeType)) {
    return {
      description: '',
      tags: [] as string[]
    }
  }

  try {
    const response = await client.models.generateContent({
      model: assetDescriptionModel,
      contents: {
        parts: [
          {
            text: [
              'Analiza este asset visual para una biblioteca interna de generacion de imagenes.',
              'Responde con una descripcion breve en espanol y entre 3 y 8 tags utiles para busqueda.',
              `Nombre de archivo original: ${originalFileName}.`
            ].join(' ')
          },
          {
            inlineData: {
              data: buffer.toString('base64'),
              mimeType
            }
          }
        ]
      },
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            description: { type: Type.STRING },
            tags: {
              type: Type.ARRAY,
              items: { type: Type.STRING }
            }
          },
          required: ['description', 'tags']
        }
      }
    })

    const text = response.text?.trim()

    if (!text) {
      return { description: '', tags: [] as string[] }
    }

    const parsed = JSON.parse(text) as { description?: string, tags?: string[] }

    return {
      description: parsed.description?.trim() || '',
      tags: normalizeTags(parsed.tags)
    }
  }
  catch {
    return {
      description: '',
      tags: [] as string[]
    }
  }
}

function assetRecordsQuery() {
  return db.select({ asset: assets, brand: brands })
    .from(assets)
    .leftJoin(brands, eq(assets.brandId, brands.id))
}

function getAssetRecordById(id: number) {
  const record = assetRecordsQuery()
    .where(eq(assets.id, id))
    .get()

  if (!record) {
    throw createError({
      statusCode: 404,
      statusMessage: 'Asset not found'
    })
  }

  return normalizeAssetRecord(record)
}

export function getAssets(): AssetsResponse {
  const assetRows = assetRecordsQuery()
    .orderBy(asc(assets.brandId), asc(assets.name), asc(assets.id))
    .all()

  return {
    assets: assetRows.map(normalizeAssetRecord),
    brands: getBrandOptions()
  }
}

export function getAssetsByIds(ids: number[]) {
  if (!ids.length) {
    return []
  }

  const rows = assetRecordsQuery()
    .where(inArray(assets.id, ids))
    .all()

  const assetById = new Map(rows.map((row) => [row.asset.id, normalizeAssetRecord(row)]))

  return ids
    .map((id) => assetById.get(id))
    .filter((asset): asset is AssetRecord => Boolean(asset))
}

export async function getAssetInlineDataByIds(ids: number[]) {
  const selectedAssets = getAssetsByIds(ids)

  return Promise.all(selectedAssets.map(async (asset) => {
    const absoluteFilePath = resolveAssetFilePath(asset.fileUrl)
    const buffer = await readFile(absoluteFilePath)

    return {
      asset,
      inlineData: {
        data: buffer.toString('base64'),
        mimeType: asset.mimeType
      }
    }
  }))
}

async function createAssetFromFile(file: File, name: string, brandId: number | null): Promise<AssetUploadItem> {
  if (!file.size) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Asset file is empty'
    })
  }

  const buffer = Buffer.from(await file.arrayBuffer())
  const hash = createHash('sha256').update(buffer).digest('hex')
  const findExisting = () => db.query.assets.findFirst({ where: eq(assets.hash, hash) }).sync()
  const existing = findExisting()
  if (existing) return reuseAsset(existing, brandId)

  const mimeType = file.type || 'application/octet-stream'
  const originalFileName = file.name || 'asset'
  const displayName = name || slugifyFilePart(originalFileName.replace(extname(originalFileName), '')) || 'asset'
  const storedFileName = buildStoredFileName(hash, originalFileName, mimeType)
  const relativeFilePath = getAssetRelativeFilePath(storedFileName)
  const absoluteFilePath = resolve(assetsDirectory, storedFileName)
  const generatedMetadata = await describeAssetWithAi(buffer, mimeType, originalFileName)
  const now = new Date()

  await mkdir(assetsDirectory, { recursive: true })
  await writeFile(absoluteFilePath, buffer)

  try {
    const result = db.insert(assets)
      .values({
        name: displayName,
        originalFileName,
        filePath: relativeFilePath,
        mimeType,
        fileSize: file.size,
        hash,
        description: generatedMetadata.description,
        tags: JSON.stringify(generatedMetadata.tags),
        brandId,
        createdAt: now,
        updatedAt: now
      })
      .returning({ id: assets.id })
      .get()

    return {
      asset: getAssetRecordById(result.id),
      duplicate: false
    }
  }
  catch (error) {
    if (!isUniqueHashConstraintError(error)) {
      throw error
    }

    const concurrentExisting = findExisting()
    if (!concurrentExisting) throw error
    return reuseAsset(concurrentExisting, brandId)
  }
}

export async function createAssetFromUpload(formData: FormData): Promise<AssetUploadResponse> {
  const name = String(formData.get('name') || '').trim()
  const brandValue = String(formData.get('brandId') || '').trim()
  const brandId = parseBrandId(brandValue)
  const uploadedFiles = [
    ...formData.getAll('files'),
    ...(!formData.has('files') ? formData.getAll('file') : [])
  ].filter((value): value is File => value instanceof File)

  if (!uploadedFiles.length) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Asset file is required'
    })
  }

  ensureBrandExists(brandId)

  const uploads: AssetUploadItem[] = []

  for (const [index, file] of uploadedFiles.entries()) {
    const nextName = uploadedFiles.length === 1 && index === 0 ? name : ''
    uploads.push(await createAssetFromFile(file, nextName, brandId))
  }

  return {
    uploads
  }
}

function requireAsset(id: number) {
  const asset = db.query.assets.findFirst({ where: eq(assets.id, id) }).sync()
  if (!asset) throw createError({ statusCode: 404, statusMessage: 'Asset not found' })
  return asset
}

function setAssetBrand(id: number, brandId: number | null) {
  db.update(assets)
    .set({ brandId, updatedAt: new Date() })
    .where(eq(assets.id, id))
    .run()
}

function reuseAsset(existing: typeof assets.$inferSelect, brandId: number | null): AssetUploadItem {
  if (existing.brandId !== brandId) setAssetBrand(existing.id, brandId)
  return { asset: getAssetRecordById(existing.id), duplicate: true }
}

export function updateAsset(id: number, payload: AssetUpdatePayload) {
  requireAsset(id)
  const value = payload?.brandId ?? null
  const brandId = value === null ? null : Number(value)

  if (!Number.isFinite(brandId) && brandId !== null) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Selected brand is invalid'
    })
  }

  ensureBrandExists(brandId)

  setAssetBrand(id, brandId)
  return getAssetRecordById(id)
}

export async function deleteAsset(id: number) {
  const existing = requireAsset(id)
  db.delete(assets)
    .where(eq(assets.id, id))
    .run()

  await unlinkIfPresent(resolveAssetFilePath(existing.filePath))
}

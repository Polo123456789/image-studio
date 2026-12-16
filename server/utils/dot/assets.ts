import { createHash } from 'node:crypto'
import { constants } from 'node:fs'
import { open, realpath } from 'node:fs/promises'
import { relative, resolve, sep } from 'node:path'
import sharp from 'sharp'
import { getSqliteConnection } from '../../db/client'
import { uploadsRootDirectory } from '../storage-paths'
import { fail, type Pin } from './contract'

export interface CatalogAsset {
  id: number, name: string, originalFileName: string, brandId: number | null, brandName: string | null,
  description: string, tags: string[], mimeType: string, hash: string
}
export interface Snapshot { asset: CatalogAsset, metadata: string, inlineData: { data: string, mimeType: string } }
interface Row extends Omit<CatalogAsset, 'tags'> { tags: string, filePath: string }
const select = `SELECT a.id,a.name,a.original_file_name AS originalFileName,a.brand_id AS brandId,b.name AS brandName,
 a.description,a.tags,a.mime_type AS mimeType,a.hash,a.file_path AS filePath FROM assets a LEFT JOIN brands b ON b.id=a.brand_id`
function publicRow(row: Row): CatalogAsset {
  let tags: string[] = []
  try { const v = JSON.parse(row.tags); if (Array.isArray(v)) tags = v.filter(x => typeof x === 'string') } catch {}
  return { id: row.id, name: row.name, originalFileName: row.originalFileName, brandId: row.brandId, brandName: row.brandName, description: row.description, tags, mimeType: row.mimeType, hash: row.hash }
}
export function catalog(query: URLSearchParams) {
  if ([...query.keys()].some(k => !['q', 'brandId', 'after', 'limit'].includes(k) || query.getAll(k).length !== 1)) fail()
  const integer = (key: string, fallback: number, min: number, max = Number.MAX_SAFE_INTEGER) => {
    if (!query.has(key)) return fallback
    const raw = query.get(key)!
    if (!/^\d+$/.test(raw)) fail()
    const value = Number(raw)
    if (!Number.isSafeInteger(value) || value < min || value > max) fail()
    return value
  }
  const q = (query.get('q') ?? '').trim().toLocaleLowerCase()
  if (q.length > 120) fail()
  const after = integer('after', 0, 0), limit = integer('limit', 20, 1, 50)
  const brandId = query.has('brandId') ? integer('brandId', 0, 1) : null
  // Literal Unicode substring, never SQL LIKE wildcard interpretation.
  const rows = getSqliteConnection().prepare(`${select} WHERE a.id > ? ${brandId === null ? '' : 'AND a.brand_id = ?'} ORDER BY a.id`).iterate(...(brandId === null ? [after] : [after, brandId]))
  const matches: CatalogAsset[] = []
  for (const row of rows) {
    const a = publicRow(row as Row)
    if (!q || [a.name, a.originalFileName, a.description, ...a.tags, a.brandName ?? ''].some(v => v.toLocaleLowerCase().includes(q))) matches.push(a)
    if (matches.length > limit) break
  }
  const assets = matches.slice(0, limit)
  return { assets, nextAfter: matches.length > limit ? assets.at(-1)!.id : null }
}
export function assetRow(id: number) { return getSqliteConnection().prepare(`${select} WHERE a.id=?`).get(id) as Row | undefined }
export function assetMetadata(id: number) { const row = assetRow(id); return row ? JSON.stringify(row) : null }
export async function verifiedAsset(pin: Pin, thumbnail = false): Promise<{ snapshot: Snapshot, bytes: Buffer }> {
  const row = assetRow(pin.id)
  if (!row) fail(thumbnail ? 404 : 409, thumbnail ? 'not_found' : 'asset_changed', 'El archivo seleccionado cambió.')
  if (row.hash !== pin.hash) fail(409, 'asset_changed', 'El archivo seleccionado cambió.')
  let bytes: Buffer
  try {
    if (!row.filePath.startsWith('/uploads/assets/')) throw new Error()
    const root = await realpath(resolve(uploadsRootDirectory, 'assets'))
    const path = await realpath(resolve(root, row.filePath.slice('/uploads/assets/'.length)))
    const rel = relative(root, path)
    if (!rel || rel === '..' || rel.startsWith(`..${sep}`) || rel.startsWith(sep)) throw new Error()
    const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW)
    try {
      const stat = await file.stat()
      if (!stat.isFile() || stat.size > 20 * 1024 * 1024) fail(413, 'too_large', 'El archivo supera el límite permitido.')
      // Bounded read even if the original grows after stat.
      bytes = Buffer.alloc(Number(stat.size) + 1)
      const { bytesRead } = await file.read(bytes, 0, bytes.length, 0)
      bytes = bytes.subarray(0, bytesRead)
      if (bytes.length !== stat.size) fail(409, 'asset_changed', 'El archivo seleccionado cambió.')
    } finally { await file.close() }
  } catch (error) {
    if (error instanceof Error && 'status' in error) throw error
    if (thumbnail && error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') fail(404, 'not_found', 'No se encontró la miniatura.')
    fail(409, 'asset_changed', 'El archivo seleccionado cambió.')
  }
  if (createHash('sha256').update(bytes).digest('hex') !== pin.hash) fail(409, 'asset_changed', 'El archivo seleccionado cambió.')
  try {
    const metadata = await sharp(bytes, { limitInputPixels: 40_000_000, pages: 1 }).metadata()
    const mime = ({ jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif' } as Record<string, string>)[metadata.format ?? '']
    if (!mime || mime !== row.mimeType || !metadata.width || !metadata.height || metadata.width * metadata.height > 40_000_000) throw new Error()
    // Fully decode the first frame before accepting the pin.
    await sharp(bytes, { limitInputPixels: 40_000_000, pages: 1 }).resize({ width: 1, height: 1 }).raw().toBuffer()
  } catch { fail(422, 'invalid_reference', 'La referencia no es una imagen compatible.') }
  return { bytes, snapshot: { asset: publicRow(row), metadata: JSON.stringify(row), inlineData: { data: bytes.toString('base64'), mimeType: row.mimeType } } }
}
export async function thumbnail(pin: Pin) {
  const { bytes } = await verifiedAsset(pin, true)
  const result = await sharp(bytes, { limitInputPixels: 40_000_000, pages: 1 }).rotate().resize({ width: 768, height: 768, fit: 'inside', withoutEnlargement: true }).flatten({ background: '#ffffff' }).jpeg({ quality: 80 }).toBuffer()
  if (result.length > 512 * 1024) fail(413, 'too_large', 'La miniatura supera el límite permitido.')
  return result
}

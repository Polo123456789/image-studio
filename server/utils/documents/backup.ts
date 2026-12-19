import Database from 'better-sqlite3'
import archiver from 'archiver'
import unzipper from 'unzipper'
import sharp from 'sharp'
import { createHash, randomUUID } from 'node:crypto'
import { createReadStream, createWriteStream } from 'node:fs'
import { copyFile, lstat, mkdir, mkdtemp, open, readFile, readdir, rename, rm, stat } from 'node:fs/promises'
import { dirname, join, resolve, sep } from 'node:path'
import { tmpdir } from 'node:os'
import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { beginMaintenance, endMaintenance } from '../maintenance'
import { createProjectDocumentStore } from './store'
import { normalizeStudioBriefPayload, validateStudioConcepts } from '../studio/briefs'
import type { StudioProject } from '../../../shared/types/studio'

type Manifest = { app: string, version: number, schema: string, files: Record<string, string> }
type Hooks = {
  databaseFile?: string
  uploadsDirectory?: string
  close: () => void
  reopen: () => void
  checkpoint?: (stage: string) => void
  initializeCatalog?: (db: Database.Database) => void
  validateCatalog?: (db: Database.Database, checkFile: (url: string, prefix: string, expectedHash?: string) => Promise<void>) => Promise<void>
}
function configuredLimit(name: string, fallback: number) {
  const parsed = Number(process.env[name])
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback
}
export const backupUploadLimit = configuredLimit('IMAGE_STUDIO_BACKUP_MAX_BYTES', 2 * 1024 ** 3)
const maximum = configuredLimit('IMAGE_STUDIO_BACKUP_MAX_EXPANDED_BYTES', 10 * 1024 ** 3)
const maximumEntries = configuredLimit('IMAGE_STUDIO_BACKUP_MAX_ENTRIES', 100000)
async function hash(path: string) {
  const value = createHash('sha256')
  for await (const chunk of createReadStream(path)) value.update(chunk)
  return value.digest('hex')
}
export function documentSchemaHash(db: Database.Database) {
  return createHash('sha256').update(JSON.stringify(db.prepare("SELECT type,name,tbl_name,sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type,name").all())).digest('hex')
}
function safe(root: string, name: string) {
  if (!name || name.includes('\\') || name.includes('\0') || name.startsWith('/') || name.split('/').includes('..')
    || !(name === 'manifest.json' || name === 'db/local.db' || name.startsWith('uploads/'))) throw Error('Unsafe backup path')
  const target = resolve(root, name)
  if (!target.startsWith(resolve(root) + sep)) throw Error('Unsafe backup path')
  return target
}
async function rejectLinks(root: string, target: string) {
  let path = target
  while (path.startsWith(resolve(root))) {
    const info = await lstat(path).catch(error => { if (error.code === 'ENOENT') return null; throw error })
    if (info?.isSymbolicLink()) throw Error('Symbolic links are not allowed')
    if (path === resolve(root)) break
    path = dirname(path)
  }
}
async function replace(source: string, target: string) {
  await mkdir(dirname(target), { recursive: true })
  const temporary = target + '.' + randomUUID() + '.document-restore'
  await pipeline(createReadStream(source), createWriteStream(temporary, { flags: 'wx' }))
  const handle = await open(temporary, 'r+')
  try { await handle.sync() } finally { await handle.close() }
  await rename(temporary, target)
  const directory = await open(dirname(target), 'r')
  try { await directory.sync() } finally { await directory.close() }
}

export function createDocumentBackups(root: string, hooks: Hooks) {
  const database = hooks.databaseFile || join(root, 'db/local.db')
  const uploads = resolve(hooks.uploadsDirectory || join(root, 'uploads'))
  function live(name: string) {
    if (name === 'uploads') return uploads
    safe(root, name)
    return name.startsWith('uploads/') ? resolve(uploads, name.slice('uploads/'.length)) : safe(root, name)
  }
  async function validate(stage: string, manifest: Manifest) {
    if (manifest.app !== 'image-studio-documents' || manifest.version !== 1 || !manifest.files || !manifest.files['db/local.db']) throw Error('Invalid current manifest')
    for (const [name, expected] of Object.entries(manifest.files)) {
      if (await hash(safe(stage, name)) !== expected) throw Error('Backup hash mismatch')
    }
    const expected = new Database(':memory:')
    createProjectDocumentStore(expected)
    hooks.initializeCatalog?.(expected)
    const incoming = new Database(join(stage, 'db/local.db'), { readonly: true })
    try {
      if (documentSchemaHash(incoming) !== documentSchemaHash(expected) || documentSchemaHash(incoming) !== manifest.schema
        || incoming.pragma('integrity_check', { simple: true }) !== 'ok' || (incoming.pragma('foreign_key_check') as unknown[]).length) throw Error('Invalid current database')
      let references = 0, formatReferences = 0
      for (const row of incoming.prepare('SELECT slug,document FROM project_documents').all() as { slug: string, document: string }[]) {
        const doc = JSON.parse(row.document) as Pick<StudioProject, 'brief' | 'concepts'> & { archivedConcepts?: StudioProject['concepts'] }
        normalizeStudioBriefPayload(doc.brief)
        validateStudioConcepts(doc.concepts)
        validateStudioConcepts(doc.archivedConcepts || [])
        const concepts = [...doc.concepts, ...(doc.archivedConcepts || [])]
        if (new Set(concepts.map(concept => concept.id)).size !== concepts.length) throw Error('Duplicate concept identity')
        for (const concept of concepts) {
          if (hooks.initializeCatalog && concept.creativeStyleId != null
            && !incoming.prepare('SELECT 1 FROM creative_styles WHERE id=?').get(concept.creativeStyleId)) throw Error('Missing creative style')
          if (new Set(concept.formats.map(format => format.ratio)).size !== concept.formats.length) throw Error('Duplicate format identity')
          for (const format of concept.formats) {
            formatReferences++
            if (!incoming.prepare('SELECT 1 FROM document_format_order WHERE project_slug=? AND concept_id=? AND ratio=?').get(row.slug,concept.id,format.ratio)) throw Error('Missing format identity')
            for (const variant of format.variants) {
          references++
          if (!incoming.prepare('SELECT 1 FROM document_variant_order WHERE project_slug=? AND concept_id=? AND ratio=? AND variant_id=?').get(row.slug,concept.id,format.ratio,variant.id)) throw Error('Missing variant ordinal')
          const original = variant.imageUrl, thumbnail = variant.thumbnailUrl
          if (!original.startsWith('/uploads/generated/') || !thumbnail?.startsWith('/uploads/generated/')) throw Error('Invalid image reference')
          const originalPath = safe(stage, original.slice(1)), thumbnailPath = safe(stage, thumbnail.slice(1))
          const [metadata, preview, file] = await Promise.all([sharp(originalPath).metadata(), sharp(thumbnailPath).metadata(), stat(originalPath)])
          const mime = metadata.format === 'png' ? 'image/png' : metadata.format === 'jpeg' ? 'image/jpeg' : null
          if (!manifest.files[original.slice(1)] || !manifest.files[thumbnail.slice(1)] || await hash(originalPath) !== variant.imageHash
            || mime !== variant.imageMimeType || file.size !== variant.imageFileSize || metadata.width !== variant.imageWidth || metadata.height !== variant.imageHeight
            || preview.format !== 'webp' || !preview.width || !preview.height || preview.width > 512 || preview.height > 512) throw Error('Invalid image metadata')
            }
          }
        }
      }
      if ((incoming.prepare('SELECT count(*) AS n FROM document_format_order').get() as { n: number }).n !== formatReferences) throw Error('Orphan format identity')
      if ((incoming.prepare('SELECT count(*) AS n FROM document_variant_order').get() as { n: number }).n !== references) throw Error('Orphan variant ordinals')
      await hooks.validateCatalog?.(incoming, async (url, prefix, expectedHash) => {
        if (!url.startsWith(prefix) || !manifest.files[url.slice(1)]) throw Error('Invalid catalog file reference')
        const path = safe(stage, url.slice(1))
        if (expectedHash && await hash(path) !== expectedHash) throw Error('Catalog file hash mismatch')
        await stat(path)
      })
    } finally { incoming.close(); expected.close() }
  }

  async function exportZip(destination: string) {
    await beginMaintenance('backup')
    let stage = ''
    let guard: Database.Database | undefined
    try {
      stage = await mkdtemp(join(tmpdir(), 'document-export-'))
      guard = new Database(database)
      guard.exec('BEGIN IMMEDIATE')
      await mkdir(join(stage, 'db'))
      const reader = new Database(database, { readonly: true })
      try { await reader.backup(join(stage, 'db/local.db')) } finally { reader.close() }
      hooks.checkpoint?.('snapshot')
      const manifest: Manifest = { app: 'image-studio-documents', version: 1, schema: documentSchemaHash(guard), files: {} }
      manifest.files['db/local.db'] = await hash(join(stage, 'db/local.db'))
      async function walk(path: string) {
        for (const entry of await readdir(live(path), { withFileTypes: true })) {
          const name = `${path}/${entry.name}`, source = live(name)
          if (entry.isDirectory()) { await walk(name); continue }
          if (!entry.isFile()) throw Error('Unsupported upload entry')
          const target = safe(stage, name)
          await mkdir(dirname(target), { recursive: true })
          await copyFile(source, target)
          manifest.files[name] = await hash(target)
        }
      }
      await rejectLinks(uploads, uploads)
      await walk('uploads')
      await validate(stage, manifest)
      const entries = Object.keys(manifest.files)
      if (entries.length + 1 > maximumEntries || (await Promise.all(entries.map(name => stat(safe(stage,name))))).reduce((n,s) => n+s.size,Buffer.byteLength(JSON.stringify(manifest))) > maximum) throw Error('Backup limit exceeded')
      const output = createWriteStream(destination, { flags: 'wx' }), archive = archiver('zip', { zlib: { level: 6 } })
      const done = pipeline(archive, output)
      archive.on('warning', error => archive.destroy(error))
      archive.append(JSON.stringify(manifest), { name: 'manifest.json' })
      for (const name of entries) archive.file(safe(stage,name), { name })
      await Promise.all([archive.finalize(), done])
    } finally {
      if (guard?.inTransaction) guard.exec('ROLLBACK')
      guard?.close()
      try { if (stage) await rm(stage, { recursive: true, force: true }) }
      finally { endMaintenance('backup') }
    }
  }

  async function restoreZip(source: string) {
    await beginMaintenance('restore')
    let stage = ''
    const added: string[] = []
    let closed = false
    try {
      stage = await mkdtemp(join(tmpdir(), 'document-import-'))
      if ((await stat(source)).size > backupUploadLimit) throw Error('Archive too large')
      const archive = await unzipper.Open.file(source), names = new Set<string>()
      if (archive.files.length > maximumEntries) throw Error('Too many entries')
      let expanded = 0
      for (const entry of archive.files) {
        const target = safe(stage, entry.path)
        if (names.has(entry.path) || ((entry.externalFileAttributes >>> 16) & 0o170000) === 0o120000) throw Error('Duplicate or symbolic entry')
        names.add(entry.path)
        if (entry.type === 'Directory') { await mkdir(target, { recursive: true }); continue }
        await mkdir(dirname(target), { recursive: true })
        const limit = new Transform({ transform(chunk, _, callback) { expanded += chunk.length; callback(expanded > maximum ? Error('Expanded limit exceeded') : null, chunk) } })
        await pipeline(entry.stream(), limit, createWriteStream(target, { flags: 'wx' }))
      }
      if ((await stat(join(stage,'manifest.json'))).size > 1024 ** 2) throw Error('Manifest too large')
      const manifest = JSON.parse(await readFile(join(stage,'manifest.json'),'utf8')) as Manifest
      const actual = [...names].filter(name => name !== 'manifest.json' && !name.endsWith('/')).sort()
      if (JSON.stringify(actual) !== JSON.stringify(Object.keys(manifest.files).sort())) throw Error('Archive inventory mismatch')
      await validate(stage, manifest)
      const rollback = join(stage, 'rollback.db'), reader = new Database(database, { readonly: true })
      try { await reader.backup(rollback) } finally { reader.close() }
      closed = true; hooks.close()
      try {
        for (const name of Object.keys(manifest.files).filter(name => name.startsWith('uploads/'))) {
          const target = live(name)
          await rejectLinks(uploads,target)
          const existing = await stat(target).catch(error => { if (error.code === 'ENOENT') return null; throw error })
          if (existing) { if (await hash(target) !== manifest.files[name]) throw Error('Existing upload conflict'); continue }
          added.push(target)
          await replace(safe(stage,name),target)
        }
        await rm(database+'-wal',{force:true}); await rm(database+'-shm',{force:true})
        await replace(join(stage,'db/local.db'),database)
        hooks.checkpoint?.('replaced')
        hooks.reopen()
        closed = false
      } catch (error) {
        hooks.close()
        await rm(database+'-wal',{force:true}); await rm(database+'-shm',{force:true})
        await replace(rollback,database)
        for (const target of added) await rm(target,{force:true})
        throw error
      }
    } finally {
      try { if (closed) hooks.reopen() }
      finally {
        try { if (stage) await rm(stage,{recursive:true,force:true}) }
        finally { endMaintenance('restore') }
      }
    }
  }
  return { exportZip, restoreZip }
}

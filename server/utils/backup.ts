import { createWriteStream } from 'node:fs'
import { mkdtemp, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import Busboy from 'busboy'
import type { H3Event } from 'h3'
import { documentWorkspace } from '../db/client'
import { getMaintenanceState } from './maintenance'
import { backupUploadLimit as maxBackupUploadBytes } from './documents/backup'

const backupTempPrefix = join(tmpdir(), 'image-studio-backup-')
export interface StagedBackupFile {
  filePath: string
  name: string
  size: number
  cleanup: () => Promise<void>
}
export function getBackupRestoreState() {
  return { restoreInProgress: getMaintenanceState().maintenanceKind === 'restore' }
}
export async function createFullBackupArchive() {
  const root = await mkdtemp(backupTempPrefix)
  const filePath = join(root, 'backup.zip')
  try {
    await documentWorkspace.backups.exportZip(filePath)
    const size = (await stat(filePath)).size
    if (size > maxBackupUploadBytes) throw createError({ statusCode: 413, statusMessage: 'El estudio supera el limite configurado para backups.' })
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').replace('T', '_').replace('Z', '')
    return { fileName: `image-studio-backup-${stamp}.zip`, filePath, size, cleanup: () => rm(root, { recursive: true, force: true }) }
  } catch (error) { await rm(root, { recursive: true, force: true }); throw error }
}
export async function importFullBackupArchive(file: File | StagedBackupFile) {
  let root = ''
  try {
    let path: string
    if ('filePath' in file) path = file.filePath
    else {
      root = await mkdtemp(backupTempPrefix)
      path = join(root, 'incoming.zip')
      await pipeline(Readable.from(file.stream() as unknown as AsyncIterable<Uint8Array>), createWriteStream(path, { flags: 'wx' }))
    }
    if ((await stat(path)).size > maxBackupUploadBytes) throw createError({ statusCode: 400, statusMessage: 'El backup supera el tamano maximo configurado.' })
    await documentWorkspace.backups.restoreZip(path)
  } catch (error) {
    if (error && typeof error === 'object' && ('statusCode' in error || 'code' in error)) throw error
    throw createError({ statusCode: 400, statusMessage: 'El backup no es valido o no es compatible con esta version del estudio.' })
  } finally { if (root) await rm(root, { recursive: true, force: true }) }
}

export async function stageBackupFileFromRequest(event: H3Event): Promise<StagedBackupFile> {
  const workingRootPath = await mkdtemp(backupTempPrefix)
  const filePath = join(workingRootPath, 'upload.zip')

  try {
    const parser = Busboy({
      headers: event.node.req.headers,
      limits: { files: 1, fileSize: maxBackupUploadBytes, fields: 4, parts: 5 }
    })
    let fileName = ''
    let fileSize = 0
    let fileCount = 0
    let uploadError: Error | null = null
    const writes: Array<Promise<void>> = []

    await new Promise<void>((resolveUpload, rejectUpload) => {
      parser.on('file', (fieldName, fileStream, info) => {
        fileCount += 1
        if (fieldName !== 'backup' || fileCount > 1) {
          uploadError = createError({ statusCode: 400, statusMessage: 'El formulario de backup no es valido.' })
          fileStream.resume()
          return
        }
        fileName = info.filename
        const countBytes = new Transform({
          transform(chunk, _encoding, callback) {
            fileSize += chunk.length
            callback(null, chunk)
          }
        })
        fileStream.once('limit', () => {
          uploadError = createError({ statusCode: 400, statusMessage: 'El backup supera el tamano maximo configurado.' })
        })
        writes.push(pipeline(fileStream, countBytes, createWriteStream(filePath, { flags: 'wx' })))
      })
      parser.once('filesLimit', () => {
        uploadError = createError({ statusCode: 400, statusMessage: 'Solo se permite un archivo de backup.' })
      })
      parser.once('partsLimit', () => {
        uploadError = createError({ statusCode: 400, statusMessage: 'El formulario de backup supera los limites permitidos.' })
      })
      parser.once('error', rejectUpload)
      parser.once('finish', () => {
        Promise.all(writes).then(() => resolveUpload(), rejectUpload)
      })
      event.node.req.pipe(parser)
    })

    if (uploadError) throw uploadError
    if (fileCount !== 1 || !fileSize) {
      throw createError({ statusCode: 400, statusMessage: 'Selecciona un archivo de backup valido.' })
    }
    if (!fileName.toLowerCase().endsWith('.zip')) {
      throw createError({ statusCode: 400, statusMessage: 'El archivo debe ser un ZIP exportado por Image Studio.' })
    }

    return {
      filePath,
      name: fileName,
      size: fileSize,
      cleanup: () => rm(workingRootPath, { recursive: true, force: true })
    }
  }
  catch (error) {
    await rm(workingRootPath, { recursive: true, force: true })
    throw error
  }
}

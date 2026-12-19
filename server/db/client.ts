import { resolve } from 'node:path'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import * as schema from './schema'
import { openDocumentWorkspace } from '../utils/documents/bootstrap'
import { uploadsRootDirectory } from '../utils/storage-paths'

export const sqliteFilePath = resolve(process.cwd(), process.env.IMAGE_STUDIO_DB_PATH || 'server/db/local.db')
let currentDb: ReturnType<typeof drizzle<typeof schema>>
export const documentWorkspace = openDocumentWorkspace(process.cwd(), {
  databaseFile: sqliteFilePath,
  uploadsDirectory: uploadsRootDirectory,
  migrationsFolder: resolve('server/db/migrations'),
  afterOpen: database => { currentDb = drizzle(database, { schema }) }
})
export const db = new Proxy({} as typeof currentDb, {
  get(_target, property) {
    const value = Reflect.get(currentDb, property)
    return typeof value === 'function' ? value.bind(currentDb) : value
  },
  has: (_target, property) => property in currentDb,
  ownKeys: () => Reflect.ownKeys(currentDb),
  getOwnPropertyDescriptor(_target, property) {
    const descriptor = Object.getOwnPropertyDescriptor(currentDb, property)
    return descriptor ? { ...descriptor, configurable: true } : undefined
  }
})
export function closeDbConnection() { documentWorkspace.close() }
export function reopenDbConnection() { documentWorkspace.reopen() }
export function resetDbConnection() { closeDbConnection(); reopenDbConnection() }

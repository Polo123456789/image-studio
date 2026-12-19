import Database from 'better-sqlite3'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import { mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { createProjectDocumentStore, initializeProjectDocumentSchema } from './store'
import { createCurrentCatalogBackupAdapter } from './catalog'
import { createDocumentBackups, documentSchemaHash } from './backup'

type Store = ReturnType<typeof createProjectDocumentStore>
type Options = {
  migrationsFolder: string
  databaseFile?: string
  uploadsDirectory?: string
  beforeClose?: () => void
  afterOpen?: (database: Database.Database, store: Store) => void
  checkpoint?: (stage: string) => void
}

// Derive catalog DDL from trusted application migrations, never from an archive.
// No normalized project table is created in the persistent document database.
export function openDocumentWorkspace(root: string, options: Options) {
  const canonical = new Database(':memory:')
  let statements: string[]
  try {
    migrate(drizzle(canonical), { migrationsFolder: options.migrationsFolder })
    const tables = ['app_settings', 'assets', 'brands', 'creative_styles', 'style_guides']
    statements = (canonical.prepare(`SELECT sql FROM sqlite_master
      WHERE tbl_name IN (${tables.map(() => '?').join(',')}) AND sql IS NOT NULL
      ORDER BY CASE type WHEN 'table' THEN 0 ELSE 1 END, name`).all(...tables) as { sql: string }[]).map(row => row.sql)
  } finally { canonical.close() }
  const catalog = createCurrentCatalogBackupAdapter(statements)
  const expected = new Database(':memory:')
  let expectedHash: string
  try {
    initializeProjectDocumentSchema(expected)
    catalog.initializeCatalog(expected)
    expectedHash = documentSchemaHash(expected)
  } finally { expected.close() }
  const filename = options.databaseFile || join(root, 'db/local.db')
  const uploads = options.uploadsDirectory || join(root, 'uploads')
  mkdirSync(dirname(filename), { recursive: true })
  let database: Database.Database
  let store: Store

  function reopen() {
    const candidate = new Database(filename)
    try {
      const occupied = candidate.prepare("SELECT 1 FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' LIMIT 1").get()
      if (occupied && documentSchemaHash(candidate) !== expectedHash) throw Error('Unsupported document workspace schema')
      if (candidate.pragma('integrity_check', { simple: true }) !== 'ok'
        || (candidate.pragma('foreign_key_check') as unknown[]).length) throw Error('Invalid document workspace')
      candidate.pragma('journal_mode = WAL')
      candidate.pragma('synchronous = FULL')
      candidate.pragma('foreign_keys = ON')
      candidate.pragma('busy_timeout = 5000')
      if (!occupied) candidate.transaction(() => {
        // Another process may have completed the same fresh installation while
        // this connection waited for SQLite's writer lock.
        if (candidate.prepare("SELECT 1 FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' LIMIT 1").get()) {
          if (documentSchemaHash(candidate) !== expectedHash) throw Error('Unsupported document workspace schema')
          return
        }
        initializeProjectDocumentSchema(candidate)
        catalog.initializeCatalog(candidate)
        options.checkpoint?.('initialized')
      }).immediate()
      database = candidate
      store = createProjectDocumentStore(candidate)
      mkdirSync(uploads, { recursive: true })
      options.afterOpen?.(database, store)
    } catch (error) {
      if (candidate.open) candidate.close()
      throw error
    }
  }
  function close() {
    try { options.beforeClose?.() }
    finally { if (database?.open) database.close() }
  }
  reopen()
  const backups = createDocumentBackups(root, { ...catalog, close, reopen, checkpoint: options.checkpoint, databaseFile: filename, uploadsDirectory: uploads })
  return { get database() { return database }, get store() { return store }, close, reopen, backups }
}

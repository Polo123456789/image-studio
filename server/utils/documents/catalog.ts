import type Database from 'better-sqlite3'

// SQL comes from a trusted clean installation, never from an uploaded manifest.
// Business CRUD remains in the existing settings/assets/brands/style modules.
export function createCurrentCatalogBackupAdapter(canonicalSql: readonly string[]) {
  return {
    initializeCatalog(db: Database.Database) {
      for (const statement of canonicalSql) db.exec(statement)
    },
    async validateCatalog(db: Database.Database, checkFile: (url: string, prefix: string, hash?: string) => Promise<void>) {
      const assets = db.prepare('SELECT file_path, hash FROM assets').all() as { file_path: string, hash: string }[]
      for (const asset of assets) await checkFile(asset.file_path, '/uploads/assets/', asset.hash)
      const references = db.prepare('SELECT reference_image_path FROM creative_styles WHERE reference_image_path IS NOT NULL').all() as { reference_image_path: string }[]
      for (const reference of references) await checkFile(reference.reference_image_path, '/uploads/creative-styles/')
    }
  }
}

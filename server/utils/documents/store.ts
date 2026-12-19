import type Database from 'better-sqlite3'
import { createError } from 'h3'
import type { StudioProject } from '../../../shared/types/studio'
import { normalizeStudioBriefPayload, validateStudioConcepts } from '../studio/briefs'
import { documentTimestamp, replaceDocumentConcepts } from './replace'

type Row = {
  id: number
  slug: string
  revision: number
  document: string
  created_at: string
  updated_at: string
}
export type ProjectDocument = { project: StudioProject, revision: number, archivedConcepts: StudioProject['concepts'] }

export function initializeProjectDocumentSchema(db: Database.Database) {
  db.exec(`CREATE TABLE IF NOT EXISTS project_documents (
    id INTEGER PRIMARY KEY,
    slug TEXT NOT NULL UNIQUE,
    revision INTEGER NOT NULL DEFAULT 1 CHECK(revision > 0),
    document TEXT NOT NULL CHECK(json_valid(document)),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`)
  db.exec(`CREATE TABLE IF NOT EXISTS document_variant_order (
    ordinal INTEGER PRIMARY KEY AUTOINCREMENT,
    project_slug TEXT NOT NULL REFERENCES project_documents(slug) ON DELETE CASCADE,
    concept_id TEXT NOT NULL,
    ratio TEXT NOT NULL,
    variant_id TEXT NOT NULL,
    UNIQUE(project_slug, concept_id, ratio, variant_id)
  )`)
  db.exec(`CREATE TABLE IF NOT EXISTS document_format_order (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_slug TEXT NOT NULL REFERENCES project_documents(slug) ON DELETE CASCADE,
    concept_id TEXT NOT NULL,
    ratio TEXT NOT NULL,
    UNIQUE(project_slug, concept_id, ratio)
  )`)

}

// Isolated schema: no production connection, route registration or default path.
export function createProjectDocumentStore(db: Database.Database) {
  db.pragma('journal_mode = WAL')
  db.pragma('synchronous = FULL')
  db.pragma('busy_timeout = 5000')
  db.pragma('foreign_keys = ON')
  initializeProjectDocumentSchema(db)

  const findFormat = db.prepare('SELECT id FROM document_format_order WHERE project_slug=? AND concept_id=? AND ratio=?')
  const insertFormat = db.prepare('INSERT INTO document_format_order(project_slug,concept_id,ratio) VALUES(?,?,?)')
  function formatId(slug: string, concept: string, ratio: string) {
    const row = findFormat.get(slug, concept, ratio) as { id: number } | undefined
    if (!row) throw Error('Missing format identity')
    return String(row.id)
  }

  const findOrdinal = db.prepare('SELECT ordinal FROM document_variant_order WHERE project_slug=? AND concept_id=? AND ratio=? AND variant_id=?')
  const insertOrdinal = db.prepare('INSERT INTO document_variant_order(project_slug,concept_id,ratio,variant_id) VALUES(?,?,?,?)')
  function ordinal(slug: string, concept: string, ratio: string, variant: string | null) {
    return (findOrdinal.get(slug, concept, ratio, variant || '') as { ordinal: number } | undefined)?.ordinal || 0
  }

  function decode(row: Row): ProjectDocument {
    const content = JSON.parse(row.document) as Pick<StudioProject, 'brief' | 'concepts'> & { archivedConcepts?: StudioProject['concepts'] }
    const brief = normalizeStudioBriefPayload(content.brief)
    return {
      project: {
        id: row.id,
        slug: row.slug,
        brief,
        concepts: content.concepts,
        createdAt: row.created_at,
        updatedAt: row.updated_at
      },
      revision: row.revision,
      archivedConcepts: content.archivedConcepts || []
    }
  }

  function get(slug: string): ProjectDocument {
    const row = db.prepare('SELECT * FROM project_documents WHERE slug = ?').get(slug) as Row | undefined
    if (!row) throw createError({ statusCode: 404, statusMessage: 'Studio project not found' })
    return decode(row)
  }

  function create(brief: unknown): ProjectDocument {
    return db.transaction(() => {
      const normalized = normalizeStudioBriefPayload(brief)
      const base = normalized.projectName.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'proyecto'
      for (let index = 0; index < 1000; index++) {
        const slug = index ? `${base}-${index + 1}` : base
        if (db.prepare('SELECT 1 FROM project_documents WHERE slug = ?').get(slug)) continue
        const now = documentTimestamp()
        db.prepare('INSERT INTO project_documents(slug,document,created_at,updated_at) VALUES(?,?,?,?)')
          .run(slug, JSON.stringify({ brief: normalized, concepts: [] }), now, now)
        return get(slug)
      }
      throw createError({ statusCode: 500, statusMessage: 'Could not generate a unique studio project slug' })
    }).immediate()
  }

  function register(slug: string, concept: string, ratio: string, variant: string) {
    if (!db.inTransaction) throw new TypeError('Variant order requires a transaction')
    if (!ordinal(slug, concept, ratio, variant)) insertOrdinal.run(slug, concept, ratio, variant)
  }

  // Always read the latest document while holding SQLite's writer lock. A client
  // replacing an older snapshot must supply its revision, never overwrite it.
  function mutate(slug: string, edit: (project: StudioProject, archived: StudioProject['concepts'], registerVariant: (concept: string, ratio: string, variant: string) => void) => void, expectedRevision?: number, touch = true): ProjectDocument {
    return db.transaction(() => {
      const current = get(slug)
      if (expectedRevision !== undefined && current.revision !== expectedRevision) {
        throw createError({ statusCode: 409, statusMessage: 'Project document changed; reload before saving' })
      }
      const result: unknown = edit(current.project, current.archivedConcepts, (concept, ratio, variant) => register(slug, concept, ratio, variant))
      if (result && typeof (result as Promise<unknown>).then === 'function') {
        throw new TypeError('Project transaction callbacks must be synchronous')
      }
      normalizeStudioBriefPayload(current.project.brief)
      validateStudioConcepts([...current.project.concepts, ...current.archivedConcepts])
      const retained = new Set<string>()
      const retainedFormats = new Set<string>()
      for (const concept of [...current.project.concepts, ...current.archivedConcepts]) {
        concept.approvedAt = concept.approvedAt ? documentTimestamp(concept.approvedAt) : null
        if (concept.creativeStyleId != null && !db.prepare('SELECT 1 FROM creative_styles WHERE id=?').get(concept.creativeStyleId)) throw Error('Missing creative style')
        for (const format of concept.formats) {
          retainedFormats.add(JSON.stringify([concept.id, format.ratio]))
          if (!findFormat.get(slug, concept.id, format.ratio)) insertFormat.run(slug, concept.id, format.ratio)
          for (const variant of format.variants) {
            variant.createdAt = documentTimestamp(variant.createdAt)
            retained.add(JSON.stringify([concept.id, format.ratio, variant.id]))
            register(slug, concept.id, format.ratio, variant.id)
          }
          format.variants.sort((a,b) => b.createdAt.localeCompare(a.createdAt)
            || ordinal(slug,concept.id,format.ratio,b.id)-ordinal(slug,concept.id,format.ratio,a.id))
        }
      }
      const orders = db.prepare('SELECT ordinal,concept_id,ratio,variant_id FROM document_variant_order WHERE project_slug=?').all(slug) as { ordinal: number, concept_id: string, ratio: string, variant_id: string }[]
      for (const order of orders) {
        if (!retained.has(JSON.stringify([order.concept_id, order.ratio, order.variant_id]))) db.prepare('DELETE FROM document_variant_order WHERE ordinal=?').run(order.ordinal)
      }
      const formatOrders = db.prepare('SELECT id,concept_id,ratio FROM document_format_order WHERE project_slug=?').all(slug) as { id: number, concept_id: string, ratio: string }[]
      for (const order of formatOrders) {
        if (!retainedFormats.has(JSON.stringify([order.concept_id, order.ratio]))) db.prepare('DELETE FROM document_format_order WHERE id=?').run(order.id)
      }
      const document = { brief: current.project.brief, concepts: current.project.concepts, archivedConcepts: current.archivedConcepts }
      const updated = db.prepare(`UPDATE project_documents SET document=?, revision=revision+1, updated_at=?
        WHERE slug=? AND revision=?`).run(JSON.stringify(document), touch ? documentTimestamp() : current.project.updatedAt, slug, current.revision)
      if (updated.changes !== 1) throw createError({ statusCode: 409, statusMessage: 'Project document changed' })
      return get(slug)
    }).immediate()
  }

  function replace(slug: string, concepts: StudioProject['concepts'], revision?: number, brief?: unknown) {
    const normalized = validateStudioConcepts(concepts)
    const normalizedBrief = brief === undefined ? undefined : normalizeStudioBriefPayload(brief)
    return mutate(slug, (project, archived, registerVariant) => {
      if (normalizedBrief) project.brief = normalizedBrief
      replaceDocumentConcepts(project.concepts, archived, normalized)
      for (const concept of normalized) {
        for (const format of concept.formats) for (const variant of format.variants) registerVariant(concept.id, format.ratio, variant.id)
      }
    }, revision)
  }

  function save(slug: string, revision: number, brief: unknown, concepts: StudioProject['concepts']) {
    return replace(slug, concepts, revision, brief)
  }

  function all() {
    return (db.prepare('SELECT * FROM project_documents ORDER BY id').all() as Row[]).map(row => decode(row).project)
  }

  function librarySnapshot() {
    return db.transaction(() => {
      const projects = all()
      const formats = new Map((db.prepare(`
        SELECT json_array(f.project_slug,f.concept_id,f.ratio), f.id,
          json_group_array(json_array(v.variant_id,v.ordinal)) FILTER (WHERE v.variant_id IS NOT NULL)
        FROM document_format_order f LEFT JOIN document_variant_order v USING(project_slug,concept_id,ratio)
        GROUP BY f.id
      `).raw().all() as [string, number, string][]).map(([scope, id, variants]) =>
        [scope, { id: String(id), ranks: new Map(JSON.parse(variants) as [string, number][]) }] as const))
      return { projects,
        formatOrder: (...parts: string[]) => {
          const format = formats.get(JSON.stringify(parts.map(part => part.toWellFormed())))
          if (!format) throw Error('Missing format identity')
          return { id: format.id, variantOrder: (variant: string | null) => format.ranks.get((variant || '').toWellFormed()) || 0 }
        }
      }
    }).deferred()
  }

  return { create, get, mutate, save, replace, all, ordinal, formatId, librarySnapshot }
}

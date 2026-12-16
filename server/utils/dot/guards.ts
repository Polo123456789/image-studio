import { createError } from 'h3'
import { getSqliteConnection } from '../../db/client'
import type { DotState } from './contract'

export function projectDotState(slug: string): DotState | null {
  const sqlite = getSqliteConnection()
  sqlite.prepare("UPDATE dot_campaigns SET state='unknown',error_code='outcome_unknown',finished_at=? WHERE state='running' AND claim_expires_at<=?").run(new Date().toISOString(), new Date().toISOString())
  const row = sqlite.prepare('SELECT d.state FROM dot_campaigns d JOIN studio_projects p ON p.id=d.project_id WHERE p.slug=?').get(slug) as { state: DotState } | undefined
  return row?.state ?? null
}
export function guardDotProject(slug: string, _operation: 'locked' | 'review' = 'locked') {
  const state = projectDotState(slug)
  if (state === 'running') {
    throw createError({ statusCode: 409, message: 'La campaña Dot está bloqueada para esta operación.', data: { error: { code: 'campaign_locked', message: 'La campaña Dot está bloqueada para esta operación.' } } })
  }
}

// Reserve human generation before its first await. Dot must never spend on this draft afterward,
// even when the human request fails or has not persisted its first concept yet.
export function reserveHumanGeneration(slug: string) {
  const sqlite = getSqliteConnection()
  sqlite.transaction(() => {
    guardDotProject(slug)
    sqlite.prepare(`UPDATE dot_campaigns SET state='failed',error_code='human_started',finished_at=?
      WHERE state='draft' AND project_id=(SELECT id FROM studio_projects WHERE slug=?)`).run(new Date().toISOString(), slug)
  }).immediate()
}

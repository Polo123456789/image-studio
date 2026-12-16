import { createError } from 'h3'
import { getSqliteConnection } from '../../db/client'
import type { DotState } from './contract'

export function projectDotState(slug: string): DotState | null {
  const sqlite = getSqliteConnection()
  sqlite.prepare("UPDATE dot_campaigns SET state='unknown',error_code='outcome_unknown',finished_at=? WHERE state='running' AND claim_expires_at<=?").run(new Date().toISOString(), new Date().toISOString())
  const row = sqlite.prepare('SELECT d.state FROM dot_campaigns d JOIN studio_projects p ON p.id=d.project_id WHERE p.slug=?').get(slug) as { state: DotState } | undefined
  return row?.state ?? null
}
export function guardDotProject(slug: string, operation: 'locked' | 'review' = 'locked') {
  const state = projectDotState(slug)
  if (state && !(operation === 'review' && ['ready', 'partial'].includes(state))) {
    throw createError({ statusCode: 409, message: 'La campaña Dot está bloqueada para esta operación.', data: { error: { code: 'campaign_locked', message: 'La campaña Dot está bloqueada para esta operación.' } } })
  }
}

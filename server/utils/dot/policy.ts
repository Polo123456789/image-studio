import type { Snapshot } from './assets'
export interface DotExecutionPolicy {
  snapshots: Snapshot[]
  signal: AbortSignal
  assertActive: () => void
}

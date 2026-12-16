import type { getStudioExplorationSettings } from '../../../shared/utils/studio-generation'
import type { Snapshot } from './assets'
export interface DotExecutionPolicy {
  readonly generation: Readonly<ReturnType<typeof getStudioExplorationSettings>>
  snapshots: Snapshot[]
  signal: AbortSignal
  assertActive: () => void
}

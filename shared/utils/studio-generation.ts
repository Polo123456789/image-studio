import type { StudioVariantMode } from '../types/studio'

export const studioResolutions = ['1K rapido', '2K estandar', '4K alta calidad'] as const
export type StudioResolution = typeof studioResolutions[number]
export const defaultStudioResolution = studioResolutions[0]

export function usesStudioPreview(resolution: string) {
  return resolution.includes('4K')
}

export function getStudioExplorationSettings(resolution: string): { resolution: string, mode: StudioVariantMode } {
  return usesStudioPreview(resolution)
    ? { resolution: '1K', mode: 'preview' }
    : { resolution, mode: 'final' }
}

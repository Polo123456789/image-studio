import type { StudioConcept, StudioPausedCreativeStyle } from './types/studio'

export function studioStyleGoodImageCount(concepts: StudioConcept[], styleId: number): number {
  return concepts.filter(concept => concept.creativeStyleId === styleId)
    .flatMap(concept => concept.formats.flatMap(format => format.variants))
    .filter(variant => variant.imageUrl?.trim() && variant.reviewRating === 'good').length
}

export function studioDiscardStyleChoices(concepts: StudioConcept[], candidates: StudioConcept[], paused: StudioPausedCreativeStyle[]) {
  const styles = new Map<number, { id: number; name: string; conceptCount: number; goodImageCount: number }>()
  for (const concept of candidates) {
    const id = concept.creativeStyleId
    if (!id || paused.some(style => style.id === id)) continue
    const existing = styles.get(id)
    if (existing) existing.conceptCount++
    else styles.set(id, {
      id, name: concept.creativeStyleName || `Estilo ${id}`, conceptCount: 1,
      goodImageCount: studioStyleGoodImageCount(concepts, id)
    })
  }
  return [...styles.values()]
}

/** Apply exclusions before requesting concepts, including when a style was previously pinned. */
export function availableStudioCreativeStyles<T extends { id: number }>(styles: T[], pausedIds: number[]) {
  return styles.filter(style => !pausedIds.includes(style.id))
}

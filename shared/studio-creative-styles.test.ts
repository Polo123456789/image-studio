import { expect, test } from 'bun:test'
import type { StudioConcept, StudioReviewRating } from './types/studio'
import { availableStudioCreativeStyles, studioDiscardStyleChoices, studioStyleGoodImageCount } from './studio-creative-styles'

function concept(id: string, styleId: number, ratings: StudioReviewRating[]): StudioConcept {
  return {
    id, title: id, subtitle: '', rationale: '', creativeStyleId: styleId, creativeStyleName: `Estilo ${styleId}`,
    selectedRatio: '1:1', approvedAt: null,
    formats: [{ ratio: '1:1', isPreviewSource: false, promptDraft: '', generationError: null, activeVariantId: 'v0',
      variants: ratings.map((reviewRating, index) => ({ id: `v${index}`, reviewRating, imageUrl: '/image.jpg',
        thumbnailUrl: null, label: '', mode: 'final', prompt: '', createdAt: '2026-12-11T00:00:00Z' })) }]
  }
}

test('bulk defaults group styles and keep any style with a good campaign image unchecked', () => {
  const bad = [concept('bad-a', 1, ['bad']), concept('bad-b', 1, ['bad']), concept('bad-c', 2, ['bad'])]
  // Even a historical good image in another concept protects this style by default.
  const all = [...bad, concept('other', 2, ['bad', 'good'])]
  const choices = studioDiscardStyleChoices(all, bad, [])
  expect(choices.map(style => [style.id, style.conceptCount, style.goodImageCount])).toEqual([[1, 2, 0], [2, 1, 1]])
  expect(choices.filter(style => !style.goodImageCount).map(style => style.id)).toEqual([1])
  expect(studioStyleGoodImageCount(all, 2)).toBe(1)
})

test('styles already paused and concepts without a style do not offer redundant pause choices', () => {
  const bad = [concept('bad-a', 1, ['bad']), { ...concept('no-style', 2, ['bad']), creativeStyleId: null }]
  expect(studioDiscardStyleChoices(bad, bad, [{ id: 1, name: 'Estilo 1' }])).toEqual([])
})

test('good ratings without an image do not affect the default', () => {
  const empty = concept('empty', 1, ['good'])
  empty.formats[0]!.variants[0]!.imageUrl = ' '
  expect(studioStyleGoodImageCount([empty], 1)).toBe(0)
})

test('generation excludes campaign pauses without modifying the global style library', () => {
  const styles = [{ id: 1 }, { id: 2 }, { id: 3 }]
  expect(availableStudioCreativeStyles(styles, [1, 3])).toEqual([{ id: 2 }])
  expect(availableStudioCreativeStyles(styles, [])).toEqual(styles)
  expect(styles).toHaveLength(3)
})

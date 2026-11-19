import { expect, test } from 'bun:test'
import type { StudioConcept, StudioReviewRating } from '../../shared/types/studio'
import { studioConceptReviewStatus, studioConceptReviewSummary, sortConceptsByReview } from '../../shared/review-status'

function concept(id: string, ratings: StudioReviewRating[]): StudioConcept {
  return {
    id, title: id, subtitle: '', rationale: '', selectedRatio: '1:1', approvedAt: null,
    formats: ratings.map((reviewRating, index) => ({
      ratio: String(index), isPreviewSource: false, promptDraft: '', generationError: null,
      activeVariantId: 'image',
      variants: [{ id: 'image', label: '', mode: 'final', prompt: '', imageUrl: '/image.png', thumbnailUrl: null, createdAt: '', reviewRating }]
    }))
  }
}

test('orders all good, mixed or pending, then all bad without mutating the source', () => {
  const concepts = [concept('bad', ['bad', 'bad']), concept('mixed', ['good', 'bad']),
    concept('good', ['good', 'good']), concept('pending', ['good', null]),
    concept('empty', []), concept('good2', ['good']), concept('bad2', ['bad'])]
  const original = [...concepts]
  expect(sortConceptsByReview(concepts).map(item => item.id))
    .toEqual(['good', 'good2', 'mixed', 'pending', 'empty', 'bad', 'bad2'])
  expect(concepts).toEqual(original)
})

test('marks a concept good when all active images are good despite a bad historical version', () => {
  const item = concept('item', ['good', 'good'])
  const format = item.formats[0]!
  format.variants.push({ ...format.variants[0]!, id: 'old', reviewRating: 'bad' })
  expect(studioConceptReviewSummary(item))
    .toEqual({ status: 'good', total: 2, reviewed: 2, label: 'Todas buenas' })

  format.activeVariantId = 'old'
  expect(studioConceptReviewSummary(item).label).toBe('Mixto')
})

test('uses the same status for labels and sorting, keeping empty and pending concepts mixed', () => {
  expect(studioConceptReviewStatus(concept('good', ['good']))).toBe('good')
  expect(studioConceptReviewStatus(concept('bad', ['bad']))).toBe('bad')
  for (const ratings of [[], [null], ['good', null], ['good', 'bad']] as StudioReviewRating[][]) {
    expect(studioConceptReviewStatus(concept('mixed', ratings))).toBe('mixed')
  }
})

test('distinguishes incomplete reviews from fully reviewed mixed concepts without changing their sorting group', () => {
  expect(studioConceptReviewSummary(concept('unreviewed', [null, null])))
    .toEqual({ status: 'mixed', total: 2, reviewed: 0, label: 'Sin revisar' })
  expect(studioConceptReviewSummary(concept('partial', ['good', 'bad', null])))
    .toEqual({ status: 'mixed', total: 3, reviewed: 2, label: 'Pendiente' })
  expect(studioConceptReviewSummary(concept('mixed', ['good', 'bad'])))
    .toEqual({ status: 'mixed', total: 2, reviewed: 2, label: 'Mixto' })
  expect(studioConceptReviewSummary(concept('empty', [])))
    .toEqual({ status: 'mixed', total: 0, reviewed: 0, label: 'Sin imágenes' })
})

test('ignores formats with an empty or missing active image', () => {
  const item = concept('item', ['good', null, null])
  item.formats[1]!.variants[0]!.imageUrl = ' '
  item.formats[2]!.activeVariantId = null
  expect(studioConceptReviewSummary(item))
    .toEqual({ status: 'good', total: 1, reviewed: 1, label: 'Todas buenas' })
})

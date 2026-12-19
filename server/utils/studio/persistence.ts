import { and, count, desc, eq, inArray, isNull, notInArray } from 'drizzle-orm'

import type { StudioConcept, StudioVariant, StudioVariantMode } from '../../../shared/types/studio'
import { db } from '../../db/client'
import {
  studioConceptFormats,
  studioConcepts,
  studioProjects,
  studioVariants
} from '../../db/schema'
import type { StudioConceptFormatRow, StudioConceptRow, StudioTransaction } from './types'
import { createGeneratedVariant } from './variants'

export type PersistedImage = Pick<StudioVariant,
  'imageUrl' | 'thumbnailUrl' | 'imageMimeType' | 'imageFileSize' | 'imageWidth' | 'imageHeight' | 'imageHash'>

export interface StudioFormatGenerationOutcome {
  ratio: string
  promptDraft: string
  image: PersistedImage | null
  generationError: string | null
}

function toDate(value?: string | null) {
  return value ? new Date(value) : null
}

function touchProject(tx: StudioTransaction, projectId: number, now: Date) {
  tx.update(studioProjects)
    .set({ updatedAt: now })
    .where(eq(studioProjects.id, projectId))
    .run()
}

function createConceptFormatKey(conceptId: number, ratio: string) {
  return `${conceptId}:${ratio}`
}

function discardMissingConceptRows(tx: StudioTransaction, projectId: number, concepts: StudioConcept[], now: Date) {
  tx.update(studioConcepts)
    .set({ discardedAt: now, updatedAt: now })
    .where(and(
      eq(studioConcepts.projectId, projectId),
      concepts.length ? notInArray(studioConcepts.conceptKey, concepts.map(concept => concept.id)) : undefined
    ))
    .run()
}

function conceptFields(concept: StudioConcept, position: number, now: Date) {
  return {
    title: concept.title,
    subtitle: concept.subtitle,
    rationale: concept.rationale,
    creativeStyleId: concept.creativeStyleId ?? null,
    creativeStyleName: concept.creativeStyleName ?? null,
    approvedAt: toDate(concept.approvedAt),
    position,
    discardedAt: null,
    updatedAt: now
  }
}

function listPersistedConceptRows(tx: StudioTransaction, projectId: number, concepts: StudioConcept[]) {
  if (!concepts.length) {
    return []
  }

  return tx.select()
    .from(studioConcepts)
    .where(and(eq(studioConcepts.projectId, projectId), inArray(studioConcepts.conceptKey, concepts.map((concept) => concept.id))))
    .all()
}

function createConceptRowMap(conceptRows: StudioConceptRow[]) {
  return new Map(conceptRows.map((concept) => [concept.conceptKey, concept]))
}

function upsertFormatRows(
  tx: StudioTransaction,
  concepts: StudioConcept[],
  conceptRowByKey: Map<string, StudioConceptRow>,
  now: Date
) {
  concepts.forEach((concept) => {
    const conceptRow = conceptRowByKey.get(concept.id)

    if (!conceptRow) {
      return
    }

    concept.formats.forEach((format) => {
      const fields = {
        isPreviewSource: format.isPreviewSource,
        promptDraft: format.promptDraft,
        generationError: format.generationError,
        activeVariantKey: format.activeVariantId,
        updatedAt: now
      }
      tx.insert(studioConceptFormats)
        .values({ conceptId: conceptRow.id, ratio: format.ratio, createdAt: now, ...fields })
        .onConflictDoUpdate({
          target: [studioConceptFormats.conceptId, studioConceptFormats.ratio],
          set: fields
        })
        .run()
    })
  })
}

function listPersistedFormatRows(tx: StudioTransaction, conceptRows: StudioConceptRow[]) {
  if (!conceptRows.length) {
    return []
  }

  return tx.select()
    .from(studioConceptFormats)
    .where(inArray(studioConceptFormats.conceptId, conceptRows.map((concept) => concept.id)))
    .all()
}

function removeDeletedFormatRows(
  tx: StudioTransaction,
  concepts: StudioConcept[],
  conceptRowByKey: Map<string, StudioConceptRow>,
  formatRows: StudioConceptFormatRow[]
) {
  concepts.forEach((concept) => {
    const conceptRow = conceptRowByKey.get(concept.id)

    if (!conceptRow) {
      return
    }

    const incomingRatios = new Set(concept.formats.map((format) => format.ratio))

    formatRows
      .filter((format) => format.conceptId === conceptRow.id && !incomingRatios.has(format.ratio))
      .forEach((format) => {
        tx.delete(studioVariants)
          .where(eq(studioVariants.formatId, format.id))
          .run()

        tx.delete(studioConceptFormats)
          .where(eq(studioConceptFormats.id, format.id))
          .run()
      })
  })
}

function createFormatRowMap(formatRows: StudioConceptFormatRow[]) {
  return new Map(
    formatRows.map((format) => [createConceptFormatKey(format.conceptId, format.ratio), format])
  )
}

// Review state and creation time belong to the stored version and must survive an upsert.
function variantFields(variant: StudioVariant) {
  return {
    label: variant.label,
    mode: variant.mode,
    prompt: variant.prompt,
    imageUrl: variant.imageUrl,
    thumbnailUrl: variant.thumbnailUrl,
    imageMimeType: variant.imageMimeType ?? null,
    imageFileSize: variant.imageFileSize ?? null,
    imageWidth: variant.imageWidth ?? null,
    imageHeight: variant.imageHeight ?? null,
    imageHash: variant.imageHash ?? null
  }
}

function upsertVariantRows(
  tx: StudioTransaction,
  concepts: StudioConcept[],
  conceptRowByKey: Map<string, StudioConceptRow>,
  formatRowByConceptAndRatio: Map<string, StudioConceptFormatRow>
) {
  concepts.forEach((concept) => {
    const conceptRow = conceptRowByKey.get(concept.id)

    if (!conceptRow) {
      return
    }

    concept.formats.forEach((format) => {
      const formatRow = formatRowByConceptAndRatio.get(createConceptFormatKey(conceptRow.id, format.ratio))

      if (!formatRow) {
        return
      }

      format.variants.forEach((variant) => {
        const fields = variantFields(variant)
        tx.insert(studioVariants)
          .values({ formatId: formatRow.id, variantKey: variant.id, createdAt: new Date(variant.createdAt), ...fields })
          .onConflictDoUpdate({
            target: [studioVariants.formatId, studioVariants.variantKey],
            set: fields
          })
          .run()
      })
    })
  })
}

function countFormatVariants(tx: StudioTransaction, formatId: number) {
  return tx.select({ total: count() })
    .from(studioVariants)
    .where(eq(studioVariants.formatId, formatId))
    .get()!.total
}

function nextConceptPosition(tx: StudioTransaction, projectId: number) {
  const last = tx.select({ position: studioConcepts.position })
    .from(studioConcepts)
    .where(and(eq(studioConcepts.projectId, projectId), isNull(studioConcepts.discardedAt)))
    .orderBy(desc(studioConcepts.position), desc(studioConcepts.id))
    .limit(1)
    .get()
  return last ? last.position + 1 : 0
}

export function appendProjectConcepts(projectId: number, concepts: StudioConcept[]) {
  persistProjectConcepts(projectId, concepts, 'append')
}

export function replaceProjectConcepts(projectId: number, concepts: StudioConcept[]) {
  persistProjectConcepts(projectId, concepts, 'replace')
}

function persistProjectConcepts(projectId: number, concepts: StudioConcept[], mode: 'append' | 'replace') {
  db.transaction((tx) => {
    const now = new Date()
    const start = mode === 'append' ? nextConceptPosition(tx, projectId) : 0
    if (mode === 'replace') discardMissingConceptRows(tx, projectId, concepts, now)

    concepts.forEach((concept, index) => {
      const fields = conceptFields(concept, start + index, now)
      const insert = tx.insert(studioConcepts)
        .values({ projectId, conceptKey: concept.id, createdAt: now, ...fields })

      // An append must still fail and roll back on a duplicate concept key.
      if (mode === 'append') insert.run()
      else insert.onConflictDoUpdate({
        target: [studioConcepts.projectId, studioConcepts.conceptKey],
        set: fields
      }).run()
    })

    const conceptRows = listPersistedConceptRows(tx, projectId, concepts)
    const conceptRowByKey = createConceptRowMap(conceptRows)
    upsertFormatRows(tx, concepts, conceptRowByKey, now)
    const formats = listPersistedFormatRows(tx, conceptRows)
    if (mode === 'replace') removeDeletedFormatRows(tx, concepts, conceptRowByKey, formats)
    upsertVariantRows(tx, concepts, conceptRowByKey, createFormatRowMap(formats))
    touchProject(tx, projectId, now)
  })
}

export function persistSelectedVariant(projectId: number, formatRowId: number, activeVariantId: string) {
  const now = new Date()

  db.transaction((tx) => {
    tx.update(studioConceptFormats)
      .set({
        activeVariantKey: activeVariantId,
        updatedAt: now
      })
      .where(eq(studioConceptFormats.id, formatRowId))
      .run()

    touchProject(tx, projectId, now)
  })
}

export function persistFormatPrompt(projectId: number, conceptRowId: number, formatRowId: number, promptDraft: string, generationError?: string) {
  const now = new Date()

  db.transaction((tx) => {
    tx.update(studioConceptFormats)
      .set({
        promptDraft,
        generationError,
        updatedAt: now
      })
      .where(eq(studioConceptFormats.id, formatRowId))
      .run()

    tx.update(studioConcepts)
      .set({ updatedAt: now })
      .where(eq(studioConcepts.id, conceptRowId))
      .run()

    touchProject(tx, projectId, now)
  })
}

export function persistDiscardedConcept(projectId: number, conceptRowId: number) {
  const now = new Date()

  db.transaction((tx) => {
    tx.update(studioConcepts)
      .set({
        discardedAt: now,
        updatedAt: now
      })
      .where(eq(studioConcepts.id, conceptRowId))
      .run()

    touchProject(tx, projectId, now)
  })
}

export function persistGeneratedFormats(
  projectId: number,
  conceptRow: StudioConceptRow,
  generatedFormats: Array<StudioFormatGenerationOutcome & { formatRow: StudioConceptFormatRow }>,
  resolution: string | undefined,
  mode: StudioVariantMode = 'final'
) {
  const generatedAt = new Date()
  const hasSuccessfulGeneration = generatedFormats.some((generatedFormat) => generatedFormat.image)

  db.transaction((tx) => {
    generatedFormats.forEach((generatedFormat) => {
      const formatRow = generatedFormat.formatRow

      if (!generatedFormat.image) {
        tx.update(studioConceptFormats)
          .set({
            promptDraft: generatedFormat.promptDraft,
            generationError: generatedFormat.generationError || 'No se pudo generar esta imagen.',
            updatedAt: generatedAt
          })
          .where(eq(studioConceptFormats.id, formatRow.id))
          .run()

        return
      }

      const versionNumber = countFormatVariants(tx, formatRow.id) + 1
      const variant = createGeneratedVariant(
        conceptRow.conceptKey,
        generatedFormat.ratio,
        versionNumber,
        mode,
        generatedFormat.promptDraft,
        generatedFormat.image,
        resolution
      )

      tx.insert(studioVariants)
        .values({
          formatId: formatRow.id,
          variantKey: variant.id,
          ...variantFields(variant),
          createdAt: new Date(variant.createdAt)
        })
        .run()

      tx.update(studioConceptFormats)
        .set({
          promptDraft: generatedFormat.promptDraft,
          generationError: null,
          activeVariantKey: variant.id,
          updatedAt: generatedAt
        })
        .where(eq(studioConceptFormats.id, formatRow.id))
        .run()
    })

    tx.update(studioConcepts)
      .set({
        approvedAt: conceptRow.approvedAt || (mode === 'final' && hasSuccessfulGeneration ? generatedAt : null),
        updatedAt: generatedAt
      })
      .where(eq(studioConcepts.id, conceptRow.id))
      .run()

    touchProject(tx, projectId, generatedAt)
  })
}

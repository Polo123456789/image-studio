import { eq } from 'drizzle-orm'
import { db } from '../db/client'
import { creativeStyles as creativeStylesTable } from '../db/schema'
import type { DotExecutionPolicy } from './dot/policy'
import { fidelityInstruction } from './dot/contract'
import { readFile } from 'node:fs/promises'

import { GoogleGenAI, Type } from '@google/genai'

import type { StudioBriefPayload, StudioConceptSeed } from '../../shared/types/studio'
import { availableStudioCreativeStyles } from '../../shared/studio-creative-styles'
import { getAssetInlineDataByIds, getAssetsByIds, resolveAssetFilePath } from './assets'
import { inspectStudioImage, readStoredStudioImage } from './generated-images'
import { getActiveCreativeStyles } from './creative-styles'
import { getAppSettings, getServerAppSettings } from './settings'
import { logServerError } from './error-logging'
import { getStudioGenerationErrorMessage } from './studio/generation-errors'
import { getStyleGuidesByIds } from './style-guides'

const conceptModel = 'gemini-4-neon'
const styleGuideModel = 'gemini-3.8-flash'
const imageModel = 'gemini-nano-banana-2.1'

function getClient(policy?: DotExecutionPolicy) {
  const settings = getServerAppSettings()
  const apiKey = settings.geminiApiKey || process.env.GEMINI_API_KEY

  if (!apiKey) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Missing Gemini API key. Configure it in Settings.'
    })
  }

  return new GoogleGenAI({ apiKey, ...(policy ? { httpOptions: { timeout: 240_000, retryOptions: { attempts: 1 } } } : {}) })
}

function mapResolution(resolution: string): '1K' | '2K' | '4K' {
  if (resolution.includes('4K')) {
    return '4K'
  }

  if (resolution.includes('2K')) {
    return '2K'
  }

  return '1K'
}

function shuffleArray<T>(items: T[]) {
  const next = [...items]

  for (let index = next.length - 1; index > 0; index -= 1) {
    const randomIndex = Math.floor(Math.random() * (index + 1))
    const current = next[index]

    next[index] = next[randomIndex] as T
    next[randomIndex] = current as T
  }

  return next
}

function normalizeCreativeStyleSelection(
  payload: StudioBriefPayload,
  seed: StudioConceptSeed,
  activeCreativeStyleIds: Set<number>,
  hasGuide: boolean
): StudioConceptSeed {
  if (hasGuide) {
    return {
      ...seed,
      creativeStyleId: null,
      creativeStyleName: ''
    }
  }

  if (payload.creativeStyleId) {
    return {
      ...seed,
      creativeStyleId: payload.creativeStyleId,
      creativeStyleName: seed.creativeStyleName || ''
    }
  }

  if (!seed.creativeStyleId || !activeCreativeStyleIds.has(seed.creativeStyleId)) {
    return {
      ...seed,
      creativeStyleId: null,
      creativeStyleName: seed.creativeStyleName || ''
    }
  }

  return seed
}

function buildCreativePrompt(payload: StudioBriefPayload, creativeStyles: ReturnType<typeof getActiveCreativeStyles>, selectedGuide: ReturnType<typeof getStyleGuidesByIds>[number] | undefined, policy?: DotExecutionPolicy): string {
  const settings = getAppSettings()
  const selectedAssets = policy ? policy.snapshots.map(s => ({ ...s.asset, fileUrl: '' })) : getAssetsByIds(Array.isArray(payload.assetIds) ? payload.assetIds : [])
  const shuffledCreativeStyles = shuffleArray(creativeStyles)
  const styleGuideSection = selectedGuide
    ? `Guia de estilo aplicada: ${selectedGuide.name}${selectedGuide.brandName ? ` (${selectedGuide.brandName})` : ' (Global)'}: ${selectedGuide.content}`
    : 'Guia de estilo aplicada: ninguna.'
  const selectedCreativeStyle = payload.creativeStyleId
    ? creativeStyles.find((style) => style.id === payload.creativeStyleId) ?? null
    : null
  const assetSection = selectedAssets.length
    ? `Assets seleccionados: ${selectedAssets.map((asset) => {
      const scope = asset.brandName ? `marca ${asset.brandName}` : 'global'
      const tags = asset.tags.length ? ` Tags: ${asset.tags.join(', ')}.` : ''

      return `${asset.name} (${scope}). Descripcion: ${asset.description || 'Sin descripcion.'}${tags} Archivo: ${asset.fileUrl}.`
    }).join(' ')}`
    : 'Assets seleccionados: ninguno.'
  const styleGuideNotes = payload.styleGuideNotes?.trim()
  const briefMode = payload.briefMode || 'guided'
  const clientBriefSection = briefMode === 'plain'
    ? `Brief del cliente: ${payload.plainBrief?.trim() || 'No definido'}.`
    : [
      `Accion esperada: ${payload.audienceAction || 'No definida'}.`,
      `Mensaje clave: ${payload.keyMessage || 'No definido'}.`,
      `Contexto adicional: ${payload.additionalContext || 'Sin contexto adicional'}.`
    ].join(' ')
  const creativeStyleSection = selectedGuide
    ? 'Estilo creativo libre: desactivado porque ya existe una guia aplicada.'
    : selectedCreativeStyle
      ? `Estilo creativo fijo: [${selectedCreativeStyle.id}] ${selectedCreativeStyle.name}. ${selectedCreativeStyle.description || 'Sin descripcion adicional.'}`
      : shuffledCreativeStyles.length
        ? [
          'Biblioteca de estilos creativos disponible para que elijas el mas adecuado por concepto:',
          ...shuffledCreativeStyles.map((style, index) => `${index + 1}. [${style.id}] ${style.name}. ${style.description || 'Sin descripcion adicional.'}`),
          'Escoge entre los estilos disponibles segun el objetivo, el mensaje y los recursos del brief. Prioriza la lectura comercial, la identidad de marca y la fidelidad de los productos y mascotas de referencia. Puedes repetir un estilo cuando sea el mas adecuado; diferencia los conceptos por su idea visual, escena o forma de comunicar, no por cambiar de estilo. Las descripciones orientan la ejecucion: no agregues ofertas, beneficios ni datos que el brief no proporcione.'
        ].join(' ')
        : 'No hay estilos creativos configurados. Decide libremente el lenguaje visual de cada concepto.'

  return [
    settings.conceptGeneratorPrompt,
    ...(policy ? [fidelityInstruction] : []),
    `Genera ${payload.conceptCount} conceptos visuales distintos para una campana publicitaria.`,
    `Para cada concepto debes entregar prompts especificos para estos ratios: ${payload.aspectRatios.join(', ')}.`,
    `El concepto debe mantenerse consistente entre ratios; solo adapta composicion y distribucion para cada formato.`,
    `Proyecto: ${payload.projectName}.`,
    `Marca: ${payload.brand || 'Sin marca especificada'}.`,
    `Objetivo: ${payload.goal}.`,
    `Canales: ${payload.mediaChannels.join(', ') || 'No definidos'}.`,
    clientBriefSection,
    assetSection,
    styleGuideSection,
    creativeStyleSection,
    `Ajustes adicionales de guia: ${styleGuideNotes || 'Ninguno'}.`,
    selectedGuide
      ? 'Si existe una guia aplicada, no elijas un estilo creativo libre: la guia debe gobernar la direccion visual.'
      : selectedCreativeStyle
        ? 'Todos los conceptos deben respetar exactamente el estilo creativo fijo indicado.'
        : 'Cuando no haya estilo fijo, elige el estilo mas conveniente para cada concepto y reportalo en la salida JSON.',
    `Responde en espanol claro y profesional.`,
    `Los prompts deben ser directamente utilizables para generar imagen publicitaria.`
  ].join(' ')
}

function buildImagePrompt(prompt: string, assetIds: number[] = [], includeAssetReferences = true): string {
  const settings = getAppSettings()
  const selectedAssets = getAssetsByIds(assetIds)
  const assetSection = selectedAssets.length
    ? [
      'Assets de referencia seleccionados:',
      ...selectedAssets.map((asset, index) => `${index + 1}. ${asset.name}. Descripcion: ${asset.description || 'Sin descripcion.'} Tags: ${asset.tags.join(', ') || 'sin tags'}. Archivo: ${asset.fileUrl}.`)
    ].join('\n')
    : 'Assets de referencia seleccionados: ninguno.'

  return includeAssetReferences
    ? [settings.imageGeneratorPrompt, assetSection, prompt].join('\n\n')
    : [settings.imageGeneratorPrompt, prompt].join('\n\n')
}

function extractInlineImage(response: unknown): { data: string, mimeType: string } | null {
  if (!response || typeof response !== 'object') {
    return null
  }

  const responseRecord = response as {
    data?: string
    candidates?: Array<{
      content?: {
        parts?: Array<{
          inlineData?: {
            data?: string
            mimeType?: string
          }
        }>
      }
    }>
  }

  if (responseRecord.data) {
    return {
      data: responseRecord.data,
      mimeType: 'image/png'
    }
  }

  for (const candidate of responseRecord.candidates || []) {
    for (const part of candidate.content?.parts || []) {
      if (part.inlineData?.data) {
        return {
          data: part.inlineData.data,
          mimeType: part.inlineData.mimeType || 'image/png'
        }
      }
    }
  }

  return null
}

function summarizeGenerateContentResponse(response: unknown) {
  if (!response || typeof response !== 'object') {
    return { kind: typeof response }
  }

  const responseRecord = response as {
    text?: string
    data?: string
    candidates?: Array<{
      finishReason?: string
      content?: {
        parts?: Array<{
          text?: string
          inlineData?: {
            data?: string
            mimeType?: string
          }
        }>
      }
    }>
  }

  return {
    topLevelKeys: Object.keys(responseRecord),
    hasText: false,
    hasData: Boolean(responseRecord.data),
    dataLength: responseRecord.data?.length || 0,
    candidates: (responseRecord.candidates || []).map((candidate, candidateIndex) => ({
      candidateIndex,
      finishReason: candidate.finishReason || null,
      parts: (candidate.content?.parts || []).map((part, partIndex) => ({
        partIndex,
        partKeys: Object.keys(part),
        hasText: Boolean(part.text),
        textPreview: part.text?.slice(0, 160) || null,
        hasInlineData: Boolean(part.inlineData?.data),
        inlineMimeType: part.inlineData?.mimeType || null,
        inlineDataLength: part.inlineData?.data?.length || 0
      }))
    }))
  }
}

const reverseEngineeringImageMimeTypes = new Set(['image/jpeg', 'image/png', 'image/webp'])

export async function reverseEngineerStyleGuide(files: File[], description: string): Promise<string> {
  const ai = getClient()
  const settings = getServerAppSettings()
  const validFiles = files.filter((file) => reverseEngineeringImageMimeTypes.has(file.type))

  if (!validFiles.length) {
    throw createError({
      statusCode: 400,
      statusMessage: 'At least one JPG, PNG, or WEBP image is required'
    })
  }

  const parts: Array<{
    text: string
  } | {
    inlineData: { data: string, mimeType: string }
  }> = [
    {
      text: [
        settings.styleGuideReverseEngineeringPrompt,
        `Descripcion adicional: ${description.trim() || 'Ninguna.'}`,
        `Cantidad de referencias visuales: ${validFiles.length}.`
      ].join('\n\n')
    }
  ]

  for (const file of validFiles) {
    const buffer = Buffer.from(await file.arrayBuffer())
    parts.push({
      text: `Referencia visual: ${file.name || 'imagen'}.`
    })
    parts.push({
      inlineData: {
        data: buffer.toString('base64'),
        mimeType: file.type
      }
    })
  }

  const response = await ai.models.generateContent({
    model: styleGuideModel,
    contents: {
      parts
    }
  })

  const text = response.text?.trim()

  if (!text) {
    throw createError({
      statusCode: 502,
      statusMessage: 'Gemini did not return a style guide'
    })
  }

  return text
}

export async function generateConceptSeeds(payload: StudioBriefPayload, pausedStyleIds: number[] = [], policy?: DotExecutionPolicy): Promise<StudioConceptSeed[]> {
  try {
    const creativeStyles = availableStudioCreativeStyles(policy ? db.select().from(creativeStylesTable).where(eq(creativeStylesTable.isActive, true)).all().map(s => ({ ...s, referenceImageUrl: s.referenceImagePath, createdAt: s.createdAt.toISOString(), updatedAt: s.updatedAt.toISOString() })) : getActiveCreativeStyles(), pausedStyleIds)
    const legacyStyleGuideIds = Array.isArray(payload.styleGuideIds) ? payload.styleGuideIds : []
    const selectedGuide = getStyleGuidesByIds(payload.styleGuideId ? [payload.styleGuideId] : legacyStyleGuideIds.slice(0, 1))[0]
    const hasGuide = Boolean(selectedGuide)
    if (!hasGuide && (payload.creativeStyleId && pausedStyleIds.includes(payload.creativeStyleId))) {
      throw createError({ statusCode: 409, statusMessage: 'El estilo fijado está pausado. Reactívalo o elige otro estilo.' })
    }
    if (!hasGuide && pausedStyleIds.length && !creativeStyles.length) {
      throw createError({ statusCode: 409, statusMessage: 'No quedan estilos disponibles en esta campaña. Reactiva alguno antes de generar conceptos.' })
    }
    const ai = getClient(policy)
    const activeCreativeStyleIds = new Set(creativeStyles.map((style) => style.id))

    const variantPromptProperties = Object.fromEntries(payload.aspectRatios.map((ratio) => [ratio, {
      type: Type.STRING,
      description: `Prompt visual completo optimizado para ${ratio}`
    }]))

    const response = await ai.models.generateContent({
      model: conceptModel,
      contents: policy ? { parts: [{ text: buildCreativePrompt(payload, creativeStyles, selectedGuide, policy) }, ...policy.snapshots.map(s => ({ inlineData: s.inlineData }))] } : buildCreativePrompt(payload, creativeStyles, selectedGuide),
      config: {
        ...(policy ? { abortSignal: policy.signal } : {}),
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              creativeStyleId: { type: Type.INTEGER },
              creativeStyleName: { type: Type.STRING },
              title: { type: Type.STRING },
              subtitle: { type: Type.STRING },
              rationale: { type: Type.STRING },
              variantPrompts: {
                type: Type.OBJECT,
                properties: variantPromptProperties,
                required: payload.aspectRatios
              }
            },
            required: ['creativeStyleId', 'creativeStyleName', 'title', 'subtitle', 'rationale', 'variantPrompts']
          }
        }
      }
    })

    const text = response.text?.trim()

    if (!text) {
      throw createError({
        statusCode: 502,
        statusMessage: 'Gemini did not return concept data'
      })
    }

    let parsed: StudioConceptSeed[]
    try {
      parsed = JSON.parse(text) as StudioConceptSeed[]
    }
    catch (error) {
      if (!policy) logServerError('[gemini.concepts.invalid-json]', error, { model: conceptModel })
      throw createError({ statusCode: 502, statusMessage: 'Gemini devolvio una respuesta de conceptos con JSON invalido.' })
    }
    if (!Array.isArray(parsed)) {
      throw createError({ statusCode: 502, statusMessage: 'Gemini devolvio una respuesta de conceptos invalida.' })
    }

    if (!hasGuide && pausedStyleIds.length && parsed.some(seed => !payload.creativeStyleId && !activeCreativeStyleIds.has(seed.creativeStyleId!))) {
      throw createError({ statusCode: 502, statusMessage: 'Gemini eligió un estilo no disponible en esta campaña. Intenta generar los conceptos nuevamente.' })
    }
    return parsed.map((seed) => normalizeCreativeStyleSelection(payload, seed, activeCreativeStyleIds, hasGuide))
  }
  catch (error) {
    if (policy) {
      if (error && typeof error === 'object' && 'statusCode' in error && error.statusCode === 502) Object.assign(error, { dotKnownFailure: true })
      throw error
    }
    logServerError('[gemini.concepts.failed]', error, {
      model: conceptModel,
      conceptCount: payload.conceptCount,
      aspectRatios: payload.aspectRatios.join(', ')
    })
    const statusCode = typeof error === 'object' && error !== null && 'statusCode' in error && typeof error.statusCode === 'number'
      ? error.statusCode
      : 502
    throw createError({
      statusCode,
      statusMessage: getStudioGenerationErrorMessage(error, 'No se pudieron generar los conceptos. Intenta nuevamente.')
    })
  }
}

export async function generateFinalImage(prompt: string, aspectRatio: string, resolution: string, assetIds: number[] = [], referenceImageUrl?: string, policy?: DotExecutionPolicy) {
  const ai = getClient(policy)
  const mappedResolution = mapResolution(resolution)
  const assetInlineData = policy ? policy.snapshots : await getAssetInlineDataByIds(assetIds)

  if (!policy) console.info('[gemini.final.request]', {
    model: imageModel,
    aspectRatio,
    resolution,
    mappedResolution,
    promptLength: prompt.length,
    promptPreview: prompt.slice(0, 200)
  })

  const referenceParts: Array<{ text: string } | { inlineData: { data: string, mimeType: string } }> = []
  if (referenceImageUrl) {
    const data = referenceImageUrl.startsWith('/uploads/assets/')
      ? await readFile(resolveAssetFilePath(referenceImageUrl))
      : await readStoredStudioImage(referenceImageUrl)
    const inspected = await inspectStudioImage(data)
    referenceParts.push(
      { text: `Imagen de referencia de este formato. Regenera este diseno en ${mappedResolution} conservando su composicion, textos, colores y elementos. Los assets adicionales son referencias de producto y marca.` },
      { inlineData: { data: data.toString('base64'), mimeType: inspected.mimeType } }
    )
  }

  async function requestImage(promptText: string) {
    return ai.models.generateContent({
      model: imageModel,
      contents: {
        parts: [
          ...referenceParts,
          ...assetInlineData.map(({ asset, inlineData }) => ({
            text: `Asset de referencia: ${asset.name}.`
          })),
          ...assetInlineData.map(({ inlineData }) => ({ inlineData })),
          {
            text: promptText
          }
        ]
      },
      config: {
        ...(policy ? { abortSignal: policy.signal } : {}),
        responseModalities: ['IMAGE'],
        imageConfig: {
          aspectRatio,
          imageSize: mappedResolution
        }
      }
    })
  }

  if (policy) { policy.assertActive(); if (resolution !== policy.generation.resolution || referenceImageUrl) throw new Error('Invalid preview policy') }
  const response = await requestImage(policy ? [getAppSettings().imageGeneratorPrompt, fidelityInstruction, ...policy.snapshots.map(s => JSON.stringify(s.asset)), prompt].join('\n') : buildImagePrompt(prompt, assetIds))

  if (!policy) console.info('[gemini.final.response]', JSON.stringify(summarizeGenerateContentResponse(response), null, 2))

  const image = extractInlineImage(response)

  if (!image) {
    if (!policy) console.error('[gemini.final.no-image]', JSON.stringify(summarizeGenerateContentResponse(response), null, 2))

    if (policy) throw Object.assign(new Error('No preview'), { dotKnownFailure: true })
    throw createError({
      statusCode: 502,
      statusMessage: 'Gemini did not return final image bytes'
    })
  }

  return {
    data: Buffer.from(image.data, 'base64'),
    declaredMimeType: image.mimeType
  }
}

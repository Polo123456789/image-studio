import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import ts from 'typescript'

// Run the real public function with isolated settings, assets and provider.
const source = readFileSync(process.env.GEMINI_FIXTURE_SOURCE || 'server/utils/gemini.ts', 'utf8')
const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } })

async function generate(response: unknown, ids: number[] = []) {
  const requests: any[] = []
  const logs: any[] = []
  const api: any = {}
  const deps = {
    GoogleGenAI: class { models = { generateContent: (request: unknown) => { requests.push(request); return response } } },
    getServerAppSettings: () => ({ geminiApiKey: 'fixture' }),
    getAppSettings: () => ({ imageGeneratorPrompt: 'Base' }),
    getAssetsByIds: () => ids.map(() => ({ name: 'Sample', tags: [], fileUrl: '/fixture' })),
    getAssetInlineDataByIds: () => []
  }
  const log = (...args: unknown[]) => logs.push(args)
  new Function('exports', 'require', 'console', 'createError', outputText)(api, () => deps, { info: log, error: log }, (e: unknown) => e)
  const result = await api.generateFinalImage('Prompt', '1:1', '4K', ids).catch((e: unknown) => e)
  expect(requests).toHaveLength(1)
  expect(requests[0].contents.parts.at(-1).text).toBe('Base\n\n' + (ids.length
    ? 'Assets de referencia seleccionados:\n1. Sample. Descripcion: Sin descripcion. Tags: sin tags. Archivo: /fixture.'
    : 'Assets de referencia seleccionados: ninguno.') + '\n\nPrompt')
  return { result, logs }
}

test('image response prefers top-level bytes and retains nested MIME and PNG fallback', async () => {
  const nested = { candidates: [{}, { content: { parts: [{ text: 'note' }, { inlineData: { data: 'Qg==', mimeType: 'image/webp' } }] } }] }
  expect((await generate({ ...nested, data: 'QQ==' })).result).toEqual({ data: Buffer.from('A'), declaredMimeType: 'image/png' })
  const { result, logs } = await generate(nested, [1])
  expect(result).toEqual({ data: Buffer.from('B'), declaredMimeType: 'image/webp' })
  expect(JSON.parse(logs[1][1]).candidates[1].parts[1].inlineDataLength).toBe(4)
  expect((await generate({ candidates: [{ content: { parts: [{ inlineData: { data: 'Qw==' } }] } }] })).result.declaredMimeType).toBe('image/png')
})

test('empty or malformed provider results preserve 502 and diagnostic output', async () => {
  for (const response of [null, 'unexpected', {}, { candidates: [{ content: { parts: [{ text: 'no image' }] } }] }]) {
    const { result, logs } = await generate(response)
    expect(result).toEqual({ statusCode: 502, statusMessage: 'Gemini did not return final image bytes' })
    expect(logs[2]).toEqual(['[gemini.final.no-image]', logs[1][1]])
  }
})

test('concept prompts and returned suggestions use one ordered catalog per request', async () => {
  for (const choice of [{}, { creativeStyleId: 2 }, { styleGuideId: 7, creativeStyleId: 2 }]) {
    const api: any = {}
    let reads = 0
    let prompt = ''
    const deps = {
      GoogleGenAI: class {
        models = { generateContent: ({ contents }: { contents: string }) => {
          prompt = contents
          return { text: JSON.stringify([{ creativeStyleId: 1, creativeStyleName: 'One' }, { creativeStyleId: 99 }]) }
        } }
      },
      Type: {}, getServerAppSettings: () => ({ geminiApiKey: 'fixture' }),
      getAppSettings: () => ({ conceptGeneratorPrompt: 'Fixture' }),
      getActiveCreativeStyles: () => {
        reads++
        return [{ id: 1, name: 'One' }, { id: 2, name: 'Two' }]
      },
      getAssetsByIds: () => [],
      getStyleGuidesByIds: (ids: number[]) => ids.map(id => ({ id, name: 'Guide', content: 'Instructions' }))
    }
    new Function('exports', 'require', 'Math', outputText)(api, () => deps, { random: () => 0, floor: Math.floor })
    const results = await api.generateConceptSeeds({ ...choice, aspectRatios: ['1:1'], mediaChannels: ['Web'], conceptCount: 2 })
    expect(reads).toBe(1)
    if (choice.styleGuideId) {
      expect(prompt).toContain('Guia de estilo aplicada: Guide')
      expect(results.map((s: any) => s.creativeStyleName)).toEqual(['', ''])
      expect(results.map((s: any) => s.creativeStyleId)).toEqual([null, null])
    } else if (choice.creativeStyleId) {
      expect(prompt).toContain('Estilo creativo fijo: Two')
      expect(results.map((s: any) => s.creativeStyleId)).toEqual([2, 2])
    } else {
      expect(prompt).toMatch(/1\. \[2\] Two.*2\. \[1\] One/)
      expect(results).toEqual([{ creativeStyleId: 1, creativeStyleName: 'One' }, { creativeStyleId: null, creativeStyleName: '' }])
    }
  }
})

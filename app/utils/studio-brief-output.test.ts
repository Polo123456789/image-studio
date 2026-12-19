import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { parse, compileScript } from '@vue/compiler-sfc'
import { renderToString } from '@vue/server-renderer'
import ts from 'typescript'
import * as Vue from 'vue'
import * as brief from './studio-brief'

function compile(source: string, filename: string, overrides: Record<string, unknown> = {}): Vue.Component {
  const { descriptor } = parse(source, { filename })
  const result = compileScript(descriptor, { id: filename, inlineTemplate: true })
  const js = ts.transpileModule(result.content, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText
  const module = { exports: {} as { default?: Vue.Component } }
  new Function('require', 'module', 'exports', 'computed', js)((name: string) => {
    if (name === 'vue') return Vue
    if (name === '../../utils/studio-brief') return brief
    if (overrides[name]) return { default: overrides[name] }
    const path = resolve(dirname(filename), name)
    return { default: compile(readFileSync(path, 'utf8'), path) }
  }, module, module.exports, Vue.computed)
  return module.exports.default!
}
const filename = resolve('app/components/studio/StudioBriefOutputFields.vue')
const source = readFileSync(filename, 'utf8')
const fixture = JSON.parse(readFileSync('tests/fixtures/brief-output-before.json', 'utf8'))
const beforeScript = `<script setup lang="ts">
import { studioAspectRatios, studioResolutions, studioConceptCounts } from '../../utils/studio-brief'
import AppSelect from '../base/AppSelect.vue'
import StudioChipMultiSelect from './StudioChipMultiSelect.vue'
import StudioFieldSection from './StudioFieldSection.vue'
defineProps(['form'])
const selectedRatios = defineModel('selectedRatios', { required: true })
const aspectRatios = studioAspectRatios
const resolutions = studioResolutions
const conceptCounts = studioConceptCounts
</script>`
const current = compile(source, filename)

test('preserves all options, order and original defaults', () => {
  expect(brief.studioAspectRatios).toEqual(fixture.constants.studioAspectRatios)
  expect(brief.studioResolutions).toEqual(fixture.constants.studioResolutions)
  expect(brief.studioConceptCounts).toEqual(fixture.constants.studioConceptCounts)
  expect(brief.defaultStudioAspectRatios).toEqual(fixture.constants.defaultStudioAspectRatios)
  expect(brief.createStudioBriefFormState()).toMatchObject({ resolution: '1K rapido', conceptCount: 3 })
})

for (const page of ['new', 'edit'] as const) {
  const beforeSource = `<template>${fixture.templates[page]}</template>${beforeScript}`
  const original = compile(beforeSource, filename)
  test(`${page}: exact HTML across resolutions, quantities, formats and 4K state`, async () => {
    for (const resolution of brief.studioResolutions) {
      for (const conceptCount of brief.studioConceptCounts) {
        for (const selectedRatios of [[], brief.defaultStudioAspectRatios, ['21:9', '4:5']]) {
          const props = { form: { ...brief.createStudioBriefFormState(), resolution, conceptCount }, selectedRatios }
          const html = await renderToString(Vue.createSSRApp(current, props))
          expect(html).toBe(await renderToString(Vue.createSSRApp(original, props)))
          expect(html.includes('Primero se generan previews en 1K.')).toBe(resolution.includes('4K'))
        }
      }
    }
  })
  test(`${page}: same models, numeric/string quantity, empty selection and write failures`, async () => {
    for (const text of [beforeSource, source]) {
      const controls: Record<string, unknown>[] = []
      const capture = Vue.defineComponent({ inheritAttrs: false, setup(_, { attrs }) { controls.push(attrs); return () => Vue.h('span') } })
      const component = compile(text, filename, { '../base/AppSelect.vue': capture, './StudioChipMultiSelect.vue': capture })
      const form = brief.createStudioBriefFormState()
      let ratios = [...brief.defaultStudioAspectRatios]
      await renderToString(Vue.createSSRApp(component, { form, selectedRatios: ratios, 'onUpdate:selectedRatios': (value: string[]) => { ratios = value } }))
      expect(controls).toHaveLength(3)
      ;(controls[0]!['onUpdate:modelValue'] as Function)([])
      ;(controls[1]!['onUpdate:modelValue'] as Function)('4K alta calidad')
      ;(controls[2]!['onUpdate:modelValue'] as Function)(6)
      expect(form.conceptCount).toBe(6)
      ;(controls[2]!['onUpdate:modelValue'] as Function)('6')
      expect(ratios).toEqual([])
      expect(form.resolution).toBe('4K alta calidad')
      // Also preserve a legacy/programmatic string value; payload normalization stays in the builder.
      expect(form.conceptCount as unknown).toBe('6')
      expect(brief.buildStudioBriefPayload(form, [], ratios, null).conceptCount).toBe(6)
      const failure = new Error('Fixture write failure')
      Object.defineProperty(form, 'resolution', { set() { throw failure }, get() { return '1K rapido' } })
      expect(() => (controls[1]!['onUpdate:modelValue'] as Function)('reject')).toThrow(failure)
    }
  })
}

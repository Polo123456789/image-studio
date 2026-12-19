import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { parse, compileScript } from '@vue/compiler-sfc'
import { renderToString } from '@vue/server-renderer'
import ts from 'typescript'
import * as Vue from 'vue'
import { createStudioBriefFormState, studioMediaChannels } from './studio-brief'

function compile(source: string, filename: string, overrides: Record<string, unknown> = {}): Vue.Component {
  const { descriptor } = parse(source, { filename })
  const result = compileScript(descriptor, { id: filename, inlineTemplate: true })
  const js = ts.transpileModule(result.content, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText
  const module = { exports: {} as { default?: Vue.Component } }
  new Function('require', 'module', 'exports', 'computed', js)((name: string) => {
    if (name === 'vue') return Vue
    if (overrides[name]) return { default: overrides[name] }
    const path = resolve(dirname(filename), name)
    return { default: compile(readFileSync(path, 'utf8'), path) }
  }, module, module.exports, Vue.computed)
  return module.exports.default!
}
const filename = resolve('app/components/studio/StudioBriefContentFields.vue')
const source = readFileSync(filename, 'utf8')
const originals: Record<string, string> = JSON.parse(readFileSync('tests/fixtures/brief-content-before.json', 'utf8'))
const script = `<script setup lang="ts">
import AppTextarea from '../base/AppTextarea.vue'
import StudioFieldSection from './StudioFieldSection.vue'
import StudioChipMultiSelect from './StudioChipMultiSelect.vue'
defineProps(['form', 'mediaChannels', 'plainBriefDescription'])
const selectedMedia = defineModel('selectedMedia', { required: true })
</script>`
const current = compile(source, filename)
const descriptions = { new: 'Pega o escribe el brief completo que quieres pasarle a Gemini.', edit: 'Edita el brief completo que se enviara a Gemini.' }
for (const page of ['new', 'edit'] as const) {
  const originalSource = `<template>${originals[page]}</template>${script}`
  const original = compile(originalSource, filename)
  test.each(['guided', 'plain'] as const)(`${page}: exact HTML for %s mode, empty/default/selected channels`, async briefMode => {
    for (const selectedMedia of [[], ['Google Ads'], ['Instagram Stories', 'Google Ads']]) {
      const props = { form: { ...createStudioBriefFormState(), briefMode, audienceAction: '<acción>', keyMessage: 'Mensaje', additionalContext: 'Contexto', plainBrief: 'Brief <editable>' }, mediaChannels: studioMediaChannels, selectedMedia, plainBriefDescription: descriptions[page] }
      expect(await renderToString(Vue.createSSRApp(current, props))).toBe(await renderToString(Vue.createSSRApp(original, props)))
    }
  })
  test(`${page}: preserves field edits, selection events and write errors`, async () => {
    for (const text of [originalSource, source]) {
      const controls: Record<string, unknown>[] = []
      const capture = Vue.defineComponent({ inheritAttrs: false, setup(_, { attrs }) { controls.push(attrs); return () => Vue.h('span') } })
      const component = compile(text, filename, { '../base/AppTextarea.vue': capture, './StudioChipMultiSelect.vue': capture })
      const form = createStudioBriefFormState()
      let channels: string[] = []
      await renderToString(Vue.createSSRApp(component, { form, mediaChannels: studioMediaChannels, selectedMedia: [], plainBriefDescription: descriptions[page], 'onUpdate:selectedMedia': (value: string[]) => { channels = value } }))
      expect(controls).toHaveLength(4)
      ;(controls[0]!['onUpdate:modelValue'] as Function)('Nueva acción')
      ;(controls[1]!['onUpdate:modelValue'] as Function)('Nuevo mensaje')
      ;(controls[2]!['onUpdate:modelValue'] as Function)(['Google Ads'])
      ;(controls[3]!['onUpdate:modelValue'] as Function)('Nuevo contexto')
      expect([form.audienceAction, form.keyMessage, form.additionalContext]).toEqual(['Nueva acción', 'Nuevo mensaje', 'Nuevo contexto'])
      expect(channels).toEqual(['Google Ads'])
      const failure = new Error('Fixture write failure')
      Object.defineProperty(form, 'audienceAction', { set() { throw failure }, get() { return '' } })
      expect(() => (controls[0]!['onUpdate:modelValue'] as Function)('reject')).toThrow(failure)
    }
  })
}

for (const page of ['new', 'edit'] as const) {
  test(`${page}: plain edits preserve dormant guided values when changing modes`, async () => {
    for (const text of [`<template>${originals[page]}</template>${script}`, source]) {
      const controls: Record<string, unknown>[] = []
      const capture = Vue.defineComponent({ inheritAttrs: false, setup(_, { attrs }) { controls.push(attrs); return () => Vue.h('span') } })
      const component = compile(text, filename, { '../base/AppTextarea.vue': capture, './StudioChipMultiSelect.vue': capture })
      const form = { ...createStudioBriefFormState(), briefMode: 'plain' as const, audienceAction: 'Conservar acción', keyMessage: 'Conservar mensaje', additionalContext: 'Conservar contexto' }
      let channels: string[] = []
      await renderToString(Vue.createSSRApp(component, { form, mediaChannels: studioMediaChannels, selectedMedia: [], plainBriefDescription: descriptions[page], 'onUpdate:selectedMedia': (value: string[]) => { channels = value } }))
      expect(controls).toHaveLength(2)
      ;(controls[0]!['onUpdate:modelValue'] as Function)('Brief completo')
      ;(controls[1]!['onUpdate:modelValue'] as Function)(['Instagram Stories'])
      expect(form.plainBrief).toBe('Brief completo')
      expect(channels).toEqual(['Instagram Stories'])
      expect([form.audienceAction, form.keyMessage, form.additionalContext]).toEqual(['Conservar acción', 'Conservar mensaje', 'Conservar contexto'])
      const shown = await renderToString(Vue.createSSRApp(compile(text, filename), { form: { ...form, briefMode: 'guided' }, mediaChannels: studioMediaChannels, selectedMedia: channels, plainBriefDescription: descriptions[page] }))
      expect(shown).toContain('Conservar acción')
      expect(shown).not.toContain('Brief completo')
    }
  })
}

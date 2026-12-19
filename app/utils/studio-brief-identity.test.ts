import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { parse, compileScript } from '@vue/compiler-sfc'
import { renderToString } from '@vue/server-renderer'
import ts from 'typescript'
import * as Vue from 'vue'
import { createStudioBriefFormState, studioGoals } from './studio-brief'

function compile(source: string, filename: string, overrides: Record<string, unknown> = {}): Vue.Component {
  const { descriptor } = parse(source, { filename })
  const result = compileScript(descriptor, { id: filename, inlineTemplate: true })
  const js = ts.transpileModule(result.content, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText
  const module = { exports: {} as { default?: Vue.Component } }
  new Function('require', 'module', 'exports', js)((name: string) => {
    if (name === 'vue') return Vue
    if (overrides[name]) return { default: overrides[name] }
    const path = resolve(dirname(filename), name)
    return { default: compile(readFileSync(path, 'utf8'), path) }
  }, module, module.exports)
  return module.exports.default!
}

const filename = resolve('app/components/studio/StudioBriefIdentityFields.vue')
const source = readFileSync(filename, 'utf8')
const component = compile(source, filename)
const before = compile(`<template>${readFileSync('tests/fixtures/brief-identity-before.html', 'utf8')}</template>
<script setup lang="ts">
import { ref } from 'vue'
import AppInput from '../base/AppInput.vue'
import AppSelect from '../base/AppSelect.vue'
import StudioFieldSection from './StudioFieldSection.vue'
const props = defineProps(['form', 'brandOptions', 'goals', 'initialBrandId'])
const selectedBrandId = ref(props.initialBrandId)
</script>`, filename)
const brands = [{ id: 1, name: 'Primera', defaultStyleGuideId: null }, { id: 2, name: 'Segunda', defaultStyleGuideId: 5 }]

// Exact rendered HTML means labels, field order, attributes, classes, options and
// values stay equal under the existing CSS, including responsive classes.
test.each(['guided', 'plain'] as const)('preserves rendered fields in %s mode', async mode => {
  for (const selectedBrandId of ['', '1', '2', 'missing']) {
    const form = { ...createStudioBriefFormState(), briefMode: mode, projectName: 'Proyecto <nuevo>', goal: studioGoals[2]! }
    const props = { form, brandOptions: brands, goals: studioGoals, selectedBrandId }
    const current = await renderToString(Vue.createSSRApp(component, props))
    const original = await renderToString(Vue.createSSRApp(before, { form: props.form, brandOptions: props.brandOptions, goals: props.goals, initialBrandId: props.selectedBrandId }))
    expect(current).toBe(original)
  }
})

test('preserves defaults and empty brands without adding a layout wrapper', async () => {
  const props = { form: createStudioBriefFormState(), brandOptions: [], goals: studioGoals, selectedBrandId: '' }
  const html = await renderToString(Vue.createSSRApp(component, props))
  expect(html).toBe(await renderToString(Vue.createSSRApp(before, { form: props.form, brandOptions: props.brandOptions, goals: props.goals, initialBrandId: props.selectedBrandId })))
  expect(html.match(/<section /g)).toHaveLength(3)
})

test('forwards brand selection and edits the same form fields', async () => {
  const controls: Record<string, unknown>[] = []
  const capture = Vue.defineComponent({ inheritAttrs: false, setup(_, { attrs }) {
    controls.push(attrs)
    return () => Vue.h('span')
  } })
  const tested = compile(source, filename, { '../base/AppInput.vue': capture, '../base/AppSelect.vue': capture })
  const form = createStudioBriefFormState()
  let brand = ''
  await renderToString(Vue.createSSRApp(tested, {
    form, brandOptions: brands, goals: studioGoals, selectedBrandId: brand,
    'onUpdate:selectedBrandId': (value: string) => { brand = value }
  }))
  expect(controls).toHaveLength(3)
  ;(controls[0]!['onUpdate:modelValue'] as Function)('2')
  ;(controls[1]!['onUpdate:modelValue'] as Function)('Nuevo nombre')
  ;(controls[2]!['onUpdate:modelValue'] as Function)(studioGoals[1])
  expect(brand).toBe('2')
  expect(form.projectName).toBe('Nuevo nombre')
  expect(form.goal).toBe(studioGoals[1]!)
})

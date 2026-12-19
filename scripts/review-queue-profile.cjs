// Pass the previous useStudioReview.ts as a local file. Run from the repo root.
const { createRequire } = require('node:module')
const { readFileSync } = require('node:fs')
const source = process.cwd() + '/app/composables/useStudioReview.ts'
const local = createRequire(source)
const ts = local('typescript')
const { ref, effectScope } = local('vue')
const jiti = local('jiti').createJiti(source)

function load(path) {
  const exports = {}
  const { outputText } = ts.transpileModule(readFileSync(path, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
  })
  new Function('require', 'exports', outputText)(jiti, exports)
  return exports.useStudioReview
}

const versions = [load(process.argv[2]), load(source)]
const timings = [[], []]
for (let i = 0; i < 7; i++) {
  for (const index of [i % 2, 1 - i % 2]) {
    const scope = effectScope()
    scope.run(() => {
      const variants = Array.from({ length: 2000 }, (_, id) => ({ id: String(id), imageUrl: '/fixture.png' }))
      const concepts = ref([{ id: 'x', formats: [{ ratio: '1:1', variants }] }])
      const review = versions[index](concepts, ref('test'))
      const start = performance.now()
      review.openReview()
      for (let n = 0; n < 10; n++) {
        if (review.reviewCurrent.value.variant.id !== String(n)) throw Error('Wrong review order')
        review.reviewSkip()
      }
      if (i) timings[index].push(Math.round(performance.now() - start))
    })
    scope.stop()
  }
}
console.log(JSON.stringify({ beforeMs: timings[0], afterMs: timings[1] }))

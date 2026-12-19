import type { Ref } from 'vue'

export function createCrudActionRunner(
  saving: Ref<boolean>,
  feedback: Ref<string>,
  feedbackTone: Ref<'success' | 'error'>
) {
  return async function run<T>(request: () => Promise<T>, apply: (result: T) => void, errorMessage: (error: unknown) => string) {
    saving.value = true
    feedback.value = ''
    try {
      apply(await request())
    } catch (error) {
      feedback.value = errorMessage(error)
      feedbackTone.value = 'error'
    } finally {
      saving.value = false
    }
  }
}

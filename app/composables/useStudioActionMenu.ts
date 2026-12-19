export function useStudioActionMenu(resetOn: () => unknown[]) {
  const control = ref<HTMLElement | null>(null)
  const toggle = ref<HTMLButtonElement | null>(null)
  const open = ref(false)
  function closeMenu(restoreFocus = false) {
    open.value = false
    if (restoreFocus) toggle.value?.focus()
  }
  function onOutside(event: Event) {
    if (event.target instanceof Node && !control.value?.contains(event.target)) closeMenu()
  }
  watch(resetOn, () => closeMenu())
  onMounted(() => {
    document.addEventListener('pointerdown', onOutside)
    document.addEventListener('focusin', onOutside)
  })
  onBeforeUnmount(() => {
    document.removeEventListener('pointerdown', onOutside)
    document.removeEventListener('focusin', onOutside)
  })
  return { control, toggle, open, closeMenu }
}

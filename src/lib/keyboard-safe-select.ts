// Arrow keys on a closed select fire change per step in some browsers, so keyboard choices commit after a pause,
// on Enter, or on blur. The value is kept from the change event because a re-render can reset the select.
export function keyboardSafeSelect(commit: (value: string) => void, delayMs = 700) {
  let fromKeyboard = false
  let timer: ReturnType<typeof setTimeout> | undefined
  let pending = ''

  function flush() {
    if (timer === undefined) return
    clearTimeout(timer)
    timer = undefined
    commit(pending)
  }

  return {
    onkeydown(event: KeyboardEvent) {
      if (event.key === 'Enter') flush()
      else if (!['Tab', 'Escape', 'Shift', 'Control', 'Alt', 'Meta'].includes(event.key)) fromKeyboard = true
    },
    onpointerdown() {
      fromKeyboard = false
    },
    onchange(event: Event & { currentTarget: HTMLSelectElement }) {
      const { value } = event.currentTarget
      if (!fromKeyboard) {
        commit(value)
        return
      }
      pending = value
      clearTimeout(timer)
      timer = setTimeout(flush, delayMs)
    },
    onblur() {
      flush()
      fromKeyboard = false
    },
  }
}

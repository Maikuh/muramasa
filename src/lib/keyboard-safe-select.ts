// Arrow keys on a closed select fire change on each step in some browsers. Commit keyboard choices
// after a pause, on Enter, or on blur, so browsing options does not send every value to the amp.
export function keyboardSafeSelect(commit: (select: HTMLSelectElement) => void, delayMs = 700) {
  let fromKeyboard = false
  let timer: ReturnType<typeof setTimeout> | undefined

  function flush(select: HTMLSelectElement) {
    if (timer === undefined) return
    clearTimeout(timer)
    timer = undefined
    commit(select)
  }

  return {
    onkeydown(event: KeyboardEvent & { currentTarget: HTMLSelectElement }) {
      if (event.key === 'Enter') flush(event.currentTarget)
      else if (!['Tab', 'Escape', 'Shift', 'Control', 'Alt', 'Meta'].includes(event.key)) fromKeyboard = true
    },
    onpointerdown() {
      fromKeyboard = false
    },
    onchange(event: Event & { currentTarget: HTMLSelectElement }) {
      const select = event.currentTarget
      if (!fromKeyboard) {
        commit(select)
        return
      }
      clearTimeout(timer)
      timer = setTimeout(() => {
        timer = undefined
        commit(select)
      }, delayMs)
    },
    onblur(event: FocusEvent & { currentTarget: HTMLSelectElement }) {
      flush(event.currentTarget)
      fromKeyboard = false
    },
  }
}

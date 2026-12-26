<script lang="ts">
  interface Props {
    label: string
    value: number
    min: number
    max: number
    step?: number
    unit?: string
    hint?: string
    readout?: (value: number) => string
    disabled?: boolean
    onupdate: (value: number) => void
  }

  let { label, value, min, max, step = 1, unit, hint, readout, disabled = false, onupdate }: Props = $props()
  const id = $props.id()
  const hintId = $derived(hint ? `${id}-hint` : undefined)
  let drag: { pointer: number; x: number; y: number; value: number } | undefined
  let preview = $state<number>()
  let deferred = $state<number>()
  const displayValue = $derived(preview ?? deferred ?? value)
  const reading = $derived(readout?.(displayValue))
  const valueText = $derived(
    unit || reading ? [`${displayValue}${unit ? ` ${unit}` : ''}`, reading].filter(Boolean).join(', ') : undefined,
  )
  const fraction = $derived((displayValue - min) / (max - min))

  function start(event: PointerEvent) {
    if (event.button !== 0 || !event.isPrimary || disabled) return
    event.preventDefault()
    const input = event.currentTarget as HTMLInputElement
    input.focus({ preventScroll: true })
    input.setPointerCapture(event.pointerId)
    drag = { pointer: event.pointerId, x: event.clientX, y: event.clientY, value }
  }

  function turn(event: PointerEvent) {
    if (!drag || drag.pointer !== event.pointerId || disabled) return
    const travel = event.pointerType === 'touch' ? event.clientX - drag.x : drag.y - event.clientY
    const sensitivity = event.shiftKey ? 1800 : 180
    preview = quantize(drag.value + (travel * (max - min)) / sensitivity)
  }

  function stop(event: PointerEvent) {
    if (drag?.pointer !== event.pointerId) return
    const next = preview
    drag = undefined
    preview = undefined
    if (event.type !== 'pointerup' || next === undefined || next === value) return
    if (disabled) deferred = next
    else onupdate(next)
  }

  $effect(() => {
    if (disabled || deferred === undefined) return
    const next = deferred
    deferred = undefined
    if (next !== value) onupdate(next)
  })

  function enter(input: HTMLInputElement) {
    const entered = input.valueAsNumber
    const next = Number.isFinite(entered) ? quantize(entered) : value
    input.value = String(next)
    if (next !== value) onupdate(next)
  }

  function quantize(value: number) {
    const next = min + Math.round((value - min) / step) * step
    return Math.max(min, Math.min(max, next))
  }
</script>

<div class="knob-control">
  <label for={id}>{label}</label>
  <div class="knob" style:--turn={`${fraction * 270}deg`} style:--needle={`${fraction * 270 - 135}deg`}>
    <span class="knob-ring" aria-hidden="true"></span>
    <span class="knob-face" aria-hidden="true"><span></span></span>
    <input
      {id}
      type="range"
      {min}
      {max}
      {step}
      value={displayValue}
      {disabled}
      aria-describedby={hintId}
      aria-valuetext={valueText}
      oninput={(event) => onupdate(event.currentTarget.valueAsNumber)}
      onpointerdown={start}
      onpointermove={turn}
      onpointerup={stop}
      onlostpointercapture={stop}
    />
  </div>
  <span class="knob-value">
    <input
      type="number"
      {min}
      {max}
      {step}
      value={displayValue}
      {disabled}
      aria-describedby={hintId}
      aria-label={`${label} value${unit ? ` in ${unit}` : ''}`}
      onchange={(event) => enter(event.currentTarget)}
      onblur={(event) => enter(event.currentTarget)}
      onkeydown={(event) => {
        if (event.key === 'Enter') event.currentTarget.blur()
      }}
    />
    {#if unit}<small aria-hidden="true">{unit}</small>{/if}
  </span>
  {#if hint}<small class="control-hint" id={hintId}>{hint}</small>{/if}
  {#if reading}<small class="control-hint" aria-hidden="true">{reading}</small>{/if}
</div>

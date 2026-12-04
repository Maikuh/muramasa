<script lang="ts">
  interface Props {
    label: string
    value: number
    min: number
    max: number
    unit?: string
    disabled?: boolean
    onupdate: (value: number) => void
  }

  let { label, value, min, max, unit, disabled = false, onupdate }: Props = $props()
  const id = $props.id()
</script>

<div class="range-control">
  <div class="range-caption">
    <label for={id}>{label}</label>
    <span aria-hidden="true" class="range-value">{value}{#if unit} <small>{unit}</small>{/if}</span>
  </div>
  <input
    {id}
    type="range"
    {min}
    {max}
    {value}
    {disabled}
    aria-valuetext={unit ? `${value} ${unit}` : undefined}
    style:--fill={`${(value - min) / (max - min) * 100}%`}
    oninput={(event) => onupdate(event.currentTarget.valueAsNumber)}
  />
</div>

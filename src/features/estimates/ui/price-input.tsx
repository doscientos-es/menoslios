import { Input } from '@doscientos/ui'
import { useState } from 'react'

import { formLimits } from '@/shared/domain/form-limits'
import { centsToInput, parseEuros } from '@/shared/domain/money'

const maxCents = formLimits.monetaryAmount * 100

/** Keep leading zeroes, grouping, or more than two decimals out of the editable text. */
export function editablePriceText(value: string) {
  const raw = value.trim().replace(/\s/g, '')
  const clean = /^\d{1,3}(?:\.\d{3})+,\d{0,2}$/.test(raw) ? raw.replace(/\./g, '') : raw
  const match = /^(\d*)([.,]?)(\d*)$/.exec(clean)
  if (!match) return null
  const [, whole = '', separator = '', fraction = ''] = match
  return (
    (whole.replace(/^0+(?=\d)/, '') || (separator ? '0' : '')) +
    (separator ? separator + fraction.slice(0, 2) : '')
  )
}

/** Euro input that keeps the raw text while typing and commits cents on blur. */
export function PriceInput({
  cents,
  onCommit,
  label,
  className,
  invalid = false,
  describedBy,
}: {
  cents: number
  onCommit: (cents: number) => void
  label: string
  className?: string
  /** Marks the field in red after a failed submit. */
  invalid?: boolean
  describedBy?: string | undefined
}) {
  const [draft, setDraft] = useState<string | null>(null)
  return (
    <Input
      aria-label={label}
      aria-invalid={invalid || undefined}
      aria-describedby={describedBy}
      placeholder="0"
      maxLength={18}
      inputMode="decimal"
      className={`text-right tabular-nums ${className ?? ''}`}
      value={draft ?? (cents === 0 ? '' : centsToInput(cents).replace(/,00$/, ''))}
      onChange={(event) => {
        const value = editablePriceText(event.target.value)
        if (value !== null) setDraft(value)
      }}
      onBlur={() => {
        if (draft !== null) onCommit(Math.min(maxCents, Math.max(0, parseEuros(draft))))
        setDraft(null)
      }}
    />
  )
}

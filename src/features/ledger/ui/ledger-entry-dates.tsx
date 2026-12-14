import { IconButton, Input } from '@doscientos/ui'
import { X } from '@phosphor-icons/react'
import { useId, useRef } from 'react'

import { FormField, TextField } from '@/shared/ui/form'

export function LedgerEntryDates({
  date,
  onDateChange,
  payment,
}: {
  date: string
  onDateChange: (value: string) => void
  payment?:
    | {
        value: string
        onChange: (value: string) => void
        max: string
        invalid: boolean
      }
    | undefined
}) {
  const hintId = useId()
  const errorId = useId()
  const paidInput = useRef<HTMLInputElement>(null)
  return (
    <div className={payment ? 'grid gap-3 sm:grid-cols-2' : undefined}>
      <TextField
        label={payment ? 'Fecha de la factura' : 'Fecha'}
        type="date"
        placeholder="dd/mm/aaaa"
        value={date}
        onChange={onDateChange}
      />
      {payment ? (
        <div className="min-w-0">
          <div className="flex items-start gap-1">
            <FormField
              label="Fecha de pago"
              className="min-w-0 flex-1"
              helper="Solo si el gasto ya se ha pagado."
              helperId={hintId}
            >
              <Input
                ref={paidInput}
                name="paidOn"
                aria-label="Fecha de pago"
                type="date"
                value={payment.value}
                max={payment.max}
                aria-invalid={payment.invalid || undefined}
                aria-describedby={payment.invalid ? hintId + ' ' + errorId : hintId}
                onChange={(event) => payment.onChange(event.currentTarget.value)}
              />
            </FormField>
            {payment.value ? (
              <IconButton
                label="Quitar fecha de pago"
                type="button"
                variant="ghost"
                className="mt-5 min-h-11 min-w-11"
                onPress={() => {
                  payment.onChange('')
                  paidInput.current?.focus()
                }}
              >
                <X aria-hidden="true" size={14} />
              </IconButton>
            ) : null}
          </div>
          {payment.invalid ? (
            <p id={errorId} role="alert" className="text-destructive mt-1 text-xs">
              Introduce una fecha válida que no sea posterior a hoy.
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

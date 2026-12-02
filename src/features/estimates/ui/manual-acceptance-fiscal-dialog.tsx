import {
  Button,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogRoot,
  DialogTitle,
} from '@doscientos/ui'

import { TextField } from '@/shared/ui/form'

import type {
  EstimateFiscalData,
  EstimateFiscalField,
} from '../application/estimate-publication-actions'

const fields = {
  name: { label: 'Nombre fiscal o razón social', placeholder: 'Nombre fiscal', maxLength: 160 },
  taxId: {
    label: 'NIF o identificador fiscal',
    placeholder: 'Identificador fiscal',
    maxLength: 40,
  },
  address: { label: 'Dirección fiscal', placeholder: 'Calle y número', maxLength: 500 },
  postalCode: { label: 'Código postal', placeholder: 'Código postal', maxLength: 20 },
  city: { label: 'Localidad', placeholder: 'Localidad', maxLength: 120 },
} satisfies Record<EstimateFiscalField, { label: string; placeholder: string; maxLength: number }>

export function ManualAcceptanceFiscalDialog({
  draft,
  missing,
  values,
  busy,
  error,
  onChange,
  onClose,
  onConfirm,
}: {
  draft: boolean
  missing: readonly EstimateFiscalField[]
  values: EstimateFiscalData
  busy: boolean
  error?: string | undefined
  onChange: (field: EstimateFiscalField, value: string) => void
  onClose: () => void
  onConfirm: () => void
}) {
  if (!missing.length) return null
  return (
    <DialogRoot
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose()
      }}
    >
      <DialogContent
        className="app-dialog max-h-[90dvh] w-full overflow-y-auto"
        showCloseButton={!busy}
      >
        <DialogHeader>
          <DialogTitle>Completa los datos fiscales</DialogTitle>
          <DialogDescription>
            Solo te pedimos los datos que faltan. Se guardarán en la ficha del cliente al aprobar el
            presupuesto.
          </DialogDescription>
        </DialogHeader>
        {draft ? (
          <p className="text-muted-foreground text-sm">
            Al aprobar se publicará esta versión sin enviar ningún correo.
          </p>
        ) : null}
        <fieldset disabled={busy} className="space-y-3">
          {missing.map((field) => (
            <TextField
              key={field}
              {...fields[field]}
              value={values[field] ?? ''}
              onChange={(value) => onChange(field, value)}
              required
            />
          ))}
        </fieldset>
        {error ? (
          <p role="alert" className="text-destructive text-sm">
            {error}
          </p>
        ) : null}
        <DialogFooter className="flex-wrap">
          <DialogClose variant="outline" className="min-h-11" isDisabled={busy}>
            Cancelar
          </DialogClose>
          <Button
            className="min-h-11"
            isDisabled={busy || missing.some((field) => !values[field]?.trim())}
            onPress={onConfirm}
          >
            {busy ? 'Aprobando…' : 'Guardar y aprobar'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </DialogRoot>
  )
}

import { useState } from 'react'

import { SelectField, TextField } from '@/shared/ui/form'
import { FormDialog } from '@/shared/ui/form-dialog'

import { createCatalogAttribute } from '../application/catalog-actions'
import { catalogAttributeTypes, type CatalogAttribute } from '../domain/catalog-attributes'

export function CatalogAttributesDialog({
  tenantId,
  attributes,
  onAdded,
  onClose,
}: {
  tenantId: string
  attributes: CatalogAttribute[]
  onAdded: () => Promise<unknown>
  onClose: () => void
}) {
  const [label, setLabel] = useState('')
  const [type, setType] = useState<CatalogAttribute['type']>('text')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  async function submit() {
    if (saving || !label.trim()) return
    setSaving(true)
    setError('')
    try {
      await createCatalogAttribute(tenantId, label.trim(), type)
      setLabel('')
      await onAdded()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo crear el atributo.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <FormDialog
      open
      onOpenChange={(previous) => {
        if (!previous && !saving) onClose()
      }}
      title="Atributos del catálogo"
      description="Cada atributo es un campo de la ficha. También puedes mostrarlo como columna o rellenarlo desde un Excel."
      submitLabel="Crear atributo"
      submitDisabled={!label.trim()}
      isSubmitting={saving}
      onSubmit={() => void submit()}
    >
      {attributes.length > 0 ? (
        <ul
          className="divide-border max-h-40 divide-y overflow-auto sm:col-span-2"
          aria-label="Atributos de la empresa"
        >
          {attributes.map((attribute) => (
            <li key={attribute.id} className="flex items-center justify-between gap-3 py-2 text-sm">
              <span className="font-medium break-words">{attribute.label}</span>
              <span className="text-muted-foreground text-right">
                {catalogAttributeTypes.find(({ value }) => value === attribute.type)?.label}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      <TextField
        label="Nombre del atributo"
        placeholder="Ej. Acabado"
        maxLength={80}
        required
        value={label}
        onChange={setLabel}
      />
      <SelectField
        label="Tipo de dato"
        value={type}
        options={[...catalogAttributeTypes]}
        onChange={(value) => setType(value as CatalogAttribute['type'])}
      />
      {error ? (
        <p role="alert" className="text-destructive text-sm sm:col-span-2">
          {error}
        </p>
      ) : null}
    </FormDialog>
  )
}

import { Button } from '@doscientos/ui'

import { supplierTaxRegimes } from '@/shared/domain/supplier-tax'
import { SelectField, TextField } from '@/shared/ui/form'

import {
  blankLine,
  blankTax,
  type FiscalInput,
  type InvoiceLineInput,
} from '../domain/supplier-invoice'

const vatFields = [
  ['rate', 'Tipo de IVA (%)'],
  ['base', 'Base (€)'],
  ['vat', 'Cuota (€)'],
  ['deduction', 'Deducible (%)'],
  ['withholding', 'Retención (€)'],
  ['surcharge', 'Recargo (€)'],
] as const
const lineFields = [
  ['quantity', 'Cantidad'],
  ['unitPrice', 'Precio unitario (€)'],
  ['discount', 'Descuento (%)'],
  ['rounding', 'Ajuste de redondeo (€)'],
  ['rate', 'Tipo de IVA (%)'],
  ['vat', 'Cuota de IVA (€)'],
] as const

export function SupplierFiscalFields({
  rows,
  onChange,
  disabled,
}: {
  rows: FiscalInput[]
  onChange: (rows: FiscalInput[]) => void
  disabled: boolean
}) {
  return (
    <section aria-label="Desglose fiscal" className="space-y-3 border-t pt-4">
      <h3 className="font-medium">Desglose fiscal</h3>
      {rows.map((row, index) => {
        const patch = (change: Partial<FiscalInput>) =>
          onChange(
            rows.map((item, position) => (position === index ? { ...item, ...change } : item)),
          )
        const untaxed = row.regime === 'exempt' || row.regime === 'outside'
        return (
          <fieldset key={index} className="grid gap-3 rounded-lg border p-3 sm:grid-cols-3">
            <legend className="px-1 text-sm">Grupo fiscal {index + 1}</legend>
            <SelectField
              label="Régimen fiscal"
              value={row.regime}
              isDisabled={disabled}
              options={[...supplierTaxRegimes]}
              onChange={(value) => {
                const option = supplierTaxRegimes.find((entry) => entry.value === value)
                if (option)
                  patch({
                    regime: option.value,
                    surcharge: option.value === 'ordinary' ? row.surcharge : '',
                  })
              }}
            />
            {vatFields
              .filter(
                ([key]) =>
                  !(untaxed && ['rate', 'vat', 'deduction'].includes(key)) &&
                  (key !== 'surcharge' || row.regime === 'ordinary'),
              )
              .map(([key, label]) => (
                <TextField
                  key={key}
                  label={label}
                  value={row[key]}
                  inputMode="decimal"
                  placeholder="0"
                  onChange={(value) => patch({ [key]: value })}
                />
              ))}
            {untaxed ? (
              <TextField
                label="Motivo fiscal"
                value={row.reason}
                placeholder="Motivo impreso en el documento"
                maxLength={200}
                onChange={(reason) => patch({ reason })}
              />
            ) : null}
            <Button
              type="button"
              size="sm"
              variant="outline"
              isDisabled={disabled || rows.length < 2}
              onPress={() => onChange(rows.filter((_, position) => position !== index))}
            >
              Quitar grupo
            </Button>
          </fieldset>
        )
      })}
      {rows.length < 30 ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          isDisabled={disabled}
          onPress={() => onChange([...rows, blankTax])}
        >
          Añadir grupo fiscal
        </Button>
      ) : null}
    </section>
  )
}

export function SupplierInvoiceLines({
  rows,
  onChange,
  materials,
  disabled,
}: {
  rows: InvoiceLineInput[]
  onChange: (rows: InvoiceLineInput[]) => void
  materials: { id: string; name: string; unit: string }[]
  disabled: boolean
}) {
  return (
    <section className="space-y-3 border-t pt-4" aria-label="Líneas del documento">
      <h3 className="font-medium">Líneas del documento</h3>
      {rows.map((row, index) => {
        const patch = (change: Partial<InvoiceLineInput>) =>
          onChange(
            rows.map((item, position) => (position === index ? { ...item, ...change } : item)),
          )
        return (
          <fieldset key={index} className="grid gap-3 rounded-lg border p-3 sm:grid-cols-3">
            <legend className="px-1 text-sm">Línea {index + 1}</legend>
            <TextField
              label="Descripción"
              value={row.description}
              placeholder="Descripción de la partida"
              maxLength={200}
              onChange={(description) => patch({ description })}
            />
            <TextField
              label="Referencia de proveedor"
              value={row.reference}
              placeholder="Referencia"
              maxLength={60}
              onChange={(reference) => patch({ reference })}
            />
            <SelectField
              label="Material del catálogo"
              value={row.catalogId}
              isDisabled={disabled}
              options={[
                { value: '', label: 'Sin vincular' },
                ...materials.map((material) => ({ value: material.id, label: material.name })),
              ]}
              onChange={(catalogId) =>
                patch({
                  catalogId,
                  unit: materials.find((material) => material.id === catalogId)?.unit ?? row.unit,
                })
              }
            />
            <TextField
              label="Unidad de compra"
              value={row.unit}
              placeholder="ud"
              maxLength={40}
              onChange={(unit) => patch({ unit })}
            />
            <SelectField
              label="Régimen de la línea"
              value={row.regime}
              isDisabled={disabled}
              options={[...supplierTaxRegimes]}
              onChange={(value) => {
                const option = supplierTaxRegimes.find((entry) => entry.value === value)
                if (option) patch({ regime: option.value })
              }}
            />
            {lineFields.map(([key, label]) => (
              <TextField
                key={key}
                label={label}
                value={row[key]}
                inputMode="decimal"
                placeholder="0"
                onChange={(value) => patch({ [key]: value })}
              />
            ))}
            <Button
              type="button"
              size="sm"
              variant="outline"
              isDisabled={disabled}
              onPress={() => onChange(rows.filter((_, position) => position !== index))}
            >
              Quitar línea
            </Button>
          </fieldset>
        )
      })}
      {rows.length < 160 ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          isDisabled={disabled}
          onPress={() => onChange([...rows, blankLine])}
        >
          Añadir línea
        </Button>
      ) : null}
    </section>
  )
}

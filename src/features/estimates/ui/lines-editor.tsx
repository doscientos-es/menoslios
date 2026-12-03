import {
  AutocompleteCombobox,
  Button,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  HighlightMatch,
  Input,
  Textarea,
  toast,
} from '@doscientos/ui'
import { ArrowDown, ArrowUp, Copy, DotsThree, Trash } from '@phosphor-icons/react'
import { useId, useState } from 'react'

import {
  clampPercent,
  lineNetCents,
  normalizeQuantity,
  quantityDecimals,
} from '@/shared/domain/estimate'
import { formLimits } from '@/shared/domain/form-limits'
import { formatEuros, lineTotal, parseOptionalUnitPrice } from '@/shared/domain/money'
import type { CatalogItem, Estimate, EstimateLine } from '@/shared/domain/types'
import { newId } from '@/shared/store/store'
import { SelectField } from '@/shared/ui/form'
import { FormDialog } from '@/shared/ui/form-dialog'

import { usePatchEstimate } from './estimate-draft-context'
import { PriceInput } from './price-input'

import './lines-editor.css'

const FREE_KEY = '__free__'
const gridCols = 'estimate-line__grid items-end gap-2'
const unitOptions = [
  'ud',
  'h',
  'min',
  'día',
  'km',
  'm',
  'm²',
  'm³',
  'kg',
  'g',
  'L',
  't',
  'mes',
  'viaje',
  'servicio',
  'visita',
  'par',
  'lote',
  '%',
].map((value) => ({ value, label: value }))

function lineUnitOptions(currentUnit: string) {
  return currentUnit && !unitOptions.some(({ value }) => value === currentUnit)
    ? [{ value: currentUnit, label: currentUnit }, ...unitOptions]
    : unitOptions
}

/** Visible field label when there is not enough room for the column headers. */
function MobileLabel({ children }: { children: string }) {
  return (
    <span className="estimate-line__mobile-label text-muted-foreground mb-1 block text-xs">
      {children}
    </span>
  )
}

type PickerItem = { key: string; label: string; meta?: string; free?: boolean }

export function LinesEditor({
  estimate,
  catalog,
  onChange,
}: {
  estimate: Estimate
  catalog: CatalogItem[]
  onChange?: (lines: EstimateLine[]) => void
}) {
  const patchEstimate = usePatchEstimate()
  const pendingPriceId = useId()
  const [query, setQuery] = useState('')
  const [unpricedItemId, setUnpricedItemId] = useState<string | null>(null)
  const [pendingPrice, setPendingPrice] = useState('')
  const unpricedItem = catalog.find(({ id }) => id === unpricedItemId)
  const proposedPrice = parseOptionalUnitPrice(
    pendingPrice,
    Math.round(formLimits.monetaryAmount * 100),
  )

  function setLines(lines: EstimateLine[]) {
    if (onChange && lines.length > 500) {
      toast.error('Máximo 500 partidas por sección. Añade otro bloque de precios.')
      return
    }
    if (onChange) onChange(lines)
    else patchEstimate(estimate.id, { lines })
  }

  function updateLine(id: string, patch: Partial<EstimateLine>) {
    setLines(estimate.lines.map((line) => (line.id === id ? { ...line, ...patch } : line)))
  }

  function duplicateLine(id: string) {
    const index = estimate.lines.findIndex((line) => line.id === id)
    const source = estimate.lines[index]
    if (!source) return
    setLines([
      ...estimate.lines.slice(0, index + 1),
      { ...source, id: newId() },
      ...estimate.lines.slice(index + 1),
    ])
  }

  function moveLine(id: string, direction: -1 | 1) {
    const index = estimate.lines.findIndex((line) => line.id === id)
    const nextIndex = index + direction
    const current = estimate.lines[index]
    const next = estimate.lines[nextIndex]
    if (!current || !next) return
    const lines = [...estimate.lines]
    lines[index] = next
    lines[nextIndex] = current
    setLines(lines)
  }

  function removeLine(id: string) {
    setLines(estimate.lines.filter((line) => line.id !== id))
  }

  function addFromCatalog(item: CatalogItem, unitPriceCents: number) {
    setLines([
      ...estimate.lines,
      {
        id: newId(),
        catalogItemId: item.id,
        description: item.name,
        kind: item.kind,
        unit: item.unit,
        quantity: 1,
        unitPriceCents,
        discountPercent: 0,
      },
    ])
  }

  function addFree(description = '') {
    setLines([
      ...estimate.lines,
      {
        id: newId(),
        catalogItemId: null,
        description,
        kind: 'other',
        unit: 'ud',
        quantity: 1,
        unitPriceCents: 0,
        discountPercent: 0,
      },
    ])
  }

  function addFromPicker(key: string | number | null) {
    if (key === null) return
    if (key === FREE_KEY) addFree(query.trim())
    else {
      const item = catalog.find(({ id }) => id === key)
      if (!item) return
      if (item.unitPriceCents === null) {
        setPendingPrice('')
        setUnpricedItemId(item.id)
      } else {
        addFromCatalog(item, item.unitPriceCents)
      }
    }
    setQuery('')
  }

  const pickerItems: PickerItem[] = [
    ...(query.trim() ? [{ key: FREE_KEY, label: query, free: true }] : []),
    ...catalog.map((item) => ({
      key: item.id,
      label: item.name,
      meta:
        item.unitPriceCents === null
          ? 'Sin precio'
          : `${formatEuros(item.unitPriceCents)} / ${item.unit}`,
    })),
  ]

  return (
    <div className="estimate-lines space-y-3">
      {estimate.lines.length > 0 ? (
        <div className="space-y-2">
          <div
            className={`${gridCols} estimate-line__header text-muted-foreground px-3 text-xs font-medium`}
          >
            <span>Descripción</span>
            <span className="text-right">Cantidad</span>
            <span>Unidad</span>
            <span className="text-right">Precio ud. sin IVA</span>
            <span className="text-right">Dto. %</span>
            <span className="text-right">Total</span>
            <span aria-hidden="true" />
          </div>
          {estimate.lines.map((line, lineIndex) => (
            <div
              key={line.id}
              className="border-border bg-background focus-within:border-ring/60 rounded-lg border p-3 shadow-(--ui-shadow-hairline) transition-colors"
            >
              <div className={gridCols}>
                <Input
                  aria-label="Descripción"
                  maxLength={formLimits.estimateLineDescription}
                  placeholder="Describe el trabajo o material"
                  className="estimate-line__description h-8 min-h-11 min-w-0 px-2 md:min-h-8"
                  value={line.description}
                  onChange={(event) => updateLine(line.id, { description: event.target.value })}
                />
                <div className="min-w-0">
                  <MobileLabel>Cantidad</MobileLabel>
                  <Input
                    aria-label="Cantidad"
                    type="number"
                    inputMode={quantityDecimals(line.unit) ? 'decimal' : 'numeric'}
                    min={0}
                    max={formLimits.quantity}
                    step={quantityDecimals(line.unit) ? '0.01' : '1'}
                    className="h-8 min-h-11 min-w-0 px-2 text-right tabular-nums md:min-h-8"
                    value={line.quantity}
                    onChange={(event) =>
                      updateLine(line.id, {
                        quantity: normalizeQuantity(
                          Number(event.target.value),
                          line.unit,
                          formLimits.quantity,
                        ),
                      })
                    }
                  />
                </div>
                <div className="min-w-0">
                  <MobileLabel>Unidad</MobileLabel>
                  <SelectField
                    label="Unidad"
                    hideLabel
                    value={line.unit}
                    options={lineUnitOptions(line.unit)}
                    searchable={false}
                    className="estimate-line__unit min-w-0"
                    controlClassName="max-md:min-h-11"
                    onChange={(unit) =>
                      updateLine(line.id, {
                        unit,
                        quantity: normalizeQuantity(line.quantity, unit, formLimits.quantity),
                      })
                    }
                  />
                </div>
                <div className="min-w-0">
                  <MobileLabel>Precio ud. (€)</MobileLabel>
                  <PriceInput
                    label="Precio unitario"
                    cents={line.unitPriceCents}
                    className="h-8 min-h-11 min-w-0 px-2 md:min-h-8"
                    onCommit={(unitPriceCents) => updateLine(line.id, { unitPriceCents })}
                  />
                </div>
                <div className="min-w-0">
                  <MobileLabel>Dto. (%)</MobileLabel>
                  <Input
                    aria-label="Descuento de la línea (%)"
                    type="number"
                    inputMode="decimal"
                    min={0}
                    max={100}
                    step="0.01"
                    className="h-8 min-h-11 min-w-0 px-2 text-right tabular-nums md:min-h-8"
                    value={line.discountPercent || ''}
                    placeholder="0"
                    onChange={(event) =>
                      updateLine(line.id, {
                        discountPercent: Number(
                          clampPercent(Number(event.target.value) || 0).toFixed(2),
                        ),
                      })
                    }
                  />
                </div>
                <div className="estimate-line__total min-w-0">
                  <MobileLabel>Total</MobileLabel>
                  <p className="text-sm font-semibold tabular-nums">
                    {line.discountPercent > 0 ? (
                      <span className="text-muted-foreground mr-1 text-xs font-normal line-through">
                        {formatEuros(lineTotal(line.quantity, line.unitPriceCents))}
                      </span>
                    ) : null}
                    {formatEuros(lineNetCents(line))}
                  </p>
                </div>
                <div className="flex justify-end">
                  <DropdownMenuTrigger>
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      aria-label={`Más opciones de ${line.description || 'partida'}`}
                      className="max-md:min-h-11 max-md:min-w-11"
                    >
                      <DotsThree aria-hidden="true" weight="bold" className="size-4" />
                    </Button>
                    <DropdownMenuContent placement="bottom end">
                      <DropdownMenuItem onAction={() => duplicateLine(line.id)}>
                        <Copy aria-hidden="true" className="size-4" />
                        Duplicar partida
                      </DropdownMenuItem>
                      {lineIndex > 0 ? (
                        <DropdownMenuItem onAction={() => moveLine(line.id, -1)}>
                          <ArrowUp aria-hidden="true" className="size-4" />
                          Mover arriba
                        </DropdownMenuItem>
                      ) : null}
                      {lineIndex < estimate.lines.length - 1 ? (
                        <DropdownMenuItem onAction={() => moveLine(line.id, 1)}>
                          <ArrowDown aria-hidden="true" className="size-4" />
                          Mover abajo
                        </DropdownMenuItem>
                      ) : null}
                      <DropdownMenuSeparator />
                      <DropdownMenuItem variant="destructive" onAction={() => removeLine(line.id)}>
                        <Trash aria-hidden="true" className="size-4" />
                        Eliminar partida
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenuTrigger>
                </div>
              </div>
              <label
                htmlFor={`estimate-line-details-${line.id}`}
                className="text-muted-foreground mt-2 block text-xs"
              >
                <span className="mb-1 block">Descripción (opcional)</span>
                <Textarea
                  id={`estimate-line-details-${line.id}`}
                  aria-label="Descripción (opcional)"
                  maxLength={formLimits.estimateLineDetails}
                  placeholder="Especificaciones o detalles adicionales…"
                  rows={2}
                  className="bg-surface-subtle/50 min-h-16 resize-y px-2 py-1.5 text-sm"
                  value={line.details ?? ''}
                  onChange={(event) => updateLine(line.id, { details: event.target.value })}
                />
              </label>
            </div>
          ))}
        </div>
      ) : null}

      <div className="border-border bg-surface-subtle space-y-2 rounded-lg border border-dashed p-3">
        <p className="text-muted-foreground text-xs font-medium">Añadir partida</p>
        <div className="flex flex-col gap-2 sm:flex-row">
          <AutocompleteCombobox<PickerItem>
            aria-label="Buscar en el catálogo o escribir una partida"
            placeholder="Escribe para buscar en el catálogo o crear una partida nueva…"
            items={pickerItems}
            getItemKey={(item) => item.key}
            getItemLabel={(item) => item.label}
            suggestion={false}
            menuTrigger="focus"
            allowsEmptyCollection
            inputValue={query}
            onInputChange={setQuery}
            selectedKey={null}
            onSelectionChange={(key) => addFromPicker(key)}
            emptyState={
              <p className="text-muted-foreground px-3 py-4 text-center text-sm">
                Tu catálogo está vacío. Escribe y pulsa «Añadir».
              </p>
            }
            renderItem={(item, q) =>
              item.free ? (
                <span className="text-primary font-medium">
                  Añadir «{q.trim()}» como partida libre
                </span>
              ) : (
                <span className="flex w-full items-center justify-between gap-3">
                  <HighlightMatch text={item.label} query={q} />
                  <span className="text-muted-foreground text-xs tabular-nums">{item.meta}</span>
                </span>
              )
            }
          />
          <Button
            variant="outline"
            className="shrink-0"
            onPress={() => {
              addFree(query.trim())
              setQuery('')
            }}
          >
            Añadir
          </Button>
        </div>
      </div>
      {unpricedItem ? (
        <FormDialog
          open
          compact
          onOpenChange={(open) => {
            if (!open) setUnpricedItemId(null)
          }}
          title="Pon el precio de la partida"
          description={`${unpricedItem.name} no tiene precio en el catálogo. Este importe solo se aplica a este presupuesto.`}
          submitLabel="Añadir partida"
          submitDisabled={!proposedPrice.ok || proposedPrice.cents === null}
          onSubmit={() => {
            if (!proposedPrice.ok || proposedPrice.cents === null) return
            addFromCatalog(unpricedItem, proposedPrice.cents)
            setUnpricedItemId(null)
          }}
        >
          <div className="space-y-1.5 sm:col-span-2">
            <label htmlFor={pendingPriceId} className="block text-sm font-medium">
              Precio unitario (€ sin IVA)
            </label>
            <Input
              id={pendingPriceId}
              placeholder="Ej. 25,00"
              value={pendingPrice}
              maxLength={18}
              inputMode="decimal"
              required
              aria-invalid={!proposedPrice.ok}
              aria-describedby={`${pendingPriceId}-error`}
              onChange={(event) => setPendingPrice(event.target.value)}
            />
            <p id={`${pendingPriceId}-error`} className="text-muted-foreground text-xs">
              {!proposedPrice.ok ? 'Introduce un importe válido en euros.' : ''}
            </p>
          </div>
        </FormDialog>
      ) : null}
    </div>
  )
}

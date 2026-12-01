import { Input, toast } from '@doscientos/ui'
import { FilePdfIcon } from '@phosphor-icons/react'
import { useEffect, useId, useRef, useState } from 'react'

import {
  readSupplierCatalogPdf,
  supplierCatalogSources,
  type SupplierCatalogSource,
} from '@/features/ai'
import { formLimits } from '@/shared/domain/form-limits'
import { formatEuros } from '@/shared/domain/money'
import type { CatalogItem } from '@/shared/domain/types'
import { newId } from '@/shared/store/store'
import { FormDialog } from '@/shared/ui/form-dialog'

import { saveCatalogItems } from '../application/catalog-actions'
import { prepareCatalogImports } from '../application/catalog-import'
import {
  newSupplierReview,
  prepareSupplierReview,
  type SupplierReviewRow,
} from '../application/supplier-catalog-review'

export function SupplierCatalogImportDialog({
  tenantId,
  supplier,
  catalog,
  onClose,
}: {
  tenantId: string
  supplier: SupplierCatalogSource
  catalog: readonly CatalogItem[]
  onClose: () => void
}) {
  const source = supplierCatalogSources[supplier]
  const formId = useId()
  const [file, setFile] = useState<File | null>(null)
  const [rows, setRows] = useState<SupplierReviewRow[]>([])
  const [truncated, setTruncated] = useState(false)
  const [reading, setReading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const request = useRef<AbortController | null>(null)
  const pendingWrite = useRef<{ key: string; items: CatalogItem[] } | null>(null)
  const inFlight = useRef(false)
  const { items, duplicates, errors } = prepareSupplierReview(rows, catalog)

  useEffect(() => () => request.current?.abort(), [])

  function update(
    id: number,
    patch: Partial<Pick<SupplierReviewRow, 'selected' | 'unit' | 'salePrice'>>,
  ) {
    setError('')
    setRows((current) => current.map((row) => (row.id === id ? { ...row, ...patch } : row)))
  }

  async function submit() {
    if (inFlight.current) return
    inFlight.current = true
    setError('')
    try {
      if (rows.length === 0 && file) {
        setReading(true)
        const controller = new AbortController()
        request.current = controller
        try {
          const result = await readSupplierCatalogPdf(tenantId, supplier, file, controller.signal)
          if (controller.signal.aborted) return
          if (result.supplier !== supplier) {
            setError(
              `No he podido reconocer este formato. Comprueba que has elegido un PDF de ${source.name}.`,
            )
          } else if (!result.lines.length) {
            setError('No se han podido leer partidas de material. Prueba con el PDF original.')
          } else {
            setRows(newSupplierReview(result.lines))
            setTruncated(result.truncated)
          }
        } catch (issue) {
          if (!controller.signal.aborted) {
            setError(issue instanceof Error ? issue.message : 'No se pudo leer este PDF.')
          }
        } finally {
          if (!controller.signal.aborted) setReading(false)
          request.current = null
        }
      } else if (items.length && !errors.size) {
        setSaving(true)
        const key = JSON.stringify(items)
        if (pendingWrite.current?.key !== key) {
          pendingWrite.current = {
            key,
            items: prepareCatalogImports(items, catalog, tenantId, newId),
          }
        }
        await saveCatalogItems(tenantId, pendingWrite.current.items, true)
        toast.success(
          items.length === 1
            ? 'Artículo añadido al catálogo'
            : `${items.length} artículos añadidos al catálogo`,
        )
        onClose()
      }
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : 'No se pudo guardar el catálogo.')
    } finally {
      inFlight.current = false
      setSaving(false)
    }
  }

  const reviewing = rows.length > 0
  return (
    <FormDialog
      open
      wide={reviewing}
      onOpenChange={(open) => !open && onClose()}
      title={`Importar un PDF de ${source.name}`}
      description={
        reviewing
          ? 'Elige qué materiales guardar. Puedes poner el precio de venta ahora o al presupuestar.'
          : `Usa una ${source.document} en PDF.`
      }
      submitLabel={
        reviewing
          ? items.length
            ? `Añadir ${items.length} ${items.length === 1 ? 'artículo' : 'artículos'}`
            : 'Añadir al catálogo'
          : 'Leer PDF con Lía'
      }
      submitDisabled={reading || (reviewing ? !items.length || errors.size > 0 : !file)}
      isSubmitting={saving}
      isDirty={rows.some((row) => row.selected)}
      onSubmit={() => void submit()}
    >
      {!reviewing ? (
        <div className="space-y-2 sm:col-span-2">
          <label
            htmlFor={`${formId}-pdf`}
            className="border-border bg-muted/40 flex cursor-pointer flex-col gap-3 rounded-xl border border-dashed p-4 text-sm"
          >
            <span className="flex items-center gap-2 font-medium">
              <FilePdfIcon aria-hidden="true" className="size-5" />
              Seleccionar PDF (hasta 2 MB)
            </span>
            <Input
              id={`${formId}-pdf`}
              type="file"
              accept=".pdf,application/pdf"
              disabled={reading}
              onChange={(event) => {
                setFile(event.target.files?.[0] ?? null)
                setError('')
              }}
            />
          </label>
          <p className="text-muted-foreground text-xs">
            Solo al pulsar «Leer PDF con Lía» se envía el documento al proveedor de IA para leer las
            partidas.
          </p>
          <a
            href={source.help}
            target="_blank"
            rel="noreferrer"
            className="text-primary inline-block text-sm underline underline-offset-2"
          >
            Dónde descargar el PDF de {source.name}
          </a>
        </div>
      ) : (
        <div className="space-y-3 sm:col-span-2">
          {truncated ? (
            <p className="bg-muted rounded-lg p-2 text-sm">
              Se muestran las primeras 25 líneas legibles. Divide el PDF para revisar el resto.
            </p>
          ) : null}
          <ul className="border-border divide-border divide-y rounded-xl border">
            {rows.map((row) => {
              const duplicate = duplicates.has(row.id)
              const message = errors.get(row.id)
              return (
                <li key={row.id} className="min-w-0 p-3">
                  <label className="flex min-h-11 cursor-pointer items-start gap-3">
                    <input
                      type="checkbox"
                      className="mt-1"
                      checked={row.selected}
                      disabled={duplicate && !row.selected}
                      onChange={(event) => update(row.id, { selected: event.target.checked })}
                    />
                    <span className="min-w-0 text-sm wrap-break-word">
                      <strong>{row.name}</strong>
                      <span className="text-muted-foreground mt-1 block text-xs">
                        {row.reference ? `Ref. ${row.reference}` : 'Se asignará una referencia'} ·{' '}
                        {row.netUnitCostCents === null
                          ? 'Coste no verificado'
                          : `Coste en el PDF: ${formatEuros(row.netUnitCostCents)} / ${row.sourceUnit}, sin IVA`}
                      </span>
                      {duplicate ? (
                        <span className="text-muted-foreground mt-1 block text-xs">
                          Esta referencia o artículo ya está incluido.
                        </span>
                      ) : null}
                    </span>
                  </label>
                  {row.selected && !duplicate ? (
                    <div className="mt-2 grid gap-2 pl-6 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
                      <label
                        htmlFor={`${formId}-unit-${row.id}`}
                        className="grid gap-1 text-xs font-medium"
                      >
                        Unidad
                        <Input
                          id={`${formId}-unit-${row.id}`}
                          aria-label={`Unidad de ${row.name}`}
                          value={row.unit ?? ''}
                          maxLength={formLimits.unit}
                          autoComplete="off"
                          placeholder="ud"
                          onChange={(event) => update(row.id, { unit: event.target.value })}
                        />
                      </label>
                      <label
                        htmlFor={`${formId}-price-${row.id}`}
                        className="grid gap-1 text-xs font-medium"
                      >
                        Precio de venta (opcional) · €/unidad sin IVA
                        <Input
                          id={`${formId}-price-${row.id}`}
                          aria-label={`Precio de venta de ${row.name}`}
                          value={row.salePrice}
                          inputMode="decimal"
                          maxLength={20}
                          autoComplete="off"
                          placeholder="Sin precio"
                          onChange={(event) => update(row.id, { salePrice: event.target.value })}
                        />
                      </label>
                    </div>
                  ) : null}
                  {message && !duplicate ? (
                    <p className="text-muted-foreground mt-1 pl-6 text-xs">{message}</p>
                  ) : null}
                </li>
              )
            })}
          </ul>
        </div>
      )}
      {reading ? (
        <output className="text-sm sm:col-span-2">Leyendo las partidas del PDF…</output>
      ) : null}
      {error ? (
        <p role="alert" className="text-destructive text-sm sm:col-span-2">
          {error}
        </p>
      ) : null}
    </FormDialog>
  )
}

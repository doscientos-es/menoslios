import {
  Button,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogRoot,
  DialogTitle,
  Spinner,
  toast,
} from '@doscientos/ui'
import { useMemo, useRef, useState } from 'react'

import { downloadTextFile } from '@/shared/domain/csv'
import { buildTemplateCsv } from '@/shared/domain/table-import'
import type { CatalogItem } from '@/shared/domain/types'
import { readSpreadsheet } from '@/shared/lib/read-spreadsheet'
import { newId } from '@/shared/store/store'
import { SelectField } from '@/shared/ui/form'

import { saveMappedCatalogImport } from '../application/catalog-actions'
import { catalogImportSchema, prepareCatalogImports } from '../application/catalog-import'
import {
  catalogMappingOptions,
  headerLine,
  mappingStorageKey,
  planCatalogMapping,
  rememberCatalogMapping,
  restoreCatalogMapping,
  type CatalogColumnMapping,
} from '../application/catalog-mapped-import'
import type { CatalogAttribute } from '../domain/catalog-attributes'

export function CatalogMappedImportDialog({
  tenantId,
  userId,
  catalog,
  attributes,
  onClose,
}: {
  tenantId: string
  userId: string
  catalog: CatalogItem[]
  attributes: CatalogAttribute[]
  onClose: () => void
}) {
  const [document, setDocument] = useState<{
    fileName: string
    rows: string[][]
    headers: string[]
  } | null>(null)
  const [mapping, setMapping] = useState<CatalogColumnMapping>([])
  const [updateExisting, setUpdateExisting] = useState(false)
  const [reading, setReading] = useState(false)
  const [importing, setImporting] = useState(false)
  const [error, setError] = useState('')
  const version = useRef(0)
  const submitting = useRef(false)
  const retry = useRef<{
    plan: object
    operations: Parameters<typeof saveMappedCatalogImport>[1]
  } | null>(null)
  const preferences = mappingStorageKey(tenantId, userId)
  const options = catalogMappingOptions(attributes)

  const plan = useMemo(
    () =>
      document
        ? planCatalogMapping(document.rows, mapping, attributes, catalog, updateExisting)
        : null,
    [document, mapping, attributes, catalog, updateExisting],
  )
  const rows = plan && 'rows' in plan ? plan.rows : []
  const creates = rows.filter((entry) => entry.kind === 'create')
  const updates = rows.filter((entry) => entry.kind === 'update')
  const skips = rows.filter((entry) => entry.kind === 'skip')
  const count = creates.length + updates.length

  function close() {
    if (submitting.current) return
    version.current++
    onClose()
  }

  async function pick(file: File | undefined) {
    if (!file || submitting.current) return
    const id = ++version.current
    setReading(true)
    setError('')
    setDocument(null)
    setUpdateExisting(false)
    try {
      const fileRows = await readSpreadsheet(file)
      if (version.current !== id) return
      const headers = fileRows[headerLine(fileRows)]
      if (!headers) throw new Error('El archivo está vacío.')
      if (headers.length > 80) throw new Error('Usa un archivo con hasta 80 columnas.')
      setDocument({ fileName: file.name, rows: fileRows, headers })
      setMapping(restoreCatalogMapping(preferences, headers, attributes))
    } catch (cause) {
      if (version.current === id)
        setError(cause instanceof Error ? cause.message : 'No se pudo leer el archivo.')
    } finally {
      if (version.current === id) setReading(false)
    }
  }

  async function runImport() {
    if (submitting.current || reading || !document || !plan || !count) return
    submitting.current = true
    setImporting(true)
    setError('')
    try {
      if (retry.current?.plan !== plan) {
        const newItems = prepareCatalogImports(
          creates.map(({ values }) => values),
          catalog,
          tenantId,
          newId,
        )
        const operations: Parameters<typeof saveMappedCatalogImport>[1] = [
          ...newItems.map((item) => ({ item, isUpdate: false })),
          ...updates.map(({ previous, values }) => ({
            item: { ...values, id: previous.id, tenantId },
            ...(previous.catalogRevision ? { expectedRevision: previous.catalogRevision } : {}),
            isUpdate: true,
          })),
        ]
        retry.current = { plan, operations }
      }
      await saveMappedCatalogImport(tenantId, retry.current.operations)
      rememberCatalogMapping(preferences, document.headers, mapping)
      toast.success(`Catálogo importado: ${creates.length} nuevos, ${updates.length} actualizados`)
      onClose()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo completar la importación.')
    } finally {
      submitting.current = false
      setImporting(false)
    }
  }

  return (
    <DialogRoot
      open
      onOpenChange={(open) => {
        if (!open) close()
      }}
    >
      <DialogContent className="app-dialog w-full" showCloseButton={!importing}>
        <DialogHeader className="pr-8">
          <DialogTitle>Importar catálogo</DialogTitle>
          <DialogDescription>
            Sube un Excel (.xlsx) o CSV y elige qué significa cada columna. No se guarda nada hasta
            confirmar.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <input
              type="file"
              accept=".xlsx,.csv,.txt"
              aria-label="Archivo de artículos"
              disabled={importing}
              className="border-input focus-visible:ring-ring max-w-full rounded-md border p-2 text-sm focus-visible:ring-2"
              onChange={(event) => {
                const file = event.currentTarget.files?.[0]
                event.currentTarget.value = ''
                void pick(file)
              }}
            />
            <Button
              size="sm"
              variant="ghost"
              onPress={() =>
                downloadTextFile('plantilla-catalogo.csv', buildTemplateCsv(catalogImportSchema))
              }
            >
              Descargar plantilla
            </Button>
          </div>
          {reading ? (
            <output className="flex items-center gap-2 text-sm">
              <Spinner /> Leyendo archivo…
            </output>
          ) : null}
          {document ? (
            <fieldset disabled={importing} className="space-y-3">
              <legend className="font-medium">Asignar columnas</legend>
              <p className="text-muted-foreground text-sm">
                {document.fileName} · Solo el nombre es obligatorio. Las referencias vacías se
                generan al crear.
              </p>
              <div className="border-border max-h-56 space-y-2 overflow-auto rounded-lg border p-3">
                {document.headers.map((header, index) => (
                  <SelectField
                    key={index}
                    label={`${index + 1}. ${header || 'Sin cabecera'}`}
                    value={mapping[index] ?? ''}
                    options={options}
                    onChange={(value) => {
                      setError('')
                      setMapping((previous) =>
                        previous.map((entry, position) => (position === index ? value : entry)),
                      )
                    }}
                  />
                ))}
              </div>
              {mapping.includes('Referencia') ? (
                <label className="flex items-start gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="mt-1"
                    checked={updateExisting}
                    onChange={(event) => setUpdateExisting(event.currentTarget.checked)}
                  />
                  <span>
                    Actualizar los artículos que coincidan por referencia. Los campos no asignados o
                    vacíos se conservan.
                  </span>
                </label>
              ) : null}
              {plan && 'error' in plan ? (
                <output className="text-muted-foreground block text-sm">{plan.error}</output>
              ) : null}
              {rows.length ? (
                <div className="space-y-2">
                  <output className="block text-sm font-medium">
                    {creates.length} por crear · {updates.length} por actualizar · {skips.length}{' '}
                    por omitir
                  </output>
                  <ul
                    className="bg-muted/30 max-h-44 space-y-1 overflow-auto rounded-lg p-2 text-sm"
                    aria-label="Vista previa de artículos"
                  >
                    {[...skips, ...updates, ...creates].slice(0, 100).map((row) => (
                      <li key={row.line} className="break-words">
                        Fila {row.line}:{' '}
                        {row.kind === 'skip'
                          ? `Omitir${row.name ? ` ${row.name}` : ''}. ${row.reason}`
                          : `${row.kind === 'create' ? 'Crear' : 'Actualizar'} ${row.values.name}${row.values.sku ? ` · ${row.values.sku}` : ' · referencia automática'}`}
                      </li>
                    ))}
                  </ul>
                  {rows.length > 100 ? (
                    <p className="text-muted-foreground text-xs">
                      Se muestran las primeras 100 operaciones.
                    </p>
                  ) : null}
                </div>
              ) : null}
            </fieldset>
          ) : null}
          {error ? (
            <p role="alert" className="text-destructive text-sm">
              {error}
            </p>
          ) : null}
        </div>
        <DialogFooter>
          <DialogClose variant="outline" isDisabled={importing}>
            Cancelar
          </DialogClose>
          <Button isDisabled={importing || reading || !count} onPress={() => void runImport()}>
            {importing
              ? 'Importando…'
              : count
                ? `Importar ${count} ${count === 1 ? 'artículo' : 'artículos'}`
                : 'Importar'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </DialogRoot>
  )
}

import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  DetailDrawer,
  DetailDrawerBody,
  DetailDrawerFooter,
  DetailDrawerHeader,
  DrawerDescription,
  DrawerTitle,
  toast,
} from '@doscientos/ui'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'

import { formatEuros, parseEuros } from '@/shared/domain/money'
import { calendarDate } from '@/shared/lib/date-range'
import { fieldIcons } from '@/shared/ui/field-icons'
import { SelectField, TextField } from '@/shared/ui/form'
import { EmptyPanel } from '@/shared/ui/page-states'

import type { ContractVisit } from '../application/contract-actions'
import {
  listContractCosts,
  loadContractCostSummary,
  recordContractCost,
  reverseContractCost,
  type ContractCostKind,
} from '../application/contract-cost-actions'

const kinds: Array<{ value: ContractCostKind; label: string; unit: string }> = [
  { value: 'labor', label: 'Horas', unit: 'h' },
  { value: 'material', label: 'Material', unit: 'ud' },
  { value: 'product', label: 'Producto', unit: 'ud' },
  { value: 'travel', label: 'Desplazamiento', unit: 'km' },
  { value: 'subcontract', label: 'Subcontrata', unit: 'ud' },
  { value: 'other', label: 'Otro', unit: 'ud' },
]

const costDate = new Intl.DateTimeFormat('es-ES', { dateStyle: 'medium' })

export function ContractCostsPanel({
  tenantId,
  contractId,
  visits,
}: {
  tenantId: string
  contractId: string
  visits: ContractVisit[]
}) {
  const queryClient = useQueryClient()
  const [page, setPage] = useState(0)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [reverseTarget, setReverseTarget] = useState<{
    id: string
    description: string
    signedTotalCents: number
  } | null>(null)
  const [touched, setTouched] = useState<Record<string, boolean>>({})
  const [kind, setKind] = useState<ContractCostKind>('labor')
  const [description, setDescription] = useState('')
  const [quantity, setQuantity] = useState('1')
  const [unit, setUnit] = useState('h')
  const [unitCost, setUnitCost] = useState('')
  const [incurredOn, setIncurredOn] = useState(new Date().toISOString().slice(0, 10))
  const [supplier, setSupplier] = useState('')
  const [visitId, setVisitId] = useState('')
  const [busy, setBusy] = useState(false)
  const operations = useRef(new Map<string, string>())
  const listKey = ['contract-costs', tenantId, contractId]
  const summaryKey = ['contract-cost-summary', tenantId, contractId]
  const list = useQuery({
    queryKey: [...listKey, page],
    queryFn: () => listContractCosts(tenantId, contractId, page),
  })
  const summary = useQuery({
    queryKey: summaryKey,
    queryFn: () => loadContractCostSummary(tenantId, contractId),
  })
  const parsedQuantity = Number(quantity.replace(',', '.'))
  const unitCostCents = parseEuros(unitCost)
  const quantityValid =
    /^\d+(?:[.,]\d{1,3})?$/.test(quantity.trim()) &&
    parsedQuantity > 0 &&
    parsedQuantity <= 999999999.999
  const unitCostValid =
    Number.isSafeInteger(unitCostCents) &&
    unitCostCents > 0 &&
    Math.round(parsedQuantity * unitCostCents) <= 9000000000000000
  const valid =
    description.trim().length > 0 &&
    quantityValid &&
    unit.trim().length > 0 &&
    unitCostValid &&
    Boolean(incurredOn)

  function touch(field: string) {
    setTouched((current) => (current[field] ? current : { ...current, [field]: true }))
  }

  async function refresh() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: listKey }),
      queryClient.invalidateQueries({ queryKey: summaryKey }),
      queryClient.invalidateQueries({ queryKey: ['contract-profitability', tenantId, contractId] }),
      queryClient.invalidateQueries({ queryKey: ['accounting-projects', tenantId] }),
    ])
  }

  async function add() {
    if (busy || !valid) return
    const payload = {
      tenantId,
      contractId,
      visitId: visitId || null,
      kind,
      description: description.trim(),
      quantity: parsedQuantity,
      unit: unit.trim(),
      unitCostCents,
      incurredOn,
      supplier: supplier.trim(),
    }
    const key = `add:${JSON.stringify(payload)}`
    let operationId = operations.current.get(key)
    if (!operationId) {
      operationId = crypto.randomUUID()
      operations.current.set(key, operationId)
    }
    setBusy(true)
    try {
      await recordContractCost({ ...payload, operationId })
      operations.current.delete(key)
      setDescription('')
      setQuantity('1')
      setUnitCost('')
      setVisitId('')
      setPage(0)
      setDrawerOpen(false)
      await refresh()
      toast.success('Coste registrado')
    } catch (error) {
      toast.error('No se pudo registrar el coste', {
        description: error instanceof Error ? error.message : 'Inténtalo de nuevo.',
      })
    } finally {
      setBusy(false)
    }
  }

  async function reverse(entryId: string) {
    if (busy) return
    const key = `reverse:${entryId}`
    let operationId = operations.current.get(key)
    if (!operationId) {
      operationId = crypto.randomUUID()
      operations.current.set(key, operationId)
    }
    setBusy(true)
    try {
      await reverseContractCost(tenantId, entryId, operationId)
      operations.current.delete(key)
      setReverseTarget(null)
      await refresh()
      toast.success('Coste anulado')
    } catch (error) {
      toast.error('No se pudo anular el coste', {
        description: error instanceof Error ? error.message : 'Inténtalo de nuevo.',
      })
    } finally {
      setBusy(false)
    }
  }

  const showEmptyCta = list.data !== undefined && list.data.entries.length === 0 && page === 0

  return (
    <>
      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-3">
          <CardTitle>Costes reales del contrato</CardTitle>
          {showEmptyCta ? null : <Button onPress={() => setDrawerOpen(true)}>Añadir coste</Button>}
        </CardHeader>
        <CardContent className="space-y-5 text-sm">
          {summary.isPending ? <output>Cargando costes…</output> : null}
          {summary.isError ? <p role="alert">{summary.error.message}</p> : null}
          {summary.data ? (
            <dl className="grid gap-2 sm:grid-cols-2">
              <div>
                <dt>Total neto</dt>
                <dd className="font-semibold">
                  {summary.data.activeCount
                    ? formatEuros(summary.data.netCents)
                    : 'Coste no informado'}
                </dd>
              </div>
              <div>
                <dt>Registros activos</dt>
                <dd className="font-semibold">{summary.data.activeCount}</dd>
              </div>
            </dl>
          ) : null}
          <p className="text-muted-foreground">
            La tarifa aplicada queda guardada en cada registro. Los costes no cargados y los gastos
            generales sin imputación no se consideran cero; el margen contractual aún no es
            calculable.
          </p>
          {list.isError ? <p role="alert">{list.error.message}</p> : null}
          {list.isPending ? <output>Cargando movimientos…</output> : null}
          {list.data?.entries.length ? (
            <>
              <ul className="divide-border border-border divide-y rounded-lg border text-sm">
                {list.data.entries.map((entry) => {
                  const reversed = list.data.reversedIds.includes(entry.id)
                  const annulled = Boolean(entry.reversal_of) || reversed
                  const kindLabel = kinds.find((item) => item.value === entry.kind)?.label ?? 'Otro'
                  return (
                    <li
                      key={entry.id}
                      className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"
                    >
                      <div className="min-w-0">
                        <p className={`font-medium ${annulled ? 'text-muted-foreground' : ''}`}>
                          {entry.description}
                        </p>
                        <p className="text-muted-foreground text-xs">
                          {kindLabel} · {costDate.format(calendarDate(entry.incurred_on))} ·{' '}
                          {entry.quantity} {entry.unit} × {formatEuros(entry.unit_cost_cents)}
                        </p>
                        {entry.supplier ? (
                          <p className="text-muted-foreground text-xs">{entry.supplier}</p>
                        ) : null}
                        {annulled ? (
                          <p className="text-muted-foreground text-xs">
                            {entry.reversal_of ? 'Anulación' : 'Anulado'}
                          </p>
                        ) : null}
                      </div>
                      <span className="flex shrink-0 items-center gap-2">
                        <strong className={annulled ? 'text-muted-foreground font-medium' : ''}>
                          {formatEuros(entry.signed_total_cost_cents)}
                        </strong>
                        {!entry.reversal_of && !reversed ? (
                          <Button
                            variant="outline"
                            size="sm"
                            onPress={() =>
                              setReverseTarget({
                                id: entry.id,
                                description: entry.description,
                                signedTotalCents: entry.signed_total_cost_cents,
                              })
                            }
                            isDisabled={busy}
                          >
                            Anular
                          </Button>
                        ) : null}
                      </span>
                    </li>
                  )
                })}
              </ul>
              <div className="flex items-center gap-3">
                <Button
                  variant="outline"
                  size="sm"
                  onPress={() => setPage(page - 1)}
                  isDisabled={page === 0}
                >
                  Anterior
                </Button>
                <span>Página {page + 1}</span>
                <Button
                  variant="outline"
                  size="sm"
                  onPress={() => setPage(page + 1)}
                  isDisabled={(page + 1) * list.data.pageSize >= list.data.count}
                >
                  Siguiente
                </Button>
              </div>
            </>
          ) : null}
          {list.data && list.data.entries.length === 0 ? (
            <EmptyPanel
              icon={fieldIcons.euro}
              title={page > 0 ? 'No hay costes en esta página' : 'Aún no hay costes registrados'}
              description={
                page > 0
                  ? 'Vuelve a la primera página para consultar los costes disponibles.'
                  : 'Registra los costes reales del contrato para completar el seguimiento de su rentabilidad.'
              }
            >
              {page > 0 ? (
                <Button variant="outline" onPress={() => setPage(0)}>
                  Volver a la primera página
                </Button>
              ) : (
                <Button onPress={() => setDrawerOpen(true)}>Añadir coste</Button>
              )}
            </EmptyPanel>
          ) : null}
        </CardContent>
      </Card>
      <DetailDrawer isOpen={drawerOpen} onOpenChange={setDrawerOpen}>
        <DetailDrawerHeader>
          <DrawerTitle>Añadir coste</DrawerTitle>
          <DrawerDescription>
            Registra un coste real del contrato. La lista de costes queda visible detrás.
          </DrawerDescription>
        </DetailDrawerHeader>
        <DetailDrawerBody>
          <div className="grid gap-4">
            <SelectField
              label="Tipo"
              value={kind}
              options={kinds.map(({ value, label }) => ({ value, label }))}
              onChange={(value) => {
                const selected = kinds.find((item) => item.value === value)
                if (selected) {
                  setKind(selected.value)
                  setUnit(selected.unit)
                }
              }}
            />
            <SelectField
              label="Visita"
              value={visitId}
              options={[
                { value: '', label: 'Coste general del contrato' },
                ...visits.map((visit) => ({
                  value: visit.id,
                  label: `${visit.contract_occurrence_on} · ${visit.title}`,
                })),
              ]}
              onChange={setVisitId}
            />
            <TextField
              label="Descripción"
              value={description}
              onChange={setDescription}
              onBlur={() => touch('description')}
              placeholder="Trabajo o consumo realizado"
              maxLength={300}
              error={
                touched.description && !description.trim()
                  ? 'Describe el coste para identificarlo.'
                  : undefined
              }
            />
            <TextField
              label="Cantidad"
              value={quantity}
              onChange={setQuantity}
              onBlur={() => touch('quantity')}
              placeholder="1"
              inputMode="numeric"
              error={
                touched.quantity && !quantityValid ? 'Indica una cantidad mayor que 0.' : undefined
              }
            />
            <TextField
              label="Unidad"
              value={unit}
              onChange={setUnit}
              onBlur={() => touch('unit')}
              placeholder="h"
              maxLength={30}
              error={touched.unit && !unit.trim() ? 'Indica la unidad (h, ud, km…).' : undefined}
            />
            <TextField
              label="Coste unitario, €"
              value={unitCost}
              onChange={setUnitCost}
              onBlur={() => touch('unitCost')}
              placeholder="25,00"
              inputMode="numeric"
              error={
                touched.unitCost && quantityValid && !unitCostValid
                  ? 'Indica un coste unitario mayor que 0 €.'
                  : undefined
              }
            />
            <TextField
              label="Fecha del coste"
              type="date"
              value={incurredOn}
              onChange={setIncurredOn}
              onBlur={() => touch('incurredOn')}
              placeholder="Fecha"
              error={touched.incurredOn && !incurredOn ? 'Indica la fecha del coste.' : undefined}
            />
            <TextField
              label="Proveedor"
              value={supplier}
              onChange={setSupplier}
              placeholder="Opcional"
              maxLength={200}
            />
          </div>
        </DetailDrawerBody>
        <DetailDrawerFooter>
          <Button variant="outline" onPress={() => setDrawerOpen(false)} isDisabled={busy}>
            Cancelar
          </Button>
          <Button onPress={() => void add()} isDisabled={busy || !valid}>
            {busy ? 'Guardando…' : 'Registrar coste'}
          </Button>
        </DetailDrawerFooter>
      </DetailDrawer>
      <AlertDialog
        open={reverseTarget !== null}
        onOpenChange={(open) => {
          if (!open) setReverseTarget(null)
        }}
      >
        <AlertDialogContent size="sm" className="app-dialog--alert">
          <AlertDialogHeader>
            <AlertDialogTitle>¿Anular este coste?</AlertDialogTitle>
            <AlertDialogDescription>
              {reverseTarget
                ? `Se registrará una anulación de «${reverseTarget.description} — ${formatEuros(reverseTarget.signedTotalCents)}». El coste original se conservará como anulado.`
                : null}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <Button
              variant="destructive"
              isDisabled={busy || !reverseTarget}
              onPress={() => {
                if (reverseTarget) void reverse(reverseTarget.id)
              }}
            >
              Anular coste
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}

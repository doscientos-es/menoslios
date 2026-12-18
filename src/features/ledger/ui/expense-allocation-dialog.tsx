import { Button, toast } from '@doscientos/ui'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'

import { formatEuros, parseEuros } from '@/shared/domain/money'
import type { LedgerEntry } from '@/shared/domain/types'
import { newId } from '@/shared/store/store'
import { SelectField, TextField } from '@/shared/ui/form'
import { FormDrawer } from '@/shared/ui/form-drawer'

import {
  allocateExpense,
  allocateSupplierLines,
  loadSupplierAllocationLines,
  loadAllocationTargets,
  loadExpenseAllocations,
  loadMatchingCosts,
  reverseExpenseAllocation,
} from '../application/expense-allocation-actions'

export function ExpenseAllocationDialog({
  entry,
  returnToEntry = false,
  onClose,
}: {
  entry: LedgerEntry | null
  returnToEntry?: boolean
  onClose: () => void
}) {
  const [basis, setBasis] = useState('amount')
  const [lineIds, setLineIds] = useState<number[]>([])
  const [targetKey, setTargetKey] = useState('')
  const [amount, setAmount] = useState('')
  const [costEntryId, setCostEntryId] = useState('')
  const [busy, setBusy] = useState(false)
  const queryClient = useQueryClient()
  const tenantId = entry?.tenantId ?? ''
  const expenseId = entry?.id ?? ''
  const allocationQuery = useQuery({
    queryKey: ['expense-allocations', tenantId, expenseId],
    queryFn: () => loadExpenseAllocations(tenantId, expenseId),
    enabled: !!entry,
  })
  const supplierLines = useQuery({
    queryKey: ['expense-allocations', tenantId, expenseId, 'supplier-lines'],
    queryFn: () => loadSupplierAllocationLines(tenantId, expenseId),
    enabled: !!entry?.supplierFiscal,
  })
  const targetQuery = useQuery({
    queryKey: ['allocation-targets', tenantId],
    queryFn: () => loadAllocationTargets(tenantId),
    enabled: !!entry,
  })
  const target = targetQuery.data?.find((item) => `${item.kind}:${item.id}` === targetKey)
  const costQuery = useQuery({
    queryKey: ['allocation-costs', tenantId, targetKey],
    queryFn: () => {
      if (!target) throw new Error('Selecciona un destino.')
      return loadMatchingCosts(tenantId, target)
    },
    enabled: !!target,
  })
  const allocated = allocationQuery.data?.reduce((sum, item) => sum + item.gross_cents, 0) ?? 0
  const sourceCents = entry?.supplierFiscal?.economicCents ?? entry?.amountCents ?? 0
  const remaining = Math.abs(sourceCents) - Math.abs(allocated)
  const eligible =
    supplierLines.data?.lines.filter(
      (line) => !line.allocated && Math.sign(line.cost_cents) === Math.sign(sourceCents),
    ) ?? []
  const percentage = Number(amount.replace(',', '.'))
  const grossCents =
    basis === 'percent'
      ? percentage > 0 && percentage <= 100
        ? Math.round((Math.abs(sourceCents) * percentage) / 100)
        : 0
      : basis === 'lines'
        ? eligible
            .filter((line) => lineIds.includes(line.position))
            .reduce((sum, line) => sum + Math.abs(line.cost_cents), 0)
        : parseEuros(amount)

  async function submit() {
    if (!entry || !target || busy || grossCents <= 0 || grossCents > remaining) return
    setBusy(true)
    try {
      if (basis === 'lines') {
        if (!supplierLines.data) return
        await allocateSupplierLines(
          tenantId,
          supplierLines.data.invoiceId,
          lineIds,
          target,
          costEntryId || null,
          newId(),
        )
      } else
        await allocateExpense({
          tenantId,
          ledgerEntryId: expenseId,
          target,
          grossCents,
          costEntryId: costEntryId || null,
          operationId: newId(),
        })
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['expense-allocations', tenantId, expenseId] }),
        queryClient.invalidateQueries({ queryKey: ['work-profitability', tenantId] }),
        queryClient.invalidateQueries({ queryKey: ['accounting-projects', tenantId] }),
        queryClient.invalidateQueries({ queryKey: ['contract-profitability', tenantId] }),
      ])
      setAmount('')
      setLineIds([])
      setCostEntryId('')
      toast.success('Gasto imputado')
    } catch (error) {
      toast.error('No se pudo imputar el gasto', {
        description: error instanceof Error ? error.message : 'Inténtalo de nuevo.',
      })
    } finally {
      setBusy(false)
    }
  }

  async function reverse(allocationId: string) {
    if (busy) return
    setBusy(true)
    try {
      await reverseExpenseAllocation(tenantId, allocationId, newId())
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['expense-allocations', tenantId, expenseId] }),
        queryClient.invalidateQueries({ queryKey: ['work-profitability', tenantId] }),
        queryClient.invalidateQueries({ queryKey: ['accounting-projects', tenantId] }),
        queryClient.invalidateQueries({ queryKey: ['contract-profitability', tenantId] }),
      ])
      toast.success('Imputación anulada')
    } catch (error) {
      toast.error('No se pudo anular la imputación', {
        description: error instanceof Error ? error.message : 'Inténtalo de nuevo.',
      })
    } finally {
      setBusy(false)
    }
  }

  return (
    <FormDrawer
      cancelLabel={returnToEntry ? 'Volver al detalle' : 'Cerrar'}
      open={!!entry}
      onOpenChange={(open) => {
        if (!open) {
          setTargetKey('')
          setBasis('amount')
          setLineIds([])
          setAmount('')
          setCostEntryId('')
          onClose()
        }
      }}
      isSubmitting={busy}
      title="Imputar gasto"
      description={entry ? `${entry.concept} · Disponible: ${formatEuros(remaining)}` : ''}
      submitLabel="Imputar"
      submitDisabled={
        busy ||
        !target ||
        grossCents <= 0 ||
        grossCents > remaining ||
        allocationQuery.isPending ||
        allocationQuery.isError ||
        targetQuery.isError
      }
      onSubmit={() => void submit()}
    >
      <SelectField
        label="Trabajo o contrato"
        value={targetKey}
        options={[
          { value: '', label: 'Seleccionar destino' },
          ...(targetQuery.data ?? []).map((item) => ({
            value: `${item.kind}:${item.id}`,
            label: `${item.kind === 'work' ? 'Trabajo' : 'Contrato'} · ${item.title}`,
          })),
        ]}
        onChange={(value) => {
          setTargetKey(value)
          setCostEntryId('')
        }}
      />
      <SelectField
        label="Forma de reparto"
        value={basis}
        options={[
          { value: 'amount', label: 'Por importe' },
          { value: 'percent', label: 'Por porcentaje' },
          ...(eligible.length ? [{ value: 'lines', label: 'Por líneas' }] : []),
        ]}
        onChange={(value) => {
          setBasis(value)
          setAmount('')
          setLineIds([])
        }}
      />
      {basis === 'lines' ? (
        <fieldset className="space-y-2 sm:col-span-2">
          <legend className="text-sm">Líneas pendientes de imputar</legend>
          {eligible.map((line) => (
            <label key={line.position} className="flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                checked={lineIds.includes(line.position)}
                onChange={(event) =>
                  setLineIds(
                    event.target.checked
                      ? [...lineIds, line.position]
                      : lineIds.filter((id) => id !== line.position),
                  )
                }
              />
              {line.description} · {formatEuros(line.cost_cents)}
            </label>
          ))}
        </fieldset>
      ) : (
        <TextField
          label={
            basis === 'percent'
              ? 'Porcentaje del gasto (%)'
              : entry?.supplierFiscal
                ? 'Coste económico (€)'
                : 'Importe con IVA (€)'
          }
          value={amount}
          onChange={setAmount}
          placeholder={entry ? formatEuros(remaining) : '0,00'}
          helper="Puedes imputar parte del gasto y repartir el resto después."
        />
      )}
      <SelectField
        label="Coste operativo ya registrado"
        value={costEntryId}
        options={[
          { value: '', label: 'Ninguno · sumar al coste real' },
          ...(costQuery.data ?? []).map((cost) => ({
            value: cost.id,
            label: `${cost.incurred_on} · ${cost.description} · ${formatEuros(cost.signed_total_cost_cents)}`,
          })),
        ]}
        onChange={setCostEntryId}
      />
      <p className="text-muted-foreground self-end text-xs">
        Si el mismo importe ya figura como material, horas u otro coste, vincúlalo aquí para no
        sumarlo dos veces. El importe sin IVA debe coincidir.
      </p>
      {entry?.vatBreakdown?.length ? (
        <p className="text-muted-foreground text-xs sm:col-span-2">
          En gastos con desglose, las imputaciones parciales reparten la base proporcionalmente al
          total del justificante.
        </p>
      ) : null}
      <div className="sm:col-span-2">
        {allocationQuery.isError ? <p role="alert">{allocationQuery.error.message}</p> : null}
        {targetQuery.isError ? <p role="alert">{targetQuery.error.message}</p> : null}
        {costQuery.isError ? <p role="alert">{costQuery.error.message}</p> : null}
        {allocationQuery.data?.length ? (
          <ul className="space-y-2" aria-label="Imputaciones activas">
            {allocationQuery.data.map((item) => {
              const destination = targetQuery.data?.find(
                (candidate) => candidate.id === (item.work_order_id ?? item.contract_id),
              )
              return (
                <li key={item.id} className="flex items-center justify-between gap-3 text-sm">
                  <span>
                    {destination?.title ?? 'Destino'} · {formatEuros(item.gross_cents)}
                    {entry?.supplierFiscal ? ' de coste' : ' con IVA'}
                    {item.work_cost_entry_id || item.contract_cost_entry_id
                      ? ' · coste ya registrado'
                      : ''}
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    isDisabled={busy}
                    onPress={() => void reverse(item.id)}
                  >
                    Anular
                  </Button>
                </li>
              )
            })}
          </ul>
        ) : null}
      </div>
    </FormDrawer>
  )
}

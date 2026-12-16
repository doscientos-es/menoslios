import { Button } from '@doscientos/ui'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'

import { formatEuros } from '@/shared/domain/money'
import { todayInMadrid } from '@/shared/lib/date-range'
import { SelectField, TextField } from '@/shared/ui/form'

import {
  invalidateSupplierInvoices,
  listSupplierCredits,
  listSupplierMovements,
  moveSupplierBalance,
  supplierPaymentOptions,
} from '../application/supplier-invoice-actions'
import { getCents } from '../domain/supplier-invoice'

const methods = [
  { value: 'transfer', label: 'Transferencia' },
  { value: 'cash', label: 'Efectivo' },
  { value: 'card', label: 'Tarjeta' },
  { value: 'other', label: 'Otro' },
]
const labels = {
  advance: 'Anticipo pagado',
  apply_advance: 'Aplicación de anticipo',
  compensate: 'Compensación de abono',
  refund: 'Devolución recibida',
  reverse: 'Reversión',
}

export function SupplierTreasury({
  tenantId,
  supplierId,
  invoiceId = '',
}: {
  tenantId: string
  supplierId: string
  invoiceId?: string
}) {
  const client = useQueryClient()
  const key = ['supplier-invoices', tenantId] as const
  const [page, setPage] = useState(0)
  const credits = useQuery({
    queryKey: [...key, 'credits', supplierId],
    queryFn: () => listSupplierCredits(tenantId, supplierId),
  })
  const history = useQuery({
    queryKey: [...key, 'balance-movements', supplierId, page],
    queryFn: () => listSupplierMovements(tenantId, supplierId, page),
  })
  const [kind, setKind] = useState('')
  const [date, setDate] = useState(todayInMadrid)
  const [amount, setAmount] = useState('')
  const [method, setMethod] = useState('transfer')
  const [reference, setReference] = useState('')
  const [sourceId, setSourceId] = useState('')
  const [dueId, setDueId] = useState('')
  const [reverseId, setReverseId] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const last = useRef({ payload: '', id: '' })
  const terms = useQuery({
    queryKey: [...key, 'payment-options', supplierId, invoiceId],
    queryFn: () =>
      supplierPaymentOptions(
        tenantId,
        supplierId,
        invoiceId || '00000000-0000-4000-8000-000000000000',
      ),
    enabled: kind === 'apply',
  })
  const source = credits.data?.find((row) => row.id === sourceId)
  const reversed = new Set(history.data?.items.map((row) => row.reversal_of))
  async function submit() {
    if (busy) return
    setBusy(true)
    setMessage('')
    try {
      const amountCents = getCents(amount)
      const reverse = kind === 'reverse'
      if (!date || (!reverse && !amountCents))
        throw new Error('Indica la fecha y un importe válido.')
      if (['apply', 'refund'].includes(kind) && !source)
        throw new Error('Selecciona el saldo de origen.')
      if (kind === 'apply' && !dueId) throw new Error('Selecciona un vencimiento.')
      if (reverse && !reference.trim()) throw new Error('Indica el motivo de la reversión.')
      const payload = {
        kind:
          kind === 'apply' ? (source?.source === 'advance' ? 'apply_advance' : 'compensate') : kind,
        date,
        amountCents: reverse ? null : amountCents,
        method: ['advance', 'refund'].includes(kind) ? method : null,
        reference,
        advanceId:
          !reverse && kind !== 'advance' && source?.source === 'advance' ? source.id : null,
        creditId: !reverse && kind !== 'advance' && source?.source === 'credit' ? source.id : null,
        dueId: kind === 'apply' ? dueId : null,
        reversalOf: reverse ? reverseId : null,
      }
      const fingerprint = JSON.stringify(payload)
      if (last.current.payload !== fingerprint)
        last.current = { payload: fingerprint, id: crypto.randomUUID() }
      await moveSupplierBalance(tenantId, supplierId, last.current.id, payload)
      invalidateSupplierInvoices(client, tenantId)
      setKind('')
      setAmount('')
      setReference('')
      setSourceId('')
      setDueId('')
      last.current = { payload: '', id: '' }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'No se pudo guardar el movimiento.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="space-y-3 border-t pt-4">
      <h3 className="font-medium">Anticipos y saldo acreedor del proveedor</h3>
      {credits.isError || history.isError ? (
        <p role="alert">No se pudo leer el saldo o el historial.</p>
      ) : null}
      <ul className="space-y-1 text-sm">
        {credits.data?.map((row) => (
          <li key={row.id}>
            {row.label || labels.advance} · {row.source_date} · {formatEuros(row.available_cents)}
          </li>
        ))}
        {credits.data?.length === 0 ? (
          <li className="text-muted-foreground">Sin saldo acreedor disponible.</li>
        ) : null}
      </ul>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" onPress={() => setKind('advance')}>
          Registrar anticipo
        </Button>
        <Button
          size="sm"
          variant="outline"
          isDisabled={!credits.data?.length}
          onPress={() => setKind('apply')}
        >
          Aplicar saldo pendiente
        </Button>
        <Button
          size="sm"
          variant="outline"
          isDisabled={!credits.data?.length}
          onPress={() => setKind('refund')}
        >
          Registrar devolución
        </Button>
      </div>
      {kind ? (
        <fieldset disabled={busy} className="grid gap-3 rounded-lg border p-3 sm:grid-cols-2">
          <legend className="px-1 text-sm">
            {kind === 'apply'
              ? 'Aplicar saldo a un vencimiento'
              : labels[kind as 'advance' | 'refund' | 'reverse']}
          </legend>
          <TextField
            label="Fecha del movimiento"
            type="date"
            value={date}
            placeholder="dd/mm/aaaa"
            onChange={setDate}
          />
          {kind !== 'reverse' ? (
            <TextField
              label="Importe (€)"
              value={amount}
              placeholder="0,00"
              inputMode="decimal"
              onChange={setAmount}
            />
          ) : null}
          {kind === 'advance' || kind === 'refund' ? (
            <SelectField
              label="Medio"
              options={methods}
              value={method}
              isDisabled={busy}
              onChange={setMethod}
            />
          ) : null}
          {kind === 'apply' || kind === 'refund' ? (
            <SelectField
              label="Saldo de origen"
              options={(credits.data ?? []).map((row) => ({
                value: row.id,
                label: (row.label || labels.advance) + ' · ' + formatEuros(row.available_cents),
              }))}
              value={sourceId}
              isDisabled={busy}
              onChange={setSourceId}
            />
          ) : null}
          {kind === 'apply' ? (
            <SelectField
              label="Vencimiento de destino"
              options={(terms.data ?? []).map((row) => ({
                value: row.id,
                label: row.number + ' · ' + row.due_date + ' · ' + formatEuros(row.pending_cents),
              }))}
              value={dueId}
              isDisabled={busy}
              onChange={setDueId}
            />
          ) : null}
          <TextField
            label={kind === 'reverse' ? 'Motivo' : 'Referencia'}
            value={reference}
            maxLength={500}
            placeholder={
              kind === 'reverse' ? 'Motivo de la reversión' : 'Referencia bancaria o nota'
            }
            onChange={setReference}
          />
          <div className="flex flex-wrap gap-2">
            <Button type="button" isDisabled={busy} onPress={() => void submit()}>
              Confirmar
            </Button>
            <Button type="button" variant="outline" isDisabled={busy} onPress={() => setKind('')}>
              Cancelar
            </Button>
          </div>
        </fieldset>
      ) : null}
      {message ? (
        <p role="alert" className="text-destructive text-sm">
          {message}
        </p>
      ) : null}
      <ul className="space-y-2 text-sm" aria-label="Movimientos del proveedor">
        {history.data?.items.map((row) => (
          <li key={row.id} className="flex flex-wrap justify-between gap-2 rounded-md border p-2">
            <span>
              {row.effective_on} · {labels[row.kind]} · {formatEuros(row.amount_cents)}
              {row.reference ? ' · ' + row.reference : ''}
            </span>
            {row.kind !== 'reverse' && !reversed.has(row.id) ? (
              <Button
                size="sm"
                variant="outline"
                isDisabled={busy}
                onPress={() => {
                  setReverseId(row.id)
                  setReference('')
                  setKind('reverse')
                }}
              >
                Revertir movimiento
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
      {page > 0 || history.data?.more ? (
        <div className="flex gap-2">
          <Button
            size="sm"
            variant="outline"
            isDisabled={page === 0}
            onPress={() => setPage(page - 1)}
          >
            Anterior
          </Button>
          <Button
            size="sm"
            variant="outline"
            isDisabled={!history.data?.more}
            onPress={() => setPage(page + 1)}
          >
            Siguiente
          </Button>
        </div>
      ) : null}
    </section>
  )
}

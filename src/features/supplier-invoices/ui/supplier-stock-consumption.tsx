import { Button } from '@doscientos/ui'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'

import { loadAllocationTargets } from '@/features/ledger/project-accounting'
import { todayInMadrid } from '@/shared/lib/date-range'
import { SelectField, TextField } from '@/shared/ui/form'

import { consumeSupplierStock } from '../application/supplier-invoice-actions'

export function SupplierStockConsumption({
  tenantId,
  invoiceId,
  lines,
}: {
  tenantId: string
  invoiceId: string
  lines: { label: string; value: string }[]
}) {
  const client = useQueryClient()
  const [open, setOpen] = useState(false)
  const [selected, setSelected] = useState('')
  const [date, setDate] = useState(todayInMadrid)
  const [targetKey, setTargetKey] = useState('')
  const [quantity, setQuantity] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const attempt = useRef({ key: '', payload: '' })
  const targets = useQuery({
    queryKey: ['allocation-targets', tenantId],
    queryFn: () => loadAllocationTargets(tenantId),
    enabled: open,
  })
  async function submit() {
    if (busy) return
    const target = targets.data?.find((row) => row.kind + ':' + row.id === targetKey)
    const amount = Number(quantity.replace(',', '.'))
    if (!selected || !target || !date || !Number.isFinite(amount) || amount <= 0) {
      setMessage('Selecciona el material, la cantidad y el destino del consumo.')
      return
    }
    const payload = JSON.stringify([selected, amount, targetKey, date])
    if (attempt.current.payload !== payload) attempt.current = { payload, key: crypto.randomUUID() }
    setBusy(true)
    setMessage('')
    try {
      await consumeSupplierStock(
        tenantId,
        invoiceId,
        Number(selected),
        amount,
        target,
        date,
        attempt.current.key,
      )
      const keys = [
        'work-profitability',
        'contract-profitability',
        'accounting-projects',
        'inventory',
      ]
      await Promise.all(keys.map((key) => client.invalidateQueries({ queryKey: [key, tenantId] })))
      attempt.current = { payload: '', key: '' }
      setQuantity('')
      setMessage('Consumo registrado como coste del destino.')
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'No se pudo registrar el consumo.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="space-y-2">
      <Button
        size="sm"
        type="button"
        variant="outline"
        isDisabled={busy}
        onPress={() => setOpen(!open)}
      >
        {open ? 'Cerrar consumo' : 'Asignar material consumido'}
      </Button>
      {open ? (
        <fieldset disabled={busy} className="grid gap-3 rounded-lg border p-3 sm:grid-cols-2">
          <legend className="px-1 text-sm">Imputar consumo a un trabajo o contrato</legend>
          <SelectField
            label="Material"
            value={selected}
            options={lines}
            isDisabled={busy}
            onChange={setSelected}
          />
          <TextField
            label="Cantidad consumida"
            inputMode="decimal"
            value={quantity}
            placeholder="Cantidad"
            onChange={setQuantity}
          />
          <SelectField
            label="Destino"
            value={targetKey}
            isDisabled={busy}
            options={(targets.data ?? []).map((target) => ({
              value: target.kind + ':' + target.id,
              label: target.title,
            }))}
            onChange={setTargetKey}
          />
          <TextField
            label="Fecha de consumo"
            type="date"
            value={date}
            placeholder="dd/mm/aaaa"
            onChange={setDate}
          />
          <Button size="sm" type="button" isDisabled={busy} onPress={() => void submit()}>
            Registrar consumo
          </Button>
        </fieldset>
      ) : null}
      {message ? (
        <output className="block text-sm" aria-live="polite">
          {message}
        </output>
      ) : null}
    </div>
  )
}

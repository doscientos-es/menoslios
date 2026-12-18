import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'

import { formatEuros } from '@/shared/domain/money'
import { SelectField } from '@/shared/ui/form'

import { listSupplierAlerts, saveSupplierAlertDays } from '../application/supplier-invoice-actions'

export function SupplierDueAlerts({
  tenantId,
  onInvoice,
}: {
  tenantId: string
  onInvoice: (id: string) => void
}) {
  const client = useQueryClient()
  const key = ['supplier-invoices', tenantId, 'alerts']
  const result = useQuery({ queryKey: key, queryFn: () => listSupplierAlerts(tenantId) })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  return (
    <details className="min-w-0 flex-1">
      <summary className="text-muted-foreground hover:text-foreground cursor-pointer py-2 text-sm font-medium">
        Avisos internos de vencimiento
        {result.data?.items.length ? ' · ' + result.data.items.length : ''}
      </summary>
      <div className="max-w-md space-y-2 py-2">
        <SelectField
          label="Mostrar avisos con antelación"
          value={String(result.data?.days ?? 0)}
          isDisabled={busy || result.isPending}
          options={[0, 7, 15, 30, 60, 90].map((days) => ({
            value: String(days),
            label: days ? days + ' días' : 'Desactivados',
          }))}
          onChange={(days) => {
            setBusy(true)
            setError('')
            void saveSupplierAlertDays(tenantId, Number(days))
              .then(() => client.invalidateQueries({ queryKey: key }))
              .catch((cause: unknown) =>
                setError(cause instanceof Error ? cause.message : 'No se pudo guardar el aviso.'),
              )
              .finally(() => setBusy(false))
          }}
        />
        {error || result.isError ? (
          <p role="alert" className="text-destructive text-sm">
            {error || 'No se pudieron cargar los avisos.'}
          </p>
        ) : null}
        <ul className="space-y-2 text-sm">
          {result.data?.items.map((item, index) => (
            <li key={item.invoice_id + index}>
              <button
                type="button"
                className="text-left underline"
                onClick={() => onInvoice(item.invoice_id)}
              >
                {item.number} · {item.supplier} · {item.due_date} ·{' '}
                {formatEuros(item.pending_cents)}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </details>
  )
}

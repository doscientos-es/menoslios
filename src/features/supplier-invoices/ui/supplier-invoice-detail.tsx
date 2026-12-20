import { Button, Card, CardContent, CardHeader, CardTitle } from '@doscientos/ui'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useRef, useState } from 'react'

import { centsToInput, formatEuros } from '@/shared/domain/money'
import { receiptUpload } from '@/shared/domain/upload-file'
import { todayInMadrid } from '@/shared/lib/date-range'
import { SelectField, TextField } from '@/shared/ui/form'
import { FormDrawer } from '@/shared/ui/form-drawer'
import { UploadFileField } from '@/shared/ui/upload-file-field'

import {
  addSupplierDocument,
  uploadSupplierOriginal,
  downloadSupplierOriginal,
  invalidateSupplierInvoices,
  recordSupplierPayment,
  reverseSupplierPayment,
  supplierDues,
  supplierPaymentHistory,
  supplierPaymentOptions,
  type SupplierInvoice,
} from '../application/supplier-invoice-actions'
import { downloadInvoiceFile } from '../application/supplier-invoice-export'
import { getCents } from '../domain/supplier-invoice'
import { SupplierInvoiceDocuments } from './supplier-invoice-documents'
import { SupplierTreasury } from './supplier-treasury'

const methods = [
  { value: 'transfer', label: 'Transferencia' },
  { value: 'cash', label: 'Efectivo' },
  { value: 'card', label: 'Tarjeta' },
  { value: 'other', label: 'Otro' },
]

export function SupplierInvoiceDetail({
  tenantId,
  invoice,
  onClose,
}: {
  tenantId: string
  invoice: SupplierInvoice
  onClose: () => void
}) {
  const client = useQueryClient()
  const key = ['supplier-invoices', tenantId] as const
  const dues = useQuery({
    queryKey: [...key, 'dues', invoice.id],
    queryFn: () => supplierDues(tenantId, invoice.id),
  })
  const [historyPage, setHistoryPage] = useState(0)
  const history = useQuery({
    queryKey: [...key, 'payments', invoice.id, historyPage],
    queryFn: () => supplierPaymentHistory(tenantId, invoice.id, historyPage),
  })
  const [proof, setProof] = useState<{ id: string; file: File | null } | null>(null)
  const [paying, setPaying] = useState(false)
  const supplierId = invoice.supplier_id ?? ''
  const paymentOptions = useQuery({
    queryKey: [...key, 'payment-options', supplierId, invoice.id],
    queryFn: () => supplierPaymentOptions(tenantId, supplierId, invoice.id),
    enabled: paying && Boolean(supplierId),
  })
  const [amounts, setAmounts] = useState<Record<string, string>>({})
  const [date, setDate] = useState(todayInMadrid)
  const [method, setMethod] = useState('transfer')
  const [reversing, setReversing] = useState<string | null>(null)
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  const busy = useRef(false)
  const lastOperation = useRef<{ key: string; fingerprint: string } | null>(null)
  const dueIds = new Set(dues.data?.map((row) => row.id))
  const pendingTotal = dues.data?.reduce((sum, row) => sum + row.pending_cents, 0)
  const total = invoice.total_cents ?? 0
  const today = todayInMadrid()
  const entered = Object.entries(amounts).filter(([, value]) => value.trim())
  const allocation: Record<string, number> = {}
  for (const [id, value] of entered) {
    const cents = getCents(value)
    const due = paymentOptions.data?.find((option) => option.id === id)
    if (cents && due && cents <= due.pending_cents) allocation[id] = cents
  }
  const invalidAmounts = !!paymentOptions.data && Object.keys(allocation).length !== entered.length
  const paymentTotal = Object.values(allocation).reduce((sum, cents) => sum + cents, 0)
  const validPayment =
    !!supplierId &&
    date.length === 10 &&
    date <= today &&
    !paymentOptions.isError &&
    !invalidAmounts &&
    paymentTotal > 0

  function operation(payload: unknown) {
    const fingerprint = JSON.stringify(payload)
    if (lastOperation.current?.fingerprint !== fingerprint)
      lastOperation.current = { fingerprint, key: crypto.randomUUID() }
    return lastOperation.current.key
  }
  async function perform(action: () => Promise<void>) {
    if (busy.current) return
    busy.current = true
    setPending(true)
    setError('')
    try {
      await action()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Inténtalo de nuevo.')
    } finally {
      busy.current = false
      setPending(false)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          {invoice.number} · {invoice.supplier_name}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" onPress={onClose}>
            Volver al listado
          </Button>
          {invoice.original_path ? (
            <Button
              type="button"
              variant="outline"
              isDisabled={pending}
              onPress={() => {
                const path = invoice.original_path
                if (path)
                  void perform(async () =>
                    downloadInvoiceFile(
                      await downloadSupplierOriginal(path),
                      invoice.original_name ?? 'factura.' + path.split('.').at(-1),
                    ),
                  )
              }}
            >
              Descargar original
            </Button>
          ) : null}
          {invoice.ledger_entry_id ? (
            <Link
              to="/contabilidad"
              search={{ tab: 'apuntes', q: invoice.number || invoice.concept || '' }}
              className="self-center text-sm underline"
            >
              Ver en apuntes
            </Link>
          ) : null}
        </div>
        <dl className="grid gap-4 border-y py-4 text-sm wrap-anywhere tabular-nums sm:grid-cols-3">
          <div>
            <dt className="text-muted-foreground mb-1 text-xs">NIF</dt>
            <dd>{invoice.tax_id}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground mb-1 text-xs">Fecha de emisión</dt>
            <dd>{invoice.issue_date}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground mb-1 text-xs">Fecha contable</dt>
            <dd>{invoice.accounting_date}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground mb-1 text-xs">Concepto</dt>
            <dd>{invoice.concept}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground mb-1 text-xs">Total</dt>
            <dd className="text-lg font-semibold">{formatEuros(total)}</dd>
          </div>
          {pendingTotal !== undefined ? (
            <div>
              <dt className="text-muted-foreground mb-1 text-xs">Pendiente</dt>
              <dd className="text-primary text-lg font-semibold">{formatEuros(pendingTotal)}</dd>
            </div>
          ) : null}
        </dl>
        <ul
          className="text-muted-foreground space-y-1 text-sm tabular-nums"
          aria-label="Desglose de IVA"
        >
          {invoice.vat_breakdown?.map((tax) => (
            <li key={tax.rate}>
              IVA {tax.rate} % · Base {formatEuros(tax.baseCents)} · Cuota{' '}
              {formatEuros(tax.vatCents)}
            </li>
          ))}
        </ul>
        <section className="space-y-3 border-t pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-medium">Vencimientos</h3>
            {pendingTotal && !paying ? (
              <Button
                size="sm"
                isDisabled={pending}
                onPress={() => {
                  setError('')
                  setDate(todayInMadrid())
                  setPaying(true)
                }}
              >
                Registrar pago
              </Button>
            ) : null}
          </div>
          {dues.isPending ? <output>Cargando vencimientos…</output> : null}
          {dues.isError ? (
            <Button variant="outline" onPress={() => void dues.refetch()}>
              Reintentar carga de vencimientos
            </Button>
          ) : null}
          <ul className="divide-border divide-y text-sm tabular-nums">
            {dues.data?.map((row) => (
              <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                <span>{row.due_date}</span>
                <span className="font-semibold">{formatEuros(row.amount_cents)}</span>
                <span>
                  {row.pending_cents
                    ? formatEuros(row.pending_cents) +
                      (row.due_date < todayInMadrid() ? ' vencidos' : ' pendientes')
                    : 'Pagado'}
                </span>
              </li>
            ))}
          </ul>
        </section>

        <FormDrawer
          open={paying}
          onOpenChange={(open) => {
            setPaying(open)
            if (!open) {
              setAmounts({})
              setDate(todayInMadrid())
              setMethod('transfer')
              setError('')
            }
          }}
          title="Registrar pago a proveedor"
          description={invoice.supplier_name ?? 'Proveedor de la factura'}
          cancelLabel="Volver a la factura"
          submitLabel="Registrar pago"
          isSubmitting={pending}
          isDirty={
            Object.values(amounts).some((value) => value.trim()) ||
            date !== today ||
            method !== 'transfer'
          }
          submitDisabled={pending || !validPayment}
          onSubmit={() => {
            if (!validPayment) return
            void perform(async () => {
              await recordSupplierPayment(
                tenantId,
                operation([date, method, allocation]),
                supplierId,
                date,
                method,
                allocation,
              )
              lastOperation.current = null
              setPaying(false)
              setAmounts({})
              setDate(todayInMadrid())
              setMethod('transfer')
              invalidateSupplierInvoices(client, tenantId)
            })
          }}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <TextField
              label="Fecha de pago"
              type="date"
              value={date}
              max={today}
              error={date > today ? 'Introduce la fecha en que se hizo el pago.' : undefined}
              placeholder="dd/mm/aaaa"
              onChange={setDate}
            />
            <SelectField
              label="Método de pago"
              options={methods}
              value={method}
              onChange={setMethod}
              placeholder="Selecciona"
            />
          </div>
          {paymentOptions.isPending ? <output>Cargando saldos…</output> : null}
          {paymentOptions.isError ? (
            <Button type="button" variant="outline" onPress={() => void paymentOptions.refetch()}>
              Reintentar carga de saldos
            </Button>
          ) : null}
          {paymentOptions.data?.length === 0 ? (
            <p className="text-sm">El proveedor no tiene vencimientos pendientes.</p>
          ) : null}
          <div className="grid gap-3 sm:grid-cols-2">
            {paymentOptions.data?.map((term) => (
              <TextField
                key={term.id}
                label={
                  term.number +
                  ' · ' +
                  term.due_date +
                  ' · pendiente ' +
                  formatEuros(term.pending_cents)
                }
                value={amounts[term.id] ?? ''}
                placeholder={centsToInput(term.pending_cents)}
                inputMode="decimal"
                onChange={(value) => setAmounts((current) => ({ ...current, [term.id]: value }))}
              />
            ))}
          </div>

          {invalidAmounts ? (
            <p role="alert" className="text-destructive text-sm">
              Revisa los importes y los saldos pendientes.
            </p>
          ) : null}
          <div className="flex justify-between gap-3 border-t pt-3 text-sm font-semibold tabular-nums">
            <span>Total del pago</span>
            <span>{formatEuros(paymentTotal)}</span>
          </div>
          {error ? (
            <p role="alert" className="text-destructive text-sm">
              {error}
            </p>
          ) : null}
        </FormDrawer>

        <section className="space-y-3 border-t pt-4">
          <h3 className="font-medium">Historial de pagos</h3>
          {history.isPending ? <output>Cargando pagos…</output> : null}
          {history.isError ? (
            <Button variant="outline" onPress={() => void history.refetch()}>
              Reintentar carga de pagos
            </Button>
          ) : null}
          {history.data?.rows.length === 0 ? (
            <p className="text-muted-foreground text-sm">Todavía no hay pagos registrados.</p>
          ) : null}
          {history.data?.rows.map((payment) => {
            const applied = Object.entries(payment.applications).reduce(
              (sum, [dueId, cents]) => (dueIds.has(dueId) ? sum + cents : sum),
              0,
            )
            return (
              <div key={payment.id} className="space-y-2 rounded-lg border p-3 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p>
                    {payment.paid_on} ·{' '}
                    {methods.find((item) => item.value === payment.method)?.label} ·{' '}
                    {formatEuros(payment.amount_cents)}
                    {applied > 0 && applied !== payment.amount_cents
                      ? ' (' + formatEuros(applied) + ' en esta factura)'
                      : ''}
                  </p>
                  {!payment.supplier_payment_reversals && payment.id !== reversing ? (
                    <Button
                      variant="outline"
                      size="sm"
                      isDisabled={pending}
                      onPress={() => {
                        setReversing(payment.id)
                        setReason('')
                      }}
                    >
                      Revertir pago
                    </Button>
                  ) : null}
                </div>
                {proof?.id !== payment.id ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    isDisabled={pending}
                    onPress={() => setProof({ id: payment.id, file: null })}
                  >
                    Añadir justificante de pago
                  </Button>
                ) : null}
                {proof?.id === payment.id ? (
                  <div className="space-y-2">
                    <UploadFileField
                      label="Justificante de pago"
                      rules={{ ...receiptUpload, maxMiB: 6 }}
                      file={proof.file}
                      disabled={pending}
                      onChange={(file) => setProof({ id: payment.id, file })}
                    />
                    <Button
                      type="button"
                      size="sm"
                      isDisabled={!proof.file || pending}
                      onPress={() =>
                        void perform(async () => {
                          if (!proof.file) return
                          const uploaded = await uploadSupplierOriginal(
                            tenantId,
                            invoice.id,
                            proof.file,
                          )
                          await addSupplierDocument(
                            tenantId,
                            invoice.id,
                            uploaded,
                            'payment',
                            payment.id,
                          )
                          setProof(null)
                          invalidateSupplierInvoices(client, tenantId)
                        })
                      }
                    >
                      Guardar justificante
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      isDisabled={pending}
                      onPress={() => setProof(null)}
                    >
                      Cancelar
                    </Button>
                  </div>
                ) : null}
                {payment.supplier_payment_reversals ? (
                  <p>Revertido · {payment.supplier_payment_reversals.reason}</p>
                ) : null}
                {payment.id === reversing ? (
                  <div className="space-y-2">
                    <TextField
                      label="Motivo de la reversión"
                      maxLength={500}
                      value={reason}
                      onChange={setReason}
                      placeholder="Motivo"
                    />
                    <p>La reversión restaura el saldo en todos los vencimientos de este pago.</p>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        variant="destructive"
                        isDisabled={pending || !reason.trim()}
                        onPress={() =>
                          void perform(async () => {
                            await reverseSupplierPayment(
                              tenantId,
                              operation([payment.id, reason]),
                              payment.id,
                              reason,
                            )
                            setReversing(null)
                            lastOperation.current = null
                            invalidateSupplierInvoices(client, tenantId)
                          })
                        }
                      >
                        Confirmar reversión
                      </Button>
                      <Button
                        variant="outline"
                        isDisabled={pending}
                        onPress={() => setReversing(null)}
                      >
                        Cancelar
                      </Button>
                    </div>
                  </div>
                ) : null}
              </div>
            )
          })}
          {historyPage > 0 || history.data?.hasMore ? (
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                isDisabled={historyPage === 0}
                onPress={() => setHistoryPage(historyPage - 1)}
              >
                Anterior
              </Button>
              <Button
                variant="outline"
                size="sm"
                isDisabled={!history.data?.hasMore}
                onPress={() => setHistoryPage(historyPage + 1)}
              >
                Siguiente
              </Button>
            </div>
          ) : null}
        </section>
        {invoice.fiscal ? (
          <section className="space-y-2 border-t pt-4">
            <h3 className="font-medium">Registro fiscal y económico</h3>
            <p className="text-sm">
              Base {formatEuros(invoice.fiscal.baseCents)} · IVA soportado{' '}
              {formatEuros(invoice.fiscal.supportedCents)}
              {' · Deducible ' + formatEuros(invoice.fiscal.deductibleCents)}
              {' · Coste económico ' + formatEuros(invoice.fiscal.economicCents)}
            </p>
            <p className="text-sm">
              Retención {formatEuros(invoice.fiscal.withholdingCents)} · Recargo{' '}
              {formatEuros(invoice.fiscal.surchargeCents)}
              {' · Cuota autorrepercutida ' + formatEuros(invoice.fiscal.selfAssessedCents)}
            </p>
            {invoice.fiscal.taxState === 'review' ? (
              <p className="text-sm">Las cuotas quedan pendientes de revisión fiscal.</p>
            ) : null}
            {invoice.document_type === 'difference' || invoice.document_type === 'replacement' ? (
              <p className="text-sm">
                Total del documento {formatEuros(invoice.fiscal.document.payableCents)} · ajuste{' '}
                {formatEuros(invoice.fiscal.payableCents)}
              </p>
            ) : null}
          </section>
        ) : null}
        <SupplierInvoiceDocuments tenantId={tenantId} invoice={invoice} />
        {supplierId ? (
          <SupplierTreasury tenantId={tenantId} supplierId={supplierId} invoiceId={invoice.id} />
        ) : null}
        {error && !paying ? (
          <p role="alert" className="text-destructive text-sm">
            {error}
          </p>
        ) : null}
        {pending ? (
          <output aria-live="polite" className="block text-sm">
            Procesando…
          </output>
        ) : null}
      </CardContent>
    </Card>
  )
}

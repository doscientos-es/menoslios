import {
  Button,
  DetailDrawer,
  DetailDrawerBody,
  DetailDrawerFooter,
  DetailDrawerHeader,
  DrawerDescription,
  DrawerTitle,
} from '@doscientos/ui'
import { CaretRight, Paperclip, PencilSimple } from '@phosphor-icons/react'
import { useQuery } from '@tanstack/react-query'

import { ledgerNetCents, ledgerVatCents } from '@/shared/domain/estimate'
import { formatEuros } from '@/shared/domain/money'
import type { LedgerEntry } from '@/shared/domain/types'
import { calendarDate } from '@/shared/lib/date-range'

import { getLedgerExpense, getRecordedExpensePaymentDate } from '../application/ledger-list-actions'
import { isManualPaymentPending, localToday } from '../domain/payment-calendar'

export type EntrySelection =
  | { entry: LedgerEntry }
  | { expenseId: string; paidOn: string; paymentRecorded: boolean }
const dateFormat = new Intl.DateTimeFormat('es-ES', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
})

export function EntryTrigger({ entry, onOpen }: { entry: LedgerEntry; onOpen: () => void }) {
  return (
    <button
      type="button"
      className="inline-flex max-w-full cursor-pointer items-center gap-1 text-left font-medium underline-offset-4 hover:underline max-md:min-h-10 max-md:after:absolute max-md:after:inset-0"
      aria-haspopup="dialog"
      aria-label={'Ver detalle de ' + entry.concept}
      onClick={onOpen}
    >
      <span className="wrap-anywhere">{entry.concept}</span>
      <CaretRight size={13} className="text-muted-foreground shrink-0" aria-hidden="true" />
    </button>
  )
}

export function EntryDetails({
  entry,
  paidOn,
  paymentRecorded = false,
  paymentDatePlaceholder = 'Sin fecha registrada',
  project,
  today = localToday(),
}: {
  entry: LedgerEntry
  paidOn?: string | null | undefined
  paymentRecorded?: boolean | undefined
  paymentDatePlaceholder?: string | undefined
  project?: string | undefined
  today?: string
}) {
  const expense = entry.kind === 'expense'
  const paymentDate = paidOn ?? entry.paidOn
  const fiscal = entry.supplierFiscal
  const supplierVat = fiscal
    ? fiscal.supportedCents - fiscal.selfAssessedCents - fiscal.customsVatCents
    : 0
  const rows = [
    [
      expense ? 'Fecha de factura' : 'Fecha del apunte',
      dateFormat.format(calendarDate(entry.date)),
    ],
    ...(expense
      ? [
          [
            paymentDate && !paymentRecorded && isManualPaymentPending(paymentDate, today)
              ? 'Pago previsto'
              : 'Fecha de pago',
            paymentDate ? dateFormat.format(calendarDate(paymentDate)) : paymentDatePlaceholder,
          ],
        ]
      : []),
    [expense ? 'Proveedor' : 'Cliente', entry.counterpartyName],
    ['NIF', entry.counterpartyTaxId],
    ['Nº de factura', entry.documentNumber],
    ['Categoría', entry.category],
    ['Proyecto', project],
  ]
  return (
    <div className="space-y-5">
      <p className="text-3xl font-semibold tracking-tight wrap-anywhere tabular-nums">
        {formatEuros(entry.amountCents)}
      </p>
      <dl className="divide-y border-y">
        {rows.map(([label, value]) =>
          value ? (
            <div
              key={label}
              className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-3 py-3 text-sm"
            >
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="text-right font-medium wrap-anywhere">{value}</dd>
            </div>
          ) : null,
        )}
      </dl>
      <section className="space-y-3 text-sm">
        <h3 className="font-semibold">Desglose del importe</h3>
        <dl className="space-y-2 tabular-nums">
          <div className="flex justify-between gap-3">
            <dt>Base imponible</dt>
            <dd>{formatEuros(ledgerNetCents(entry))}</dd>
          </div>
          {fiscal ? (
            <>
              <AmountRow label="IVA en factura" cents={supplierVat} />
              {fiscal.surchargeCents !== 0 ? (
                <AmountRow label="Recargo de equivalencia" cents={fiscal.surchargeCents} />
              ) : null}
            </>
          ) : entry.vatBreakdown?.length ? (
            entry.vatBreakdown.map((line, index) => (
              <div key={index} className="flex justify-between gap-3">
                <dt>
                  IVA {line.rate} %{' '}
                  <span className="text-muted-foreground">
                    sobre {formatEuros(Math.sign(entry.amountCents) * line.baseCents)}
                  </span>
                </dt>
                <dd>{formatEuros(Math.sign(entry.amountCents) * line.vatCents)}</dd>
              </div>
            ))
          ) : (
            <div className="flex justify-between gap-3">
              <dt>IVA {entry.vatRate} %</dt>
              <dd>{formatEuros(ledgerVatCents(entry))}</dd>
            </div>
          )}
          <div className="flex justify-between gap-3 border-t pt-3 font-semibold">
            <dt>Total</dt>
            <dd>{formatEuros(entry.amountCents)}</dd>
          </div>
          {fiscal && fiscal.withholdingCents !== 0 ? (
            <>
              <AmountRow label="Retención" cents={-fiscal.withholdingCents} />
              <AmountRow label="Neto tras retención" cents={fiscal.payableCents} />
            </>
          ) : null}
        </dl>
        {fiscal && (fiscal.selfAssessedCents !== 0 || fiscal.customsVatCents !== 0) ? (
          <div className="text-muted-foreground space-y-2 border-t pt-3">
            <h4 className="font-medium">IVA no incluido en el total</h4>
            <dl className="space-y-2 tabular-nums">
              {fiscal.selfAssessedCents !== 0 ? (
                <AmountRow label="IVA autorrepercutido" cents={fiscal.selfAssessedCents} />
              ) : null}
              {fiscal.customsVatCents !== 0 ? (
                <AmountRow label="IVA de aduanas" cents={fiscal.customsVatCents} />
              ) : null}
            </dl>
          </div>
        ) : null}
      </section>
    </div>
  )
}

function AmountRow({ label, cents }: { label: string; cents: number }) {
  return (
    <div className="flex justify-between gap-3">
      <dt>{label}</dt>
      <dd>{formatEuros(cents)}</dd>
    </div>
  )
}

export function LedgerEntryDrawer({
  selection,
  tenantId,
  canReadScheduledPayments,
  projects,
  onClose,
  onEdit,
  onAttachments,
}: {
  selection: EntrySelection
  tenantId: string
  canReadScheduledPayments: boolean
  projects: readonly { id: string; title: string }[]
  onClose: () => void
  onEdit?: ((entry: LedgerEntry) => void) | undefined
  onAttachments?: ((entry: LedgerEntry) => void) | undefined
}) {
  const id = 'expenseId' in selection ? selection.expenseId : null
  const query = useQuery({
    queryKey: ['ledger-detail', tenantId, id],
    enabled: !!id,
    queryFn: async () => (id ? getLedgerExpense(tenantId, id) : null),
    gcTime: 0,
  })
  const entry = 'entry' in selection ? selection.entry : query.data
  const paymentEntryId =
    canReadScheduledPayments && 'entry' in selection && entry?.kind === 'expense' && !entry.paidOn
      ? entry.id
      : null
  const paymentQuery = useQuery({
    queryKey: ['ledger-recorded-expense-payment', tenantId, paymentEntryId],
    enabled: !!paymentEntryId,
    queryFn: async () =>
      paymentEntryId ? getRecordedExpensePaymentDate(tenantId, paymentEntryId) : null,
    gcTime: 0,
  })
  const title =
    entry?.kind === 'income'
      ? entry.amountCents < 0
        ? 'Reembolso'
        : 'Ingreso'
      : entry && entry.amountCents < 0
        ? 'Abono de proveedor'
        : 'Gasto'
  return (
    <DetailDrawer
      className="max-sm:w-full! max-sm:max-w-full!"
      isOpen
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      <DetailDrawerHeader>
        <DrawerTitle>{title}</DrawerTitle>
        <DrawerDescription>
          <span className="wrap-anywhere">{entry?.concept ?? 'Detalle del movimiento'}</span>
        </DrawerDescription>
      </DetailDrawerHeader>
      <DetailDrawerBody>
        {entry ? (
          <>
            <EntryDetails
              entry={entry}
              paidOn={'paidOn' in selection ? selection.paidOn : paymentQuery.data}
              paymentRecorded={
                'paymentRecorded' in selection ? selection.paymentRecorded : !!paymentQuery.data
              }
              paymentDatePlaceholder={
                paymentEntryId && paymentQuery.isPending
                  ? 'Consultando fecha…'
                  : paymentEntryId && paymentQuery.isError
                    ? 'No disponible'
                    : undefined
              }
              project={projects.find((p) => p.id === entry.estimateId)?.title}
            />
            {paymentEntryId && paymentQuery.isError ? (
              <div role="alert">
                No se pudo consultar la fecha de pago.{' '}
                <Button variant="ghost" onPress={() => void paymentQuery.refetch()}>
                  Reintentar
                </Button>
              </div>
            ) : null}
          </>
        ) : query.isError ? (
          <div role="alert">
            No se pudo cargar el gasto.{' '}
            <Button variant="ghost" onPress={() => void query.refetch()}>
              Reintentar
            </Button>
          </div>
        ) : (
          <output>Cargando gasto…</output>
        )}
      </DetailDrawerBody>
      <DetailDrawerFooter>
        {entry && onAttachments ? (
          <Button
            variant="outline"
            className="max-sm:min-h-11"
            onPress={() => {
              onClose()
              onAttachments(entry)
            }}
          >
            <Paperclip size={16} aria-hidden="true" />
            Justificantes
          </Button>
        ) : null}
        {entry &&
        entry.amountCents > 0 &&
        !entry.milestoneId &&
        entry.kind === 'expense' &&
        !entry.supplierFiscal &&
        onEdit ? (
          <Button
            className="max-sm:min-h-11"
            onPress={() => {
              onClose()
              onEdit(entry)
            }}
          >
            <PencilSimple size={16} aria-hidden="true" />
            Modificar
          </Button>
        ) : (
          <Button variant="outline" onPress={onClose}>
            Cerrar
          </Button>
        )}
      </DetailDrawerFooter>
    </DetailDrawer>
  )
}

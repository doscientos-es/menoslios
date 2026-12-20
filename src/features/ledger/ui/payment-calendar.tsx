import {
  Button,
  ConfirmDialog,
  toast,
  DetailDrawer,
  DetailDrawerHeader,
  DrawerTitle,
  DrawerDescription,
  DetailDrawerBody,
  DetailDrawerFooter,
} from '@doscientos/ui'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useState } from 'react'

import { formLimits } from '@/shared/domain/form-limits'
import { centsToInput, formatEuros, parseEuros } from '@/shared/domain/money'
import { calendarDate, dateValue, moveDays } from '@/shared/lib/date-range'
import {
  atCalendarMinutes,
  calendarVisibleRange,
  type CalendarEvent,
  type EventCalendarView,
} from '@/shared/lib/event-calendar'
import { useActionLock } from '@/shared/lib/use-action-lock'
import { newId, refreshStore, useSaveStatus } from '@/shared/store/store'
import { CalendarToolbar } from '@/shared/ui/calendar-toolbar'
import { EventCalendar } from '@/shared/ui/event-calendar'
import { TextField } from '@/shared/ui/form'
import { FormDrawer } from '@/shared/ui/form-drawer'

import {
  cancelScheduledPayment,
  loadPaymentCalendar,
  saveScheduledPayment,
  settleScheduledPayment,
} from '../application/payment-calendar-actions'
import { validLedgerPaidOn } from '../domain/ledger-payment-date'
import {
  calendarItems,
  calendarSummary,
  localToday,
  type CalendarItem,
  type ScheduledPayment,
} from '../domain/payment-calendar'

import './payment-calendar.css'

const dayFormat = new Intl.DateTimeFormat('es-ES', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
})
function stateLabel(item: CalendarItem, today: string) {
  if (item.source === 'refund') return 'Devuelto'
  if (item.paid) return item.kind === 'income' ? 'Cobrado' : 'Pagado'
  if (item.date < today) return 'Vencido'
  return item.kind === 'income' ? 'Por cobrar' : 'Por pagar'
}
function signedAmount(item: CalendarItem) {
  return (
    ((item.kind === 'income' ? item.amount : -item.amount) < 0 ? '−' : '+') +
    formatEuros(Math.abs(item.amount))
  )
}

type PaymentForm = {
  id: string
  concept: string
  supplier: string
  category: string
  amount: string
  vatRate: string
  dueDate: string
}

export function PaymentCalendar({
  tenantId,
  defaultVatRate,
  onOpenExpense,
}: {
  tenantId: string
  defaultVatRate: number
  onOpenExpense?: (id: string, paidOn: string, paymentRecorded: boolean) => void
}) {
  const [date, setDate] = useState(() => calendarDate(localToday()))
  const [form, setForm] = useState<PaymentForm | null>(null)
  const [paying, setPaying] = useState<ScheduledPayment | null>(null)
  const [paidOn, setPaidOn] = useState(localToday)
  const [cancelling, setCancelling] = useState<ScheduledPayment | null>(null)
  const [busy, setBusy] = useState(false)
  const actionLock = useActionLock()
  const [view, setView] = useState<EventCalendarView>('month')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const month = dateValue(date).slice(0, 7)
  const saveStatus = useSaveStatus()
  const queryClient = useQueryClient()
  const queryKey = ['payment-calendar', tenantId]
  const query = useQuery({
    queryKey,
    queryFn: () => loadPaymentCalendar(tenantId),
    refetchOnMount: 'always',
  })
  const today = localToday()
  const items = calendarItems(
    query.data?.invoices ?? [],
    query.data?.payments ?? [],
    query.data?.movements,
    today,
  )
  const itemsByEventId = new Map(items.map((item) => [`${item.kind}:${item.id}`, item]))
  const summary = calendarSummary(items, month, today)
  const net = summary.income - summary.expense
  const range = calendarVisibleRange(date, view)
  const visible = items.filter((item) =>
    view === 'month'
      ? item.date.startsWith(month)
      : item.date >= range.from && item.date <= range.to,
  )
  const counts = new Map<string, number>()
  for (const item of items) counts.set(item.date, (counts.get(item.date) ?? 0) + 1)
  const earlierOverdue = summary.overdue.filter((item) => item.date.slice(0, 7) < month)
  const events: CalendarEvent[] = Array.from(itemsByEventId, ([id, item]) => ({
    id,
    title: `${item.concept} · ${signedAmount(item)}`,
    start: atCalendarMinutes(calendarDate(item.date), 0),
    end: atCalendarMinutes(calendarDate(moveDays(item.date, 1)), 0),
    allDay: true,
    editable: Boolean(item.payment && !item.paid && !busy),
    resizable: false,
    tone: item.paid
      ? 'muted'
      : item.date < today
        ? 'danger'
        : item.kind === 'income'
          ? 'success'
          : 'warning',
    description: [stateLabel(item, today), item.party].filter(Boolean).join(' · '),
  }))
  const selected = selectedId ? itemsByEventId.get(selectedId) : undefined
  const original = form ? itemsByEventId.get('expense:' + form.id)?.payment : undefined
  const dirtyForm =
    !!form &&
    (original
      ? form.concept !== original.concept ||
        form.supplier !== original.supplier ||
        form.category !== original.category ||
        parseEuros(form.amount) !== Number(original.amount_cents) ||
        Number(form.vatRate) !== Number(original.vat_rate) ||
        form.dueDate !== original.due_date
      : Boolean(form.concept || form.supplier || form.category || form.amount) ||
        form.vatRate !== String(defaultVatRate) ||
        form.dueDate !== (view === 'day' ? dateValue(date) : today))

  const amount = parseEuros(form?.amount ?? '')
  const vatRate = Number((form?.vatRate ?? '').replace(',', '.'))
  const valid =
    !!form &&
    !!form.concept.trim() &&
    form.concept.trim().length <= formLimits.ledgerConcept &&
    form.supplier.trim().length <= 200 &&
    form.category.trim().length <= formLimits.ledgerCategory &&
    Number.isSafeInteger(amount) &&
    amount > 0 &&
    amount <= formLimits.monetaryAmount * 100 &&
    form.vatRate.trim() !== '' &&
    Number.isFinite(vatRate) &&
    vatRate >= 0 &&
    vatRate <= 100 &&
    Boolean(form.dueDate) &&
    validLedgerPaidOn(form.dueDate)

  const validSettlement = Boolean(paidOn) && validLedgerPaidOn(paidOn) && paidOn <= today

  function edit(payment?: ScheduledPayment, dueDate?: string) {
    setForm(
      payment
        ? {
            id: payment.id,
            concept: payment.concept,
            supplier: payment.supplier,
            category: payment.category,
            amount: centsToInput(payment.amount_cents),
            vatRate: String(payment.vat_rate),
            dueDate: dueDate ?? payment.due_date,
          }
        : {
            id: newId(),
            concept: '',
            supplier: '',
            category: '',
            amount: '',
            vatRate: String(defaultVatRate),
            dueDate: view === 'day' ? dateValue(date) : today,
          },
    )
  }

  async function run(action: () => Promise<void>, success: string, close: () => void) {
    if (!actionLock.acquire()) return
    setBusy(true)
    try {
      await action()
      await Promise.allSettled([
        queryClient.invalidateQueries({ queryKey }),
        queryClient.invalidateQueries({ queryKey: ['ledger-list', tenantId] }),
        queryClient.invalidateQueries({ queryKey: ['accounting-projects', tenantId] }),
        refreshStore(),
      ])
      close()
      toast.success(success)
    } catch (error) {
      toast.error('No se pudo guardar', {
        description: error instanceof Error ? error.message : 'Inténtalo de nuevo.',
      })
    } finally {
      actionLock.release()
      setBusy(false)
    }
  }

  function save() {
    if (!form || !valid || busy) return
    void run(
      () =>
        saveScheduledPayment({
          id: form.id,
          tenant_id: tenantId,
          concept: form.concept,
          supplier: form.supplier,
          category: form.category,
          amount_cents: amount,
          vat_rate: vatRate,
          due_date: form.dueDate,
          status: 'pending',
          paid_on: null,
          ledger_entry_id: null,
        }),
      'Pago previsto guardado',
      () => setForm(null),
    )
  }

  function openItem(item: CalendarItem) {
    const entryId = item.ledgerEntryId ?? item.payment?.ledger_entry_id
    if (entryId && onOpenExpense) onOpenExpense(entryId, item.date, item.payment?.status === 'paid')
    else setSelectedId(item.kind + ':' + item.id)
  }

  function renderItem(item: CalendarItem) {
    return (
      <li key={item.kind + ':' + item.id} className="flex items-start gap-3 py-3">
        <div className="min-w-0 flex-1">
          <button
            type="button"
            className="cursor-pointer text-left text-sm font-medium underline-offset-4 hover:underline max-md:min-h-10"
            aria-haspopup="dialog"
            onClick={() => openItem(item)}
          >
            {item.concept}
          </button>
          <p className="text-muted-foreground text-xs wrap-anywhere">
            <time dateTime={item.date}>{dayFormat.format(calendarDate(item.date))}</time>
            {' · '}
            {stateLabel(item, today)}
            {item.party ? ' · ' + item.party : ''}
          </p>
        </div>
        <span className="shrink-0 text-sm font-semibold tabular-nums">{signedAmount(item)}</span>
      </li>
    )
  }

  return (
    <section className="payment-calendar space-y-4" aria-label="Calendario contable">
      <CalendarToolbar
        value={date}
        view={view}
        onDateChange={setDate}
        onViewChange={setView}
        actions={
          <Button className="max-md:min-h-11" onPress={() => edit()}>
            Prever pago
          </Button>
        }
      />
      {query.isPending ? (
        <p className="text-sm">Cargando calendario…</p>
      ) : query.isError ? (
        <div className="text-destructive text-sm">
          No se pudo cargar el calendario.{' '}
          <Button variant="ghost" size="sm" onPress={() => void query.refetch()}>
            Reintentar
          </Button>
        </div>
      ) : (
        <>
          <dl
            className="grid grid-cols-2 gap-y-3 border-y py-3 lg:grid-cols-4 lg:divide-x"
            aria-label="Resumen mensual"
          >
            {(
              [
                ['Por cobrar este mes', summary.income, 'text-success'],
                ['Por pagar este mes', summary.expense, 'text-warning'],
                ['Pagado este mes', summary.paid, ''],
                ['Saldo previsto del mes', net, net < 0 ? 'text-destructive' : 'text-success'],
              ] as const
            ).map(([label, total, tone]) => (
              <div key={label} className="min-w-0 pr-2 lg:px-4 lg:first:pl-0">
                <dt className="text-muted-foreground text-xs">{label}</dt>
                <dd
                  className={
                    'mt-1 text-lg font-semibold tracking-tight wrap-anywhere tabular-nums sm:text-xl ' +
                    tone
                  }
                >
                  {formatEuros(total)}
                </dd>
              </div>
            ))}
          </dl>
          <div className="text-muted-foreground flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
            <span>Gastos por fecha de pago</span>
            <span className="sr-only">Saldo previsto = cobros pendientes − pagos previstos</span>
            {summary.overdue.length > 0 ? (
              <span className="text-destructive font-medium">
                Vencidos en total · {summary.overdue.length}
              </span>
            ) : null}
          </div>
          <div className={'payment-grid payment-grid--' + view}>
            <EventCalendar
              allDayOnly
              renderDayLabel={
                view === 'month'
                  ? (day) => (
                      <>
                        {day.getDate()}
                        {counts.has(dateValue(day)) ? (
                          <span className="payment-day-count">{counts.get(dateValue(day))}</span>
                        ) : null}
                      </>
                    )
                  : undefined
              }
              renderItem={(event) => {
                const item = itemsByEventId.get(event.id)
                if (!item) return event.title
                return (
                  <span className="block w-full text-xs leading-snug" title={event.title}>
                    <span className="block font-semibold wrap-anywhere tabular-nums">
                      {signedAmount(item)}
                    </span>
                    <span className="block truncate">{item.concept}</span>
                    <span className="block truncate text-[0.6875rem] font-medium">
                      {stateLabel(item, today)}
                    </span>
                  </span>
                )
              }}
              key={`${view}:${dateValue(date)}`}
              value={date}
              view={view}
              items={events}
              aria-label="Calendario contable"
              onItemClick={(event) => {
                const item = itemsByEventId.get(event.id)
                if (item) openItem(item)
              }}
              onItemChange={(change) => {
                const item = itemsByEventId.get(change.item.id)
                if (item?.payment && !item.paid && !busy)
                  edit(item.payment, dateValue(change.start))
              }}
              onDayClick={(day) => {
                setDate(day)
                setView('day')
              }}
            />
          </div>
          {selected && !form && !paying && !cancelling ? (
            <DetailDrawer
              className="max-sm:w-full! max-sm:max-w-full!"
              isOpen
              onOpenChange={(open) => {
                if (!open) setSelectedId(null)
              }}
            >
              <DetailDrawerHeader>
                <DrawerTitle>
                  {selected.payment && !selected.paid
                    ? 'Pago previsto'
                    : selected.kind === 'income'
                      ? 'Cobro'
                      : 'Pago'}
                </DrawerTitle>
                <DrawerDescription>{selected.concept}</DrawerDescription>
              </DetailDrawerHeader>
              <DetailDrawerBody>
                <p className="mb-5 text-3xl font-semibold tracking-tight tabular-nums">
                  {signedAmount(selected)}
                </p>
                <dl className="divide-y border-y text-sm">
                  <div className="flex justify-between gap-3 py-3">
                    <dt>{selected.paid ? 'Fecha del movimiento' : 'Vencimiento'}</dt>
                    <dd>{dayFormat.format(calendarDate(selected.date))}</dd>
                  </div>
                  <div className="flex justify-between gap-3 py-3">
                    <dt>Estado</dt>
                    <dd>{stateLabel(selected, today)}</dd>
                  </div>
                  {selected.party ? (
                    <div className="flex justify-between gap-3 py-3">
                      <dt>{selected.kind === 'income' ? 'Cliente' : 'Proveedor'}</dt>
                      <dd className="wrap-anywhere">{selected.party}</dd>
                    </div>
                  ) : null}
                  {selected.payment?.category ? (
                    <div className="flex justify-between gap-3 py-3">
                      <dt>Categoría</dt>
                      <dd>{selected.payment.category}</dd>
                    </div>
                  ) : null}
                </dl>
              </DetailDrawerBody>
              <DetailDrawerFooter>
                {selected.payment && !selected.paid ? (
                  <>
                    <Button
                      variant="ghost"
                      className="text-destructive"
                      isDisabled={busy}
                      onPress={() => setCancelling(selected.payment ?? null)}
                    >
                      Anular previsión
                    </Button>
                    <Button
                      variant="outline"
                      isDisabled={busy}
                      onPress={() => edit(selected.payment)}
                    >
                      Modificar
                    </Button>
                    <Button
                      isDisabled={busy || saveStatus.state !== 'saved'}
                      onPress={() => {
                        setPaidOn(localToday())
                        setPaying(selected.payment ?? null)
                      }}
                    >
                      Registrar pago
                    </Button>
                  </>
                ) : selected.kind === 'income' ? (
                  <Link
                    className="font-medium underline underline-offset-4"
                    to="/facturas/$invoiceId"
                    params={{ invoiceId: selected.invoiceId ?? selected.id }}
                  >
                    Ver factura
                  </Link>
                ) : null}
              </DetailDrawerFooter>
            </DetailDrawer>
          ) : null}
          {view === 'month' && earlierOverdue.length ? (
            <details className="border-t">
              <summary className="text-destructive cursor-pointer py-3 text-sm font-medium">
                Vencidos de meses anteriores · {earlierOverdue.length}
              </summary>
              <ul className="divide-border divide-y">{earlierOverdue.map(renderItem)}</ul>
            </details>
          ) : null}
          <section className="border-t">
            <div className="flex items-center justify-between gap-3 py-3">
              <h3 className="font-semibold">
                {view === 'month'
                  ? 'Movimientos del mes'
                  : view === 'week'
                    ? 'Movimientos de la semana'
                    : 'Movimientos del día'}
              </h3>
              <span className="text-muted-foreground text-xs">
                {visible.length} {visible.length === 1 ? 'movimiento' : 'movimientos'}
              </span>
            </div>
            {visible.length ? (
              <ul className="divide-border divide-y">{visible.map(renderItem)}</ul>
            ) : (
              <p className="text-muted-foreground py-3 text-sm">
                No hay movimientos en este periodo.
              </p>
            )}
          </section>
        </>
      )}
      <FormDrawer
        cancelLabel={selected ? 'Volver al detalle' : 'Cancelar'}
        open={!!form}
        isDirty={dirtyForm}
        onOpenChange={(open) => {
          if (!open) setForm(null)
        }}
        title="Pago previsto"
        description="El gasto se registrará solo cuando confirmes el pago."
        submitLabel="Guardar previsión"
        submitDisabled={!valid}
        isSubmitting={busy}
        onSubmit={save}
      >
        {form ? (
          <>
            <TextField
              label="Concepto"
              placeholder="Materiales"
              value={form.concept}
              maxLength={formLimits.ledgerConcept}
              onChange={(concept) => setForm({ ...form, concept })}
            />
            <TextField
              label="Proveedor"
              placeholder="Nombre del proveedor"
              value={form.supplier}
              maxLength={200}
              onChange={(supplier) => setForm({ ...form, supplier })}
            />
            <TextField
              label="Vencimiento"
              type="date"
              placeholder="dd/mm/aaaa"
              value={form.dueDate}
              onChange={(dueDate) => setForm({ ...form, dueDate })}
            />
            <TextField
              label="Importe con IVA (€)"
              placeholder="0,00"
              value={form.amount}
              onChange={(value) => setForm({ ...form, amount: value })}
            />
            <TextField
              label="Categoría"
              placeholder="Materiales"
              value={form.category}
              maxLength={formLimits.ledgerCategory}
              onChange={(category) => setForm({ ...form, category })}
            />
            <TextField
              label="IVA %"
              type="number"
              placeholder="21"
              min={0}
              max={100}
              step="0.01"
              value={form.vatRate}
              onChange={(value) => setForm({ ...form, vatRate: value })}
            />
          </>
        ) : null}
      </FormDrawer>
      <FormDrawer
        cancelLabel={selected ? 'Volver al detalle' : 'Cancelar'}
        open={!!paying}
        onOpenChange={(open) => {
          if (!open) setPaying(null)
        }}
        title="Registrar pago"
        description={
          paying
            ? `Se añadirá un gasto de ${formatEuros(paying.amount_cents)} al libro. No lo registres si ya existe como apunte.`
            : ''
        }
        isDirty={paidOn !== today}
        submitLabel="Registrar pago"
        submitDisabled={!validSettlement || saveStatus.state !== 'saved'}
        isSubmitting={busy}
        onSubmit={() => {
          if (paying && validSettlement && saveStatus.state === 'saved')
            void run(
              () => settleScheduledPayment(tenantId, paying.id, paidOn),
              'Pago registrado',
              () => setPaying(null),
            )
        }}
      >
        <TextField
          label="Fecha real de pago"
          type="date"
          placeholder="dd/mm/aaaa"
          value={paidOn}
          max={today}
          error={
            paidOn > today
              ? 'Introduce la fecha en que se hizo el pago. Para una fecha futura, modifica la previsión.'
              : undefined
          }
          onChange={setPaidOn}
        />
      </FormDrawer>
      <ConfirmDialog
        open={!!cancelling}
        onOpenChange={(open) => {
          if (!open && !busy) setCancelling(null)
        }}
        title="¿Anular previsión?"
        description={
          cancelling ? `«${cancelling.concept}» dejará de aparecer en el calendario.` : null
        }
        confirmLabel="Anular previsión"
        destructive
        isPending={busy}
        onConfirm={() => {
          if (cancelling)
            void run(
              () => cancelScheduledPayment(tenantId, cancelling.id),
              'Previsión anulada',
              () => {
                setSelectedId(null)
                setCancelling(null)
              },
            )
        }}
      />
    </section>
  )
}

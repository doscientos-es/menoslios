import type { CalendarItem } from '@/features/ledger/domain/payment-calendar'
import { calendarDate, moveDays } from '@/shared/lib/date-range'
import { atCalendarMinutes, type CalendarEvent } from '@/shared/lib/event-calendar'

export function paymentStatus(item: CalendarItem, today: string) {
  return item.paid ? 'paid' : item.date < today ? 'overdue' : 'pending'
}

export function paymentLabel(item: CalendarItem, today: string) {
  const status = paymentStatus(item, today)
  return status === 'paid'
    ? 'Pago registrado'
    : status === 'overdue'
      ? 'Pago vencido'
      : 'Pago previsto'
}

export function paymentCalendarEvent(item: CalendarItem, today: string): CalendarEvent {
  const status = paymentStatus(item, today)
  return {
    id: 'payment:' + item.id,
    title: `${paymentLabel(item, today)} · ${item.concept}`,
    // This is the scheduled due date; the actual settlement date belongs in the detail.
    start: atCalendarMinutes(calendarDate(item.date), 0),
    end: atCalendarMinutes(calendarDate(moveDays(item.date, 1)), 0),
    allDay: true,
    editable: false,
    resizable: false,
    tone: status === 'paid' ? 'success' : status === 'overdue' ? 'danger' : 'warning',
  }
}

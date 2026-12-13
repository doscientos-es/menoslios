/** Date-only values represent local calendar days, not UTC timestamps. */
export function calendarDate(value: string): Date {
  const [year, month, day] = value.split('-').map(Number)
  const date = new Date(0)
  date.setFullYear(year ?? 0, (month ?? 1) - 1, day ?? 1)
  date.setHours(12, 0, 0, 0)
  return date
}

export function dateValue(date: Date): string {
  const year = String(date.getFullYear()).padStart(4, '0')
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

const madridDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Madrid' })

export function todayInMadrid(now: Date = new Date()): string {
  return madridDate.format(now)
}

export function moveDays(value: string, days: number): string {
  const date = calendarDate(value)
  date.setDate(date.getDate() + days)
  return dateValue(date)
}

export function moveMonths(value: string, months: number): string {
  const date = calendarDate(value)
  const day = date.getDate()
  date.setDate(1)
  date.setMonth(date.getMonth() + months)
  const last = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate()
  date.setDate(Math.min(day, last))
  return dateValue(date)
}

export function monthDateRange(value: string) {
  const from = `${value.slice(0, 7)}-01`
  return { from, to: moveDays(moveMonths(from, 1), -1) }
}

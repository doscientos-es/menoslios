const madridDay = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Madrid' })

/** Calendar day (YYYY-MM-DD) in Madrid: the business day used to expire estimates. */
export function todayInMadrid(now: Date = new Date()): string {
  return madridDay.format(now)
}

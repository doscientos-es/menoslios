export type ClosedVisitTiming = {
  scheduled_start_at?: string | null
  scheduled_end_at?: string | null
  actual_start_at?: string | null
  actual_end_at?: string | null
}

const iso =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,6})?(?:Z|[+-](\d{2}):(\d{2}))$/
const hour = 3_600_000

function instant(value: string | null | undefined) {
  if (typeof value !== 'string') return null
  const match = iso.exec(value)
  if (!match) return null
  const [year, month, day, hours, minutes, seconds, offsetHour, offsetMinute] = match
    .slice(1)
    .map((part) => (part === undefined ? 0 : Number(part)))
  if (
    !year ||
    !month ||
    !day ||
    month > 12 ||
    day > new Date(Date.UTC(year, month, 0)).getUTCDate() ||
    (hours ?? 0) > 23 ||
    (minutes ?? 0) > 59 ||
    (seconds ?? 0) > 59 ||
    (offsetHour ?? 0) > 14 ||
    (offsetMinute ?? 0) > 59 ||
    (offsetHour === 14 && offsetMinute !== 0)
  )
    return null
  const timestamp = Date.parse(value)
  return Number.isFinite(timestamp) ? timestamp : null
}

export function closedVisitDurations(
  visit: ClosedVisitTiming | null | undefined,
  snapshotClosedAt: string | null | undefined,
) {
  const plannedStart = instant(visit?.scheduled_start_at)
  const plannedEnd = instant(visit?.scheduled_end_at)
  const actualStart = instant(visit?.actual_start_at)
  const actualEnd = instant(visit?.actual_end_at)
  const closed = instant(snapshotClosedAt)
  if (
    plannedStart === null ||
    plannedEnd === null ||
    actualStart === null ||
    actualEnd === null ||
    closed === null ||
    actualEnd > closed
  )
    return null

  const planned = plannedEnd - plannedStart
  const actual = actualEnd - actualStart
  // The schema permits up to 12 hours per scheduled visit. A real interval
  // exceeding a full day is not a useful comparison for a single visit.
  if (planned <= 0 || planned > 12 * hour || actual <= 0 || actual > 24 * hour) return null

  return { planned, actual }
}

export function formatVisitDuration(milliseconds: number) {
  if (milliseconds < 60_000) return '< 1 min'
  const minutes = Math.round(milliseconds / 60_000)
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  return [hours ? `${hours} h` : '', rest ? `${rest} min` : ''].filter(Boolean).join(' ')
}

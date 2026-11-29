// A manual repeat is a new standalone visit, never a new occurrence in a series.
export type RepeatVisitTarget = {
  clientId: string
  locationId: string | null
}

type RepeatVisitDetails = {
  client_id?: string | null
  location_id?: string | null
  contract_id?: string | null
  contract_rule_id?: string | null
  contract_occurrence_on?: string | null
  work_order_id?: string | null
  asset_id?: string | null
}

export function repeatVisitTarget(details?: RepeatVisitDetails | null): RepeatVisitTarget | null {
  // Require explicit nulls: an unavailable projection must not be treated as a standalone visit.
  if (
    !details?.client_id ||
    details.location_id === undefined ||
    details.contract_id !== null ||
    details.contract_rule_id !== null ||
    details.contract_occurrence_on !== null ||
    details.work_order_id !== null ||
    details.asset_id !== null
  )
    return null
  return { clientId: details.client_id, locationId: details.location_id }
}

export type RepeatVisitDraft = RepeatVisitTarget & { title: string; durationMinutes: number }

export function repeatVisitDraft(
  visit: {
    title: string
    status: string
    scheduled_start_at: string
    scheduled_end_at: string
    timezone: string
    repeatTarget?: RepeatVisitTarget
  },
  now = new Date(),
): RepeatVisitDraft | null {
  if (
    !visit.repeatTarget ||
    (visit.status !== 'completed' && visit.status !== 'in_progress' && visit.status !== 'scheduled')
  )
    return null
  const title = visit.title.trim()
  const from = Date.parse(visit.scheduled_start_at)
  const until = Date.parse(visit.scheduled_end_at)
  const durationMinutes = (until - from) / 60_000
  if (
    !title ||
    Array.from(title).length > 200 ||
    !Number.isInteger(durationMinutes) ||
    durationMinutes < 15 ||
    durationMinutes > 720
  )
    return null
  try {
    const date = new Intl.DateTimeFormat('sv-SE', { timeZone: visit.timezone })
    if (date.format(from) > date.format(now)) return null
  } catch {
    return null
  }
  return { ...visit.repeatTarget, title, durationMinutes }
}

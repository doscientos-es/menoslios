type PlanningVisit = {
  id: string
  status: string
  scheduled_start_at: string
  scheduled_end_at: string
  assigned_user_id?: string | null | undefined
  assigned_user_name?: string | null | undefined
  work_team_id?: string | null | undefined
  work_team_name?: string | null | undefined
}

export function activeInPlanning(visit: PlanningVisit) {
  return visit.status === 'scheduled' || visit.status === 'in_progress'
}

export function confirmedUnassigned(visit: PlanningVisit) {
  return visit.assigned_user_id === null && visit.work_team_id === null
}

export function planningAssignment(visit: PlanningVisit) {
  return (
    visit.work_team_name ||
    visit.assigned_user_name ||
    (visit.work_team_id || visit.assigned_user_id
      ? 'Asignación registrada'
      : confirmedUnassigned(visit)
        ? 'Sin asignar'
        : 'Asignación sin verificar')
  )
}

/** A pair is verified only when the same identified person has two active, intersecting slots. */
export function verifiedVisitOverlaps<T extends PlanningVisit>(visits: readonly T[]) {
  const byPerson = new Map<string, { visit: T; start: number; end: number }[]>()
  const seen = new Set<string>()
  for (const visit of visits) {
    const person = visit.assigned_user_id
    if (!person || !activeInPlanning(visit) || seen.has(visit.id)) continue
    const start = Date.parse(visit.scheduled_start_at)
    const end = Date.parse(visit.scheduled_end_at)
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) continue
    seen.add(visit.id)
    const slot = { visit, start, end }
    const slots = byPerson.get(person)
    if (slots) slots.push(slot)
    else byPerson.set(person, [slot])
  }
  const result = new Map<string, T>()
  for (const list of byPerson.values()) {
    list.sort((a, b) => a.start - b.start || b.end - a.end || a.visit.id.localeCompare(b.visit.id))
    let longest: (typeof list)[number] | undefined
    for (const slot of list) {
      if (longest && slot.start < longest.end) {
        result.set(slot.visit.id, longest.visit)
        if (!result.has(longest.visit.id)) result.set(longest.visit.id, slot.visit)
      }
      if (!longest || slot.end > longest.end) longest = slot
    }
  }
  return result
}

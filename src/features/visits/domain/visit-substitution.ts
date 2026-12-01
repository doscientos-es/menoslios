import { scheduleError, type StaffSchedule } from '@/features/staff-schedules/domain/staff-schedule'
import {
  visitOverlapsVacation,
  type VacationDateRange,
} from '@/features/vacations/domain/vacation-conflict'
import type { WorkTeam } from '@/features/work-teams/domain/work-team'
import { moveDays } from '@/shared/lib/date-range'

import type { TechnicianOption, VisitSummary } from '../application/visit-actions'

const scheduleTimezone = 'Europe/Madrid'
const dayFormat = new Intl.DateTimeFormat('sv-SE', {
  timeZone: scheduleTimezone,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})
const minuteFormat = new Intl.DateTimeFormat('en-GB', {
  timeZone: scheduleTimezone,
  hourCycle: 'h23',
  hour: '2-digit',
  minute: '2-digit',
})

export type SubstitutionSlot = {
  id: string
  title?: string
  status?: string
  scheduled_start_at?: string
  scheduled_end_at?: string
  assigned_user_id: string | null
  work_team_id: string | null
  updated_at: string
  work_order_id: string | null
  work_orders: { work_team_id: string | null } | null
  service_locations?:
    | { name?: string | null; address?: string | null }
    | { name?: string | null; address?: string | null }[]
    | null
}

export type AssignmentAssessment = {
  technician: TechnicianOption
  issues: (
    | 'conflict'
    | 'absence'
    | 'outside-hours'
    | 'team-mismatch'
    | 'function-mismatch'
    | 'unknown'
  )[]
  nearbyVisit?: { title: string; startsAt: string; location: string }
}

type ShiftSegment = { weekday: number; start: number; end: number }

function wallMinute(stamp: number) {
  const [hour, minute] = minuteFormat.format(stamp).split(':').map(Number)
  return (hour ?? 0) * 60 + (minute ?? 0)
}

export function substitutionPeriod(visit: VisitSummary) {
  const start = Date.parse(visit.scheduled_start_at)
  const end = Date.parse(visit.scheduled_end_at)
  const duration = (end - start) / 60_000
  // The existing replan form round-trips whole minutes in the visit's wall time.
  if (
    visit.timezone !== scheduleTimezone ||
    !Number.isInteger(duration) ||
    duration < 15 ||
    duration > 720 ||
    start % 60_000 !== 0
  )
    return null
  const from = dayFormat.format(start)
  const to = dayFormat.format(end - 1)
  const segments: ShiftSegment[] = []
  for (let day = from; day <= to; day = moveDays(day, 1)) {
    const noonUtc = Date.parse(`${day}T12:00:00Z`)
    // Recurring staff shifts are wall-time values with no offset. Avoid transition Sundays.
    if (wallMinute(noonUtc) !== wallMinute(noonUtc - 86_400_000)) return null
    segments.push({
      weekday: new Date(noonUtc).getUTCDay() || 7,
      start: day === from ? wallMinute(start) : 0,
      end: day === to ? wallMinute(end - 1) + 1 : 1440,
    })
  }
  return { from, to, segments }
}

/** Converts a local wall time without using the browser's timezone or guessing at DST folds. */
export function localDateTimeToInstant(value: string, timezone: string): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value)
  if (!match) return null
  const [year, month, day, hour, minute] = match.slice(1).map(Number)
  if ([year, month, day, hour, minute].some((part) => part === undefined)) return null

  const target = new Date(0)
  target.setUTCFullYear(year ?? 0, (month ?? 1) - 1, day ?? 1)
  target.setUTCHours(hour ?? 0, minute ?? 0, 0, 0)
  if (
    target.getUTCFullYear() !== year ||
    target.getUTCMonth() !== (month ?? 1) - 1 ||
    target.getUTCDate() !== day ||
    target.getUTCHours() !== hour ||
    target.getUTCMinutes() !== minute
  )
    return null

  try {
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
    const offsets = new Set<number>()
    for (let hours = -36; hours <= 36; hours += 3) {
      const instant = target.getTime() + hours * 60 * 60_000
      const parts = Object.fromEntries(
        formatter.formatToParts(new Date(instant)).map(({ type, value }) => [type, Number(value)]),
      )
      const observed = new Date(0)
      observed.setUTCFullYear(parts.year ?? 0, (parts.month ?? 1) - 1, parts.day ?? 1)
      observed.setUTCHours(parts.hour ?? 0, parts.minute ?? 0, 0, 0)
      offsets.add(observed.getTime() - instant)
    }
    const matches = [...offsets]
      .map((offset) => target.getTime() - offset)
      .filter((instant) => {
        const parts = Object.fromEntries(
          formatter
            .formatToParts(new Date(instant))
            .map(({ type, value }) => [type, Number(value)]),
        )
        return (
          parts.year === year &&
          parts.month === month &&
          parts.day === day &&
          parts.hour === hour &&
          parts.minute === minute
        )
      })
    const [match] = matches
    return matches.length === 1 && match !== undefined ? new Date(match).toISOString() : null
  } catch {
    return null
  }
}

function coversShift(schedule: StaffSchedule, segments: ShiftSegment[]) {
  return segments.every((segment) => {
    const slots = schedule.slots
      .filter((slot) => slot.weekday === segment.weekday)
      .sort((a, b) => a.start - b.start)
    let coveredUntil = segment.start
    for (const slot of slots) {
      if (slot.start > coveredUntil) break
      coveredUntil = Math.max(slot.end, coveredUntil)
      if (coveredUntil >= segment.end) return true
    }
    return false
  })
}

export function visitSubstitutions({
  visit,
  proposedVisit = visit,
  isNewVisit = false,
  functionId,
  technicians,
  schedules,
  absences,
  teams,
  slots,
}: {
  visit: VisitSummary
  proposedVisit?: VisitSummary
  isNewVisit?: boolean
  functionId: string
  technicians: TechnicianOption[]
  schedules: StaffSchedule[]
  absences: VacationDateRange[]
  teams: WorkTeam[]
  slots: SubstitutionSlot[]
}) {
  const period = substitutionPeriod(proposedVisit)
  const target = slots.find(({ id }) => id === visit.id)
  const teamsById = new Map(teams.map((team) => [team.id, team]))
  const overlapsAbsence = (id: string) =>
    absences.some((absence) =>
      visitOverlapsVacation(
        {
          assignedUserId: id,
          startAt: proposedVisit.scheduled_start_at,
          endAt: proposedVisit.scheduled_end_at,
          timezone: proposedVisit.timezone,
        },
        absence,
      ),
    )

  if (
    !functionId ||
    visit.status !== 'scheduled' ||
    !period ||
    (!isNewVisit &&
      (!target ||
        target.updated_at !== visit.updated_at ||
        (target.status !== undefined && target.status !== 'scheduled') ||
        target.assigned_user_id !== (visit.assigned_user_id ?? null) ||
        target.work_team_id !== (visit.work_team_id ?? null) ||
        (target.work_order_id !== null && !target.work_orders)))
  )
    return { verified: false as const }

  const requiredTeamId = isNewVisit ? null : target?.work_orders?.work_team_id
  const requiredTeam = requiredTeamId ? teamsById.get(requiredTeamId) : undefined
  if (requiredTeamId && (!requiredTeam || requiredTeam.archived))
    return { verified: false as const }

  const start = Date.parse(proposedVisit.scheduled_start_at)
  const end = Date.parse(proposedVisit.scheduled_end_at)
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start)
    return { verified: false as const }

  const busy = new Set<string>()
  const nearbyByUser = new Map<string, { slot: SubstitutionSlot; distance: number }>()
  for (const slot of slots) {
    if (slot.id === visit.id) continue
    if (slot.status && slot.status !== 'scheduled' && slot.status !== 'in_progress') continue
    const slotStart = Date.parse(slot.scheduled_start_at ?? '')
    const slotEnd = Date.parse(slot.scheduled_end_at ?? '')
    if (!Number.isFinite(slotStart) || !Number.isFinite(slotEnd) || slotEnd <= slotStart) continue
    const conflict = slotStart < end && slotEnd > start
    const distance = conflict ? 0 : slotStart >= end ? slotStart - end : start - slotEnd
    if (!conflict && distance > 4 * 60 * 60_000) continue
    const occupants = new Set<string>()
    if (slot.assigned_user_id) occupants.add(slot.assigned_user_id)
    if (slot.work_team_id) {
      const team = teamsById.get(slot.work_team_id)
      if (!team) return { verified: false as const }
      for (const id of team.memberIds) occupants.add(id)
    }
    for (const id of occupants) {
      const previous = nearbyByUser.get(id)
      if (!previous || distance < previous.distance) nearbyByUser.set(id, { slot, distance })
      if (conflict) busy.add(id)
    }
  }

  const byUser = new Map(schedules.map((schedule) => [schedule.userId, schedule]))
  const teamMembers = requiredTeam ? new Set(requiredTeam.memberIds) : null
  const assessments: AssignmentAssessment[] = []
  let unknown = 0
  for (const technician of technicians) {
    const id = technician.id
    const schedule = byUser.get(id)
    const issues: AssignmentAssessment['issues'] = []
    if (teamMembers && !teamMembers.has(id)) issues.push('team-mismatch')
    if (overlapsAbsence(id)) issues.push('absence')
    if (busy.has(id)) issues.push('conflict')
    if (!schedule?.slots.length || scheduleError(schedule.slots)) {
      issues.push('unknown')
      unknown += 1
    } else {
      if (!schedule.functionIds.includes(functionId)) issues.push('function-mismatch')
      if (!coversShift(schedule, period.segments)) issues.push('outside-hours')
    }
    const nearby = nearbyByUser.get(id)
    assessments.push({
      technician,
      issues,
      ...(nearby ? { nearbyVisit: nearbyDescription(nearby.slot) } : {}),
    })
  }
  assessments.sort(
    (a, b) =>
      Number(a.issues.length > 0) - Number(b.issues.length > 0) ||
      a.technician.label.localeCompare(b.technician.label, 'es') ||
      a.technician.id.localeCompare(b.technician.id),
  )
  return {
    verified: true as const,
    assessments,
    candidates: assessments
      .filter(({ issues }) => issues.length === 0)
      .map(({ technician }) => technician),
    unknown,
  }
}

function nearbyDescription(slot: SubstitutionSlot) {
  const location = Array.isArray(slot.service_locations)
    ? slot.service_locations[0]
    : slot.service_locations
  return {
    title: slot.title?.trim() || 'Otra visita',
    startsAt: slot.scheduled_start_at ?? '',
    location: location?.name?.trim() || location?.address?.trim() || '',
  }
}

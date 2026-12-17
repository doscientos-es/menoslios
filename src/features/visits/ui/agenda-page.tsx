import { Button, toast } from '@doscientos/ui'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useSearch } from '@tanstack/react-router'
import { useMemo, useRef, useState } from 'react'

import { can, useSession } from '@/features/auth'
import {
  RelatedCreateButton,
  useRelatedRecordCreation,
} from '@/features/clients/ui/related-record-creation'
import { loadScheduledPaymentsForPeriod } from '@/features/ledger/application/payment-calendar-actions'
import { calendarItems as scheduledPaymentItems } from '@/features/ledger/domain/payment-calendar'
import { staffAbsencesQuery } from '@/features/staff-schedules/application/staff-schedule-actions'
import { visitOverlapsVacation } from '@/features/vacations/application/vacation-actions'
import {
  listAllDayWorkPlans,
  listTimedWorkPlans,
  loadWorkTargetOptions,
} from '@/features/work-orders/application/work-order-actions'
import { plannedWorkCalendarEvent } from '@/features/work-orders/domain/work-plan-dates'
import { workTeamsQuery } from '@/features/work-teams/application/work-team-actions'
import { formatEuros } from '@/shared/domain/money'
import type { WorkPlanningSearch } from '@/shared/domain/work-planning-search'
import {
  calendarDate,
  dateValue,
  monthDateRange,
  moveDays,
  todayInMadrid,
} from '@/shared/lib/date-range'
import {
  calendarLocalInput,
  calendarTime,
  calendarVisibleRange,
  wallTimeNumber,
  type CalendarEvent,
  type CalendarEventChange,
} from '@/shared/lib/event-calendar'
import { useTenantData } from '@/shared/store/store'
import { CalendarDetailsDialog } from '@/shared/ui/calendar-details-dialog'
import { VisitMapsAction } from '@/shared/ui/contact-actions'
import { EventCalendar } from '@/shared/ui/event-calendar'
import { SelectField, TextField } from '@/shared/ui/form'
import { FormDrawer } from '@/shared/ui/form-drawer'

import {
  createServiceVisit,
  listPlanningVisits,
  listTechnicians,
  replanServiceVisit,
  replanContractDay,
  type VisitPriority,
  type VisitSummary,
  type VisitStatus,
} from '../application/visit-actions'
import { dailyTravelRoutes } from '../domain/agenda-travel-review'
import {
  activeInPlanning,
  confirmedUnassigned,
  planningAssignment,
  verifiedVisitOverlaps,
} from '../domain/planning-warnings'
import { repeatVisitDraft, type RepeatVisitDraft } from '../domain/repeat-visit'
import { toCalendarWallTime } from './agenda-calendar'
import { AgendaResolutionPanel } from './agenda-resolution-panel'
import type { AgendaPeriod, AgendaView } from './agenda-search'
import { AgendaTravelReview } from './agenda-travel-review'
import { useWidePlanningViewport } from './agenda-viewport'
import { AppointmentChangeInbox } from './appointment-change-inbox'
import { AppointmentLinkManager } from './appointment-link-manager'
import { BatchVisitReplan } from './batch-visit-replan'
import { BatchWorkSheets } from './batch-work-sheets'
import { paymentCalendarEvent, paymentLabel } from './global-calendar-payment'
import { plansWithoutVisit, timedPlanEvent } from './global-calendar-work'
import { PaperVisitPanel } from './paper-visit-panel'
import { PlanningToolbar } from './planning-toolbar'
import { groupVisitsByContractDay, visibleGroupMembers } from './visit-calendar-groups'
import { VisitOccurrenceReference } from './visit-occurrence-scope'
import { VisitOccurrenceSkipForm } from './visit-occurrence-skip-form'
import { VisitReplanForm } from './visit-replan-form'
import { VisitReportEditor } from './visit-report-editor'
import { VisitSubstitutionPanel } from './visit-substitution-panel'
import { VisitSwapsPanel } from './visit-swaps-panel'

import './planning-calendar.css'

const statusLabels = {
  scheduled: 'Planificada',
  in_progress: 'En curso',
  completed: 'Completada',
  skipped: 'Omitida',
  canceled: 'Cancelada',
}

const statusTones: Record<VisitStatus, NonNullable<CalendarEvent['tone']>> = {
  scheduled: 'primary',
  in_progress: 'warning',
  completed: 'success',
  skipped: 'muted',
  canceled: 'muted',
}

const planningDayLabel = new Intl.DateTimeFormat('es-ES', { weekday: 'short', day: 'numeric' })
const replannedStartLabel = new Intl.DateTimeFormat('es-ES', {
  dateStyle: 'medium',
  timeStyle: 'short',
})

export function AgendaPage({ global = false }: { global?: boolean } = {}) {
  const { tenant, clients } = useTenantData()
  const session = useSession()
  const queryClient = useQueryClient()
  const navigate = useNavigate({ from: '/trabajos' })
  const search = useSearch({ from: global ? '/calendario' : '/trabajos' })
  const today = todayInMadrid()
  const date = search.date ?? today
  const wide = useWidePlanningViewport()
  const view: AgendaView = search.view ?? (global || wide ? 'calendar' : 'list')
  const period: AgendaPeriod =
    search.period ?? (wide || (!global && view === 'calendar') ? 'month' : 'day')
  const showWork = !global || search.kind !== 'payments'
  const showTimedPlans =
    global && showWork && can(session?.role, 'calendar:global') && session?.tenantId === tenant.id
  const showPayments =
    global &&
    search.kind !== 'work' &&
    can(session?.role, 'calendar:global') &&
    session?.tenantId === tenant.id
  const dailyList = showWork && view === 'list' && period === 'day'
  const filterTechnicianId = search.technician ?? ''
  const teamFilter = search.team ?? ''
  const statusFilter = search.status ?? ''
  const textFilter = search.q ?? ''
  const [selectedCalendarVisitId, setSelectedCalendarVisitId] = useState<string | null>(null)
  const [createOpen, setCreateOpen] = useState(false)
  const [initialLocalStart, setInitialLocalStart] = useState(() => `${todayInMadrid()}T09:00`)
  const [clientId, setClientId] = useState('')
  const [locationId, setLocationId] = useState('')
  const [title, setTitle] = useState('')
  const [assignedUserId, setAssignedUserId] = useState('')
  const [localStart, setLocalStart] = useState(initialLocalStart)
  const [duration, setDuration] = useState('60')
  const [priority, setPriority] = useState<VisitPriority>('normal')
  const [notes, setNotes] = useState('')
  const [busy, setBusy] = useState(false)
  const [replanning, setReplanning] = useState<VisitSummary | null>(null)
  const replanTrigger = useRef<HTMLElement | null>(null)
  const [openReportId, setOpenReportId] = useState<string | null>(null)
  const operations = useRef(new Map<string, string>())
  const [pendingChanges, setPendingChanges] = useState<Record<string, CalendarEventChange>>({})
  const [skipVisitId, setSkipVisitId] = useState<string | null>(null)
  const [savingOccurrence, setSavingOccurrence] = useState(false)
  const skipTrigger = useRef<HTMLElement | null>(null)
  const moving = useRef(new Set<string>())
  const [appointmentVisitId, setAppointmentVisitId] = useState<string | null>(null)
  const [repeating, setRepeating] = useState<{
    tenantId: string
    userId: string
    draft: RepeatVisitDraft
  } | null>(null)
  const related = useRelatedRecordCreation({
    tenantId: tenant.id,
    clientId,
    onClientCreated: (id) => {
      setClientId(id)
      setLocationId('')
    },
    onLocationCreated: setLocationId,
  })
  const [reviewingVisit, setReviewingVisit] = useState<string | null>(null)
  const [selectedPaymentId, setSelectedPaymentId] = useState<string | null>(null)
  const calendarAnchor = calendarDate(date)
  const { from, to } =
    view === 'list' && period === 'month'
      ? monthDateRange(date)
      : calendarVisibleRange(calendarAnchor, period)
  const queryPage = 'all'
  const queryKey = ['office-visits', tenant.id, from, to, filterTechnicianId, queryPage]
  const visits = useQuery({
    queryKey,
    enabled: showWork,
    // Include boundary days for overnight conflicts; visible rows still respect the selected period.
    queryFn: () => listPlanningVisits(tenant.id, moveDays(from, -1), moveDays(to, 1), null),
  })
  const allDayPlans = useQuery({
    queryKey: ['work-plans-all-day', tenant.id, from, to],
    queryFn: () => listAllDayWorkPlans(tenant.id, from, to),
    enabled: showWork && can(session?.role, 'work:read'),
  })
  const timedPlans = useQuery({
    queryKey: ['work-plans-timed', tenant.id, session?.userId, from, to],
    enabled: showTimedPlans,
    queryFn: () => (showTimedPlans ? listTimedWorkPlans(tenant.id, from, to) : Promise.resolve([])),
  })
  const payments = useQuery({
    queryKey: ['payment-calendar', tenant.id, session?.userId, from, to],
    enabled: showPayments,
    queryFn: () =>
      showPayments ? loadScheduledPaymentsForPeriod(tenant.id, from, to) : Promise.resolve([]),
  })
  const paymentItems = showPayments
    ? scheduledPaymentItems([], payments.data ?? []).filter((item) =>
        `${item.concept} ${item.party}`
          .toLocaleLowerCase('es')
          .includes(textFilter.trim().toLocaleLowerCase('es')),
      )
    : []
  const paymentEntries = new Map(paymentItems.map((item) => ['payment:' + item.id, item]))
  const selectedPayment = selectedPaymentId ? paymentEntries.get(selectedPaymentId) : undefined
  const paymentEvents = paymentItems.map((item) => paymentCalendarEvent(item, today))
  const plans = (
    showWork
      ? [...(allDayPlans.data ?? []), ...(showTimedPlans ? (timedPlans.data ?? []) : [])]
      : []
  ).filter(
    (plan) =>
      (!statusFilter || statusFilter === 'scheduled') &&
      (!filterTechnicianId || plan.responsible_user_id === filterTechnicianId) &&
      (!teamFilter ||
        (teamFilter === 'unassigned' ? !plan.work_team_id : plan.work_team_id === teamFilter)) &&
      plan.title.toLocaleLowerCase('es').includes(textFilter.trim().toLocaleLowerCase('es')),
  )
  const teams = useQuery({ ...workTeamsQuery(tenant.id), enabled: showWork })
  const visibleVisits = (showWork ? (visits.data ?? []) : [])
    .filter(
      (visit) =>
        dateValue(toCalendarWallTime(visit.scheduled_start_at, visit.timezone)) <= to &&
        dateValue(
          toCalendarWallTime(
            new Date(Date.parse(visit.scheduled_end_at) - 1).toISOString(),
            visit.timezone,
          ),
        ) >= from &&
        (!teamFilter ||
          (teamFilter === 'unassigned'
            ? !visit.work_team_id
            : visit.work_team_id === teamFilter)) &&
        (!statusFilter || visit.status === statusFilter) &&
        (!filterTechnicianId ||
          (filterTechnicianId === 'unassigned'
            ? confirmedUnassigned(visit)
            : visit.assigned_user_id === filterTechnicianId)) &&
        `${visit.client_name} ${visit.location_name} ${visit.address} ${visit.title} ${visit.contract_title ?? ''}`
          .toLocaleLowerCase('es')
          .includes(textFilter.trim().toLocaleLowerCase('es')),
    )
    .sort((a, b) =>
      dailyList
        ? Date.parse(a.scheduled_start_at) - Date.parse(b.scheduled_start_at) ||
          a.id.localeCompare(b.id)
        : a.scheduled_start_at.slice(0, 10).localeCompare(b.scheduled_start_at.slice(0, 10)) ||
          planningAssignment(a).localeCompare(planningAssignment(b)) ||
          (a.route_order ?? 0) - (b.route_order ?? 0) ||
          a.scheduled_start_at.localeCompare(b.scheduled_start_at) ||
          a.id.localeCompare(b.id),
    )
  const plansToDisplay = global ? plansWithoutVisit(plans, visibleVisits) : plans
  const plannedItems = plansToDisplay.flatMap((plan) => {
    const item = plan.planned_all_day
      ? plannedWorkCalendarEvent(plan)
      : timedPlanEvent(plan, from, to)
    return item ? [item] : []
  })
  const plansByEventId = new Map(plansToDisplay.map((plan) => ['work-plan:' + plan.id, plan.id]))
  const approvedVacations = useQuery({
    ...staffAbsencesQuery(tenant.id, from, moveDays(to, 1)),
    enabled: showWork && session?.role === 'admin',
  })
  const technicians = useQuery({
    queryKey: ['technicians', tenant.id],
    enabled: showWork,
    queryFn: () => listTechnicians(tenant.id),
  })
  const targets = useQuery({
    queryKey: ['work-target-options', tenant.id, clientId, 'existing-only'],
    enabled: Boolean(clientId) && !related.pending,
    queryFn: () => loadWorkTargetOptions(tenant.id, clientId, { createPrimaryLocation: false }),
  })
  const selectedLocation = targets.data?.locations.find((location) => location.id === locationId)
  const selectedClient = clients.find((client) => client.id === clientId)
  const clientAddress = selectedClient?.address.trim() ?? ''
  const noLocationLabel = clientAddress ? 'Dirección principal' : 'Sin ubicación'
  const plannedAddress = locationId ? (selectedLocation?.address ?? '') : clientAddress
  const visibleIds = new Set(visibleVisits.map((visit) => visit.id))
  const calendarGroups = groupVisitsByContractDay(visits.data ?? []).filter((group) =>
    group.visits.some((visit) => visibleIds.has(visit.id)),
  )
  const calendarGroupById = new Map(calendarGroups.map((group) => [group.id, group]))
  const canReplan = session?.role === 'admin'
  const canReviewTravel = canReplan && session?.tenantId === tenant.id
  const canRepeat = canReviewTravel && Boolean(session?.userId)
  const validRepeatSession =
    !repeating ||
    (canRepeat && repeating.tenantId === tenant.id && repeating.userId === session?.userId)
  const travelRoutes = useMemo(
    () => (canReviewTravel && visits.isSuccess ? dailyTravelRoutes(visits.data, date) : []),
    [canReviewTravel, date, visits.data, visits.isSuccess],
  )
  const overlaps = useMemo(
    () => (visits.isSuccess ? verifiedVisitOverlaps(visits.data) : new Map<string, VisitSummary>()),
    [visits.isSuccess, visits.data],
  )
  const calendarItems: CalendarEvent[] = calendarGroups.map((group) => {
    const visit = group.visits[0]
    const pending = pendingChanges[group.id]
    const multiple = group.visits.length > 1
    const warning = calendarWarning(group.visits)
    const members = visibleGroupMembers(group, visibleIds)
    return {
      id: group.id,
      revision: multiple
        ? group.visits.map((item) => `${item.id}:${item.updated_at}`).join('|')
        : visit.updated_at,
      title: group.title,
      start: pending?.start ?? group.start,
      end: pending?.end ?? group.end,
      editable:
        canReplan &&
        !members.partial &&
        group.visits.every((item) => item.status === 'scheduled') &&
        !pending,
      resizable: !multiple && period !== 'month',
      tone:
        visit.priority === 'urgent' && visit.status === 'scheduled'
          ? 'danger'
          : warning
            ? 'warning'
            : statusTones[visit.status],
      description: `${visit.client_name} · ${multiple ? (members.partial ? `${members.visible} de ${members.total} trabajos · filtro activo, quita el filtro para moverlos` : `${group.visits.length} trabajos`) : statusLabels[visit.status]}${pending ? ' · Guardando' : warning ? ` · ${warning}` : ''}`,
    }
  })
  const selectedCalendarGroup = selectedCalendarVisitId
    ? calendarGroupById.get(selectedCalendarVisitId)
    : undefined
  const reviewedVisit = reviewingVisit
    ? visits.data?.find((visit) => visit.id === reviewingVisit)
    : undefined
  const detailsVisits = reviewedVisit ? [reviewedVisit] : (selectedCalendarGroup?.visits ?? [])
  const timezone = selectedLocation?.timezone ?? 'Europe/Madrid'
  const durationMinutes = Number(duration)
  const repeatLocationUnavailable = Boolean(repeating && locationId && !selectedLocation)
  const repeatMinimumStart = repeating
    ? calendarLocalInput(toCalendarWallTime(new Date().toISOString(), timezone))
    : undefined
  const repeatStartPassed = Boolean(
    localStart && repeatMinimumStart && localStart <= repeatMinimumStart,
  )
  const validForm =
    validRepeatSession &&
    !repeatLocationUnavailable &&
    !repeatStartPassed &&
    Boolean(clientId) &&
    title.trim().length > 0 &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(localStart) &&
    Number.isInteger(durationMinutes) &&
    durationMinutes >= 15 &&
    durationMinutes <= 720
  const availabilityDraft: VisitSummary = {
    id: `new-visit:${tenant.id}`,
    title: title.trim() || 'Nueva visita',
    client_name: selectedClient?.name ?? '',
    location_name: selectedLocation?.name ?? '',
    address: plannedAddress,
    timezone,
    assigned_user_id: assignedUserId || null,
    scheduled_start_at: '2000-01-01T00:00:00Z',
    scheduled_end_at: '2000-01-01T01:00:00Z',
    status: 'scheduled',
    priority,
    notes,
    updated_at: 'new-visit-draft',
  }
  const isDirty = Boolean(
    clientId !== (repeating?.draft.clientId ?? '') ||
    locationId !== (repeating?.draft.locationId ?? '') ||
    title !== (repeating?.draft.title ?? '') ||
    assignedUserId ||
    localStart !== initialLocalStart ||
    duration !== String(repeating?.draft.durationMinutes ?? 60) ||
    priority !== 'normal' ||
    notes,
  )

  function resetCreateForm() {
    const nextLocalStart = `${todayInMadrid()}T09:00`
    setRepeating(null)
    setInitialLocalStart(nextLocalStart)
    setClientId('')
    setLocationId('')
    setTitle('')
    setAssignedUserId('')
    setLocalStart(nextLocalStart)
    setDuration('60')
    setPriority('normal')
    setNotes('')
  }

  function openRepeat(draft: RepeatVisitDraft) {
    if (!canRepeat || !session?.userId || busy) return
    setSelectedCalendarVisitId(null)
    setReviewingVisit(null)
    setReplanning(null)
    setOpenReportId(null)
    setSkipVisitId(null)
    setAppointmentVisitId(null)
    setRepeating({ tenantId: tenant.id, userId: session.userId, draft })
    setClientId(draft.clientId)
    setLocationId(draft.locationId ?? '')
    setTitle(draft.title)
    setDuration(String(draft.durationMinutes))
    setInitialLocalStart('')
    setLocalStart('')
    setAssignedUserId('')
    setPriority('normal')
    setNotes('')
    setCreateOpen(true)
  }

  async function createVisit() {
    if (busy || related.pending || !validForm) return
    if (
      repeating &&
      localStart <= calendarLocalInput(toCalendarWallTime(new Date().toISOString(), timezone))
    ) {
      toast.error('Elige una fecha y hora futuras para la nueva visita.')
      return
    }
    const payload = {
      tenantId: tenant.id,
      clientId,
      locationId: locationId || null,
      workOrderId: null,
      title: title.trim(),
      assignedUserId: assignedUserId || null,
      localStart,
      timezone,
      durationMinutes,
      priority,
      notes: notes.trim(),
    }
    const key = JSON.stringify(payload)
    let operationId = operations.current.get(key)
    if (!operationId) {
      operationId = crypto.randomUUID()
      operations.current.set(key, operationId)
    }
    setBusy(true)
    try {
      await createServiceVisit({ ...payload, operationId })
      operations.current.delete(key)
      await queryClient.invalidateQueries({ queryKey: ['office-visits', tenant.id] })
      if (repeating) updateSearch({ date: localStart.slice(0, 10) })
      resetCreateForm()
      setCreateOpen(false)
      toast.success('Visita planificada')
    } catch (error) {
      toast.error('No se pudo planificar la visita', {
        description: error instanceof Error ? error.message : 'Inténtalo de nuevo.',
      })
    } finally {
      setBusy(false)
    }
  }

  function updateSearch(update: WorkPlanningSearch, replace = false) {
    setSelectedCalendarVisitId(null)
    setReviewingVisit(null)
    setReplanning(null)
    setOpenReportId(null)
    setAppointmentVisitId(null)
    setSelectedPaymentId(null)
    if (global) {
      void navigate({ to: '/calendario', search: { ...search, date, period, ...update }, replace })
      return
    }
    void navigate({
      to: '/trabajos',
      search: (previous) => ({ ...previous, date, period, ...update }),
      replace,
    })
  }

  async function refreshReplannedVisits() {
    await Promise.all(
      ['office-visits', 'my-visits', 'vacation-coverage', 'visit-report', 'service-contract'].map(
        (key) => queryClient.invalidateQueries({ queryKey: [key, tenant.id] }),
      ),
    )
  }

  async function saveCalendarChange(change: CalendarEventChange) {
    if (savingOccurrence) return
    const group = calendarGroupById.get(change.item.id)
    if (!group) return
    const visit = group.visits[0]
    if (group.visits.length > 1) {
      if (
        !canReplan ||
        visibleGroupMembers(group, visibleIds).partial ||
        change.kind !== 'move' ||
        moving.current.has(group.id) ||
        group.visits.some((item) => item.status !== 'scheduled') ||
        !visit.contract_id
      )
        return
      const revision = group.visits.map((item) => `${item.id}:${item.updated_at}`).join('|')
      if (revision !== change.item.revision) {
        toast.error('El contrato ha cambiado. Revisa el calendario antes de moverlo.')
        return
      }
      const shiftMinutes = Math.round(
        (wallTimeNumber(change.start) - wallTimeNumber(group.start)) / 60_000,
      )
      if (!shiftMinutes) return
      const payload = {
        tenantId: tenant.id,
        contractId: visit.contract_id,
        sourceDate: dateValue(group.start),
        visits: group.visits.map((item) => ({ id: item.id, updated_at: item.updated_at })),
        shiftMinutes,
      }
      const key = JSON.stringify(payload)
      const operationId = operations.current.get(key) ?? crypto.randomUUID()
      operations.current.set(key, operationId)
      moving.current.add(group.id)
      setPendingChanges((previous) => ({ ...previous, [group.id]: change }))
      try {
        await replanContractDay({ ...payload, operationId })
        operations.current.delete(key)
        await refreshReplannedVisits()
        toast.success('Contrato reprogramado', {
          description: replannedStartLabel.format(change.start),
        })
      } catch (error) {
        toast.error('No se pudo reprogramar el contrato', {
          description: error instanceof Error ? error.message : 'Vuelve a intentarlo.',
        })
        await queryClient.invalidateQueries({ queryKey: ['office-visits', tenant.id] })
      } finally {
        moving.current.delete(group.id)
        setPendingChanges((previous) => {
          const next = { ...previous }
          delete next[group.id]
          return next
        })
      }
      return
    }
    if (!canReplan || !visit || visit.status !== 'scheduled' || moving.current.has(visit.id)) return
    if (visit.updated_at !== change.item.revision) {
      toast.error('El trabajo ha cambiado. Revisa el calendario antes de moverlo.')
      return
    }
    const durationMinutes = Math.round(
      (change.kind === 'move'
        ? Date.parse(visit.scheduled_end_at) - Date.parse(visit.scheduled_start_at)
        : wallTimeNumber(change.end) - wallTimeNumber(change.start)) / 60_000,
    )
    if (!Number.isFinite(durationMinutes) || durationMinutes < 15 || durationMinutes > 720) {
      toast.error('El trabajo debe durar entre 15 minutos y 12 horas.')
      return
    }
    const payload = {
      tenantId: tenant.id,
      visitId: visit.id,
      expectedUpdatedAt: visit.updated_at,
      localStart: calendarLocalInput(change.start),
      durationMinutes,
      assignedUserId: visit.assigned_user_id ?? null,
      reason:
        change.kind === 'move'
          ? 'Cambio de fecha u hora desde el calendario'
          : 'Cambio de duración desde el calendario',
    }
    const key = JSON.stringify(payload)
    const operationId = operations.current.get(key) ?? crypto.randomUUID()
    operations.current.set(key, operationId)
    moving.current.add(visit.id)
    setPendingChanges((previous) => ({ ...previous, [visit.id]: change }))
    try {
      await replanServiceVisit({ ...payload, operationId })
      operations.current.delete(key)
      await refreshReplannedVisits()
      toast.success('Trabajo reprogramado', {
        description: replannedStartLabel.format(change.start),
      })
    } catch (error) {
      toast.error('No se pudo reprogramar el trabajo', {
        description: error instanceof Error ? error.message : 'Vuelve a intentarlo.',
      })
      await queryClient.invalidateQueries({ queryKey: ['office-visits', tenant.id] })
    } finally {
      moving.current.delete(visit.id)
      setPendingChanges((previous) => {
        const next = { ...previous }
        delete next[visit.id]
        return next
      })
    }
  }

  function hasApprovedVacationConflict(visit: VisitSummary) {
    if (!canReplan || !approvedVacations.isSuccess || !activeInPlanning(visit)) return false
    return approvedVacations.data.some((vacation) =>
      visitOverlapsVacation(
        {
          assignedUserId: visit.assigned_user_id ?? null,
          startAt: visit.scheduled_start_at,
          endAt: visit.scheduled_end_at,
          timezone: visit.timezone,
        },
        vacation,
      ),
    )
  }

  function calendarWarning(group: readonly VisitSummary[]) {
    const visible = group.filter((visit) => visibleIds.has(visit.id) && activeInPlanning(visit))
    if (visible.some((visit) => overlaps.has(visit.id))) return 'Solape'
    if (visible.some(hasApprovedVacationConflict)) return 'Ausencia confirmada'
    if (visible.some(confirmedUnassigned)) return 'Sin asignar'
    return null
  }

  function openOverlap(visit: VisitSummary) {
    setSelectedCalendarVisitId(null)
    setReviewingVisit(visit.id)
    setReplanning(null)
    setOpenReportId(null)
    setAppointmentVisitId(null)
    setSkipVisitId(null)
  }

  function renderPlanningWarnings(visit: VisitSummary, allowOverlapAction = true) {
    if (!activeInPlanning(visit)) return null
    const overlap = overlaps.get(visit.id)
    const absent = hasApprovedVacationConflict(visit)
    const unassigned = confirmedUnassigned(visit)
    if (!overlap && !absent && !unassigned) return null
    return (
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
        {unassigned ? (
          <span className="rounded-md bg-amber-100 px-2 py-1 font-semibold text-amber-950">
            Sin asignar
          </span>
        ) : null}
        {absent ? (
          <p className="text-destructive font-medium">
            Ausencia confirmada ·{' '}
            <Link to="/vacaciones" className="underline">
              Revisar cobertura
            </Link>
          </p>
        ) : null}
        {overlap ? (
          <p className="text-destructive w-full font-medium break-words">
            Solape de horario · {overlap.title}
            {allowOverlapAction ? (
              <>
                {' · '}
                <Button
                  size="sm"
                  variant="ghost"
                  className="max-md:min-h-11"
                  aria-label={`Ver visita solapada: ${overlap.title}`}
                  onPress={() => openOverlap(overlap)}
                >
                  Ver visita solapada
                </Button>
              </>
            ) : null}
          </p>
        ) : null}
      </div>
    )
  }

  function renderVisitActions(visit: VisitSummary) {
    const draft =
      canRepeat && clients.some((client) => client.id === visit.repeatTarget?.clientId)
        ? repeatVisitDraft(visit)
        : null
    return (
      <div className="flex flex-wrap gap-2 max-md:[&_button]:min-h-11">
        {draft ? (
          <Button
            variant="outline"
            className="min-h-11"
            isDisabled={busy || !visits.isSuccess || visits.isFetching || savingOccurrence}
            onPress={() => openRepeat(draft)}
          >
            Repetir visita
          </Button>
        ) : null}
        {visit.status === 'scheduled' && canReplan ? (
          <>
            <Button
              variant="outline"
              isDisabled={savingOccurrence || Boolean(pendingChanges[visit.id])}
              aria-expanded={replanning?.id === visit.id}
              onPress={({ target }) => {
                replanTrigger.current =
                  typeof HTMLElement !== 'undefined' && target instanceof HTMLElement
                    ? target
                    : null
                setSkipVisitId(null)
                setReplanning(visit)
              }}
            >
              {confirmedUnassigned(visit)
                ? 'Asignar visita'
                : visit.contract_occurrence_on
                  ? 'Mover esta visita'
                  : 'Reprogramar'}
            </Button>
            <Button
              variant="outline"
              onPress={() =>
                setAppointmentVisitId(appointmentVisitId === visit.id ? null : visit.id)
              }
            >
              Enlace de cita
            </Button>
            {visit.contract_occurrence_on ? (
              <Button
                variant="outline"
                isDisabled={savingOccurrence || Boolean(pendingChanges[visit.id])}
                onPress={({ target }) => {
                  skipTrigger.current = target instanceof HTMLElement ? target : null
                  setReplanning(null)
                  setSkipVisitId(visit.id)
                }}
              >
                Omitir esta visita
              </Button>
            ) : null}
          </>
        ) : null}
        <Button
          variant="outline"
          onPress={() => setOpenReportId(openReportId === visit.id ? null : visit.id)}
        >
          {openReportId === visit.id ? 'Ocultar parte' : 'Ver parte'}
        </Button>
      </div>
    )
  }

  function renderVisitExpandedDetails(visit: VisitSummary) {
    return (
      <>
        <VisitMapsAction
          addressMayBeIncomplete
          address={visit.address}
          label={`Cómo llegar a ${visit.title} en Google Maps`}
        />
        {appointmentVisitId === visit.id && canReplan && visit.status === 'scheduled' ? (
          <AppointmentLinkManager
            key={visit.id}
            tenantId={tenant.id}
            visitId={visit.id}
            revision={visit.updated_at}
            timezone={visit.timezone}
            onClose={() => setAppointmentVisitId(null)}
          />
        ) : null}
        {replanning?.id === visit.id && canReplan && visit.status === 'scheduled' ? (
          <VisitReplanForm
            key={`${visit.id}:${visit.updated_at}`}
            tenantId={tenant.id}
            visit={visit}
            technicians={technicians.data ?? []}
            showAvailabilitySuggestions
            focusOnOpen
            onDone={async () => {
              setReplanning(null)
              await refreshReplannedVisits()
            }}
            onCancel={() => {
              setReplanning(null)
              replanTrigger.current?.focus()
              replanTrigger.current = null
            }}
            onPendingChange={setSavingOccurrence}
          />
        ) : null}
        {skipVisitId === visit.id && canReplan && visit.status === 'scheduled' ? (
          <VisitOccurrenceSkipForm
            key={`${visit.id}:${visit.updated_at}`}
            tenantId={tenant.id}
            visit={visit}
            onPendingChange={setSavingOccurrence}
            onDone={async () => {
              setSkipVisitId(null)
              await refreshReplannedVisits()
            }}
            onCancel={() => {
              skipTrigger.current?.focus()
              setSkipVisitId(null)
            }}
          />
        ) : null}
        {openReportId === visit.id && session?.userId ? (
          <div className="w-full">
            <PaperVisitPanel tenantId={tenant.id} visit={visit} />
            <VisitReportEditor
              key={`${session.userId}:${tenant.id}:${visit.id}`}
              visit={visit}
              tenantId={tenant.id}
              userId={session.userId}
            />
          </div>
        ) : null}
      </>
    )
  }

  const dateField = (
    <TextField
      label={repeating ? 'Nueva fecha y hora' : 'Inicio local'}
      type="datetime-local"
      value={localStart}
      onChange={setLocalStart}
      placeholder="Fecha y hora"
      {...(repeatMinimumStart ? { min: repeatMinimumStart } : {})}
      helper={repeatStartPassed ? 'Elige una fecha y hora futuras.' : `Zona horaria: ${timezone}`}
    />
  )
  const technicianField = (
    <SelectField
      label="Técnico"
      value={assignedUserId}
      options={[
        { value: '', label: 'Pendiente de asignar' },
        ...(technicians.data ?? []).map((person) => ({
          value: person.id,
          label: person.label,
        })),
      ]}
      onChange={setAssignedUserId}
    />
  )

  return (
    <div className="space-y-4">
      <FormDrawer
        open={createOpen && !related.creating && validRepeatSession}
        onOpenChange={(open) => {
          setCreateOpen(open)
          if (!open) resetCreateForm()
        }}
        title={repeating ? 'Repetir visita' : 'Nueva visita'}
        {...(repeating
          ? {
              description:
                'Elige otra fecha y, si quieres, un técnico. Será una visita independiente, sin el parte ni las indicaciones anteriores.',
            }
          : {})}
        submitLabel={busy ? 'Guardando…' : 'Planificar visita'}
        submitDisabled={related.pending || !validForm || !session?.tenantId}
        isSubmitting={busy}
        isDirty={isDirty}
        onSubmit={() => void createVisit()}
      >
        {related.status}
        {repeating ? (
          <>
            {dateField}
            {technicianField}
            {repeatLocationUnavailable ? (
              targets.isPending ? (
                <output>Comprobando la ubicación…</output>
              ) : (
                <p role="alert" className="text-destructive text-sm">
                  La ubicación original ya no está disponible. Elige otra o «{noLocationLabel}».
                </p>
              )
            ) : null}
          </>
        ) : null}
        <div className="flex flex-col gap-1.5">
          <SelectField
            label="Cliente"
            value={clientId}
            options={[
              { value: '', label: 'Selecciona un cliente' },
              ...clients.map((client) => ({ value: client.id, label: client.name })),
            ]}
            onChange={(value) => {
              setClientId(value)
              setLocationId('')
            }}
          />
          {related.allowed ? (
            <RelatedCreateButton label="Crear cliente" onPress={() => related.start('client')} />
          ) : null}
        </div>
        <div className="flex flex-col gap-1.5">
          <SelectField
            label="Ubicación"
            value={locationId}
            options={[
              { value: '', label: noLocationLabel },
              ...(targets.data?.locations ?? []).map((location) => ({
                value: location.id,
                label: location.name,
              })),
            ]}
            onChange={setLocationId}
          />
          {plannedAddress ? (
            <p className="text-muted-foreground text-xs break-words">{plannedAddress}</p>
          ) : !locationId && selectedClient ? (
            <p className="text-muted-foreground text-xs">
              El cliente no tiene dirección principal. Puedes planificar sin ubicación.
            </p>
          ) : null}
          {related.allowed && clientId ? (
            <RelatedCreateButton
              label="Crear ubicación"
              disabled={related.pending}
              onPress={() => related.start('location')}
            />
          ) : null}
        </div>
        {!repeating ? (
          <>
            {technicianField}
            <VisitSubstitutionPanel
              tenantId={tenant.id}
              visit={availabilityDraft}
              technicians={technicians.data ?? []}
              isNewVisit
              localStart={localStart}
              durationMinutes={durationMinutes}
              selectedId={assignedUserId}
              saving={busy}
              onChoose={setAssignedUserId}
            />
          </>
        ) : null}
        <TextField
          label="Asunto"
          value={title}
          onChange={setTitle}
          placeholder="Ejemplo: limpieza de cristales"
          maxLength={200}
        />
        {!repeating ? dateField : null}
        <TextField
          label="Duración estimada (minutos)"
          type="number"
          value={duration}
          onChange={setDuration}
          min={15}
          max={720}
          placeholder="120"
        />
        <SelectField
          label="Prioridad"
          value={priority}
          options={[
            { value: 'low', label: 'Baja' },
            { value: 'normal', label: 'Normal' },
            { value: 'high', label: 'Alta' },
            { value: 'urgent', label: 'Urgente' },
          ]}
          onChange={(value) => setPriority(value as VisitPriority)}
        />
        <TextField
          label="Indicaciones"
          value={notes}
          onChange={setNotes}
          placeholder="Instrucciones necesarias para la visita"
          maxLength={2000}
        />
      </FormDrawer>
      {related.dialogs}

      <PlanningToolbar
        date={date}
        today={today}
        period={period}
        view={view}
        filters={search}
        technicians={technicians.data ?? []}
        teams={teams.data ?? []}
        statusLabels={statusLabels}
        count={
          global
            ? (showWork && visits.isPending) || (showPayments && payments.isPending)
              ? undefined
              : plannedItems.length + visibleVisits.length + paymentEvents.length
            : visits.isSuccess
              ? visibleVisits.length
              : undefined
        }
        global={global}
        onChange={updateSearch}
        onCreate={
          showWork
            ? () => {
                if (repeating) resetCreateForm()
                setCreateOpen(true)
              }
            : undefined
        }
      />
      <div className="space-y-4">
        {!global && showWork && canReplan ? (
          <div className="flex flex-wrap items-center gap-2">
            <BatchVisitReplan
              key={tenant.id}
              tenantId={tenant.id}
              visits={visibleVisits}
              disabled={
                !visits.isSuccess || savingOccurrence || Object.keys(pendingChanges).length > 0
              }
              onSaved={refreshReplannedVisits}
            />
            {canReviewTravel ? (
              <AgendaTravelReview
                key={`${tenant.id}:${session.userId}:${date}`}
                date={date}
                routes={travelRoutes}
                disabled={
                  !visits.isSuccess ||
                  visits.isFetching ||
                  savingOccurrence ||
                  Object.keys(pendingChanges).length > 0
                }
              />
            ) : null}
          </div>
        ) : null}
        {!global && dailyList ? (
          <BatchWorkSheets
            tenantId={tenant.id}
            visits={visibleVisits.filter((v) => v.status !== 'canceled' && v.status !== 'skipped')}
          />
        ) : null}
        {showWork && visits.isPending ? <output>Cargando trabajos…</output> : null}
        {showWork && visits.isError ? (
          <p role="alert" className="text-destructive text-sm">
            No se pudieron cargar los trabajos: {visits.error.message}
          </p>
        ) : null}
        {showWork && approvedVacations.isError ? (
          <p role="alert" className="text-destructive text-sm">
            No se pudieron comprobar las ausencias aprobadas: {approvedVacations.error.message}
          </p>
        ) : null}

        {showWork && (allDayPlans.isError || (showTimedPlans && timedPlans.isError)) ? (
          <p role="alert" className="text-destructive text-sm">
            {global
              ? 'No se pudieron cargar todos los trabajos previstos.'
              : 'No se pudieron cargar los trabajos de día completo.'}
          </p>
        ) : null}
        {showPayments && payments.isPending ? <output>Cargando pagos…</output> : null}
        {showPayments && payments.isError ? (
          <p role="alert" className="text-destructive text-sm">
            No se pudieron cargar los pagos.{' '}
            <button type="button" className="underline" onClick={() => void payments.refetch()}>
              Reintentar
            </button>
          </p>
        ) : null}
        {view === 'list' && paymentItems.length ? (
          <section aria-label="Pagos del periodo" className="space-y-2">
            <h2 className="text-lg font-semibold">Pagos</h2>
            <ul className="divide-y">
              {paymentItems.map((item) => (
                <li
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-2 py-2"
                >
                  <span>
                    {item.date} · {item.concept} · {paymentLabel(item, today)}
                  </span>
                  <Button
                    variant="ghost"
                    onPress={() => setSelectedPaymentId('payment:' + item.id)}
                  >
                    Ver pago
                  </Button>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        {view === 'list' && plannedItems.length ? (
          <section
            aria-label={global ? 'Trabajos previstos' : 'Trabajos de día completo'}
            className="space-y-2 rounded-lg border p-3"
          >
            <h2 className="text-sm font-semibold">
              {global ? 'Trabajos previstos' : 'Trabajos de día completo'}
            </h2>
            <ul className="space-y-1">
              {plannedItems.map((item) => {
                const id = plansByEventId.get(item.id)
                if (!id) return null
                return (
                  <li key={item.id}>
                    <Link
                      to="/trabajos/$workOrderId"
                      params={{ workOrderId: id }}
                      search={{ seccion: 'planificacion' }}
                      className="text-primary text-sm underline"
                    >
                      {!item.allDay
                        ? `${dateValue(item.start)} · ${calendarTime(item.start)} · `
                        : ''}
                      {item.title}
                    </Link>
                  </li>
                )
              })}
            </ul>
          </section>
        ) : null}
        {view === 'calendar' ? (
          <>
            <div className="planning-calendar" data-period={period}>
              <EventCalendar
                key={`${period}:${date}`}
                aria-label={
                  global
                    ? 'Calendario de actividad y pagos'
                    : period === 'month'
                      ? 'Calendario mensual de trabajos'
                      : period === 'day'
                        ? 'Calendario diario de trabajos'
                        : 'Calendario semanal de trabajos'
                }
                view={period}
                value={calendarAnchor}
                items={[...plannedItems, ...paymentEvents, ...calendarItems]}
                minuteStep={15}
                showInstructions={false}
                showAllDay={plannedItems.some((item) => item.allDay) || paymentEvents.length > 0}
                dayMoveTargets={canReplan}
                compactEmptyHours
                renderDayLabel={(day) =>
                  period === 'month' ? day.getDate() : planningDayLabel.format(day)
                }
                onDayClick={(day) => updateSearch({ date: dateValue(day), period: 'day' })}
                onItemClick={(item) => {
                  if (paymentEntries.has(item.id)) {
                    setSelectedCalendarVisitId(null)
                    setReviewingVisit(null)
                    setReplanning(null)
                    setSkipVisitId(null)
                    setAppointmentVisitId(null)
                    setOpenReportId(null)
                    setSelectedPaymentId(item.id)
                    return
                  }
                  setSelectedPaymentId(null)
                  const workOrderId = plansByEventId.get(item.id)
                  if (workOrderId) {
                    void navigate({
                      to: '/trabajos/$workOrderId',
                      params: { workOrderId },
                      search: { seccion: 'planificacion' },
                    })
                    return
                  }
                  const group = calendarGroupById.get(item.id)
                  if (!group) return
                  setSkipVisitId(null)
                  setReviewingVisit(null)
                  setSelectedCalendarVisitId(item.id)
                  setOpenReportId(null)
                  setAppointmentVisitId(null)
                  setReplanning(null)
                }}
                onItemChange={canReplan ? (change) => void saveCalendarChange(change) : undefined}
                renderItem={(item) => {
                  if (item.allDay) return <span className="truncate font-medium">{item.title}</span>
                  if (plansByEventId.has(item.id))
                    return (
                      <span className="truncate font-medium">
                        {calendarTime(item.start)} · {item.title}
                      </span>
                    )
                  const group = calendarGroupById.get(item.id)
                  const visit = group?.visits[0]
                  const warning = group ? calendarWarning(group.visits) : null
                  return (
                    <span className="planning-calendar__entry">
                      <span className="planning-calendar__entry-line">
                        <span className="planning-calendar__entry-time">
                          {calendarTime(item.start)}
                        </span>
                        <span className="truncate font-medium">{item.title}</span>
                      </span>
                      <span className="block truncate opacity-80">
                        {visit && pendingChanges[item.id]
                          ? 'Guardando…'
                          : visit &&
                            [
                              visit.client_name,
                              warning ?? planningAssignment(visit),
                              group && group.visits.length > 1
                                ? `${group.visits.length} trabajos`
                                : statusLabels[visit.status],
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                      </span>
                    </span>
                  )
                }}
              />
            </div>
            {showWork &&
            visits.isSuccess &&
            !visibleVisits.length &&
            (!global || (!plannedItems.length && !paymentEvents.length)) ? (
              <p className="text-muted-foreground text-xs">
                No hay trabajos en este periodo con estos filtros.
              </p>
            ) : null}
          </>
        ) : showWork ? (
          <>
            {!visits.isPending && !visits.isError && visibleVisits.length === 0 ? (
              <p className="text-muted-foreground text-sm">
                No hay trabajos en este periodo con estos filtros.
              </p>
            ) : null}
            {dailyList ? <h2 className="text-lg font-semibold">Visitas del día</h2> : null}
            <ol
              aria-label={dailyList ? 'Visitas del día' : 'Visitas del periodo'}
              className="divide-border divide-y"
            >
              {visibleVisits.map((visit, index) => (
                <li key={visit.id} className="space-y-3 py-4 text-sm">
                  {!dailyList &&
                  (index === 0 ||
                    (visibleVisits[index - 1]?.work_team_id ??
                      visibleVisits[index - 1]?.assigned_user_id) !==
                      (visit.work_team_id ?? visit.assigned_user_id) ||
                    visibleVisits[index - 1]?.scheduled_start_at.slice(0, 10) !==
                      visit.scheduled_start_at.slice(0, 10)) ? (
                    <h3 className="text-primary font-semibold">
                      {planningAssignment(visit)} ·{' '}
                      {new Date(visit.scheduled_start_at).toLocaleDateString('es-ES', {
                        timeZone: visit.timezone,
                      })}
                    </h3>
                  ) : null}
                  <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-start sm:justify-between">
                    <div className="min-w-0 flex-1">
                      <p className="font-medium">{visit.title}</p>
                      <p className="text-muted-foreground">
                        {new Date(visit.scheduled_start_at).toLocaleString('es-ES', {
                          timeZone: visit.timezone,
                          dateStyle: 'medium',
                          timeStyle: 'short',
                        })}{' '}
                        · {visit.client_name}
                        {visit.location_name ? ` · ${visit.location_name}` : ''}
                      </p>
                      <p className="text-muted-foreground">
                        {planningAssignment(visit)} · Orden {visit.route_order ?? 0} ·{' '}
                        {statusLabels[visit.status]}
                        {visit.priority === 'urgent' ? ' · Urgente' : ''}
                      </p>
                      <VisitOccurrenceReference date={visit.contract_occurrence_on} />
                      {renderPlanningWarnings(visit)}
                    </div>
                    {renderVisitActions(visit)}
                  </div>
                  {renderVisitExpandedDetails(visit)}
                </li>
              ))}
            </ol>
          </>
        ) : null}
        {showPayments && !showWork && payments.isSuccess && !paymentEvents.length ? (
          <p className="text-muted-foreground text-sm">
            No hay pagos en este periodo con estos filtros.
          </p>
        ) : null}
        {selectedPayment ? (
          <CalendarDetailsDialog
            title={selectedPayment.concept}
            description={paymentLabel(selectedPayment, today)}
            onClose={() => setSelectedPaymentId(null)}
          >
            <dl className="grid grid-cols-2 gap-3 text-sm">
              <div>
                <dt>Vencimiento previsto</dt>
                <dd>{selectedPayment.date}</dd>
              </div>
              <div>
                <dt>Importe</dt>
                <dd>{formatEuros(selectedPayment.amount)}</dd>
              </div>
              {selectedPayment.party ? (
                <div>
                  <dt>Proveedor</dt>
                  <dd>{selectedPayment.party}</dd>
                </div>
              ) : null}
              {selectedPayment.payment?.paid_on ? (
                <div>
                  <dt>Fecha de pago registrada</dt>
                  <dd>{selectedPayment.payment.paid_on}</dd>
                </div>
              ) : null}
            </dl>
            <Link
              to="/contabilidad"
              search={{ tab: 'calendario' }}
              className="text-primary text-sm underline"
            >
              Ver calendario contable
            </Link>
          </CalendarDetailsDialog>
        ) : null}
        {detailsVisits.length ? (
          <CalendarDetailsDialog
            title={
              reviewedVisit
                ? 'Visita solapada'
                : (selectedCalendarGroup?.title ?? 'Detalle del trabajo')
            }
            description={
              reviewedVisit?.title ??
              (detailsVisits.length > 1
                ? `${detailsVisits.length} trabajos del contrato`
                : 'Detalle del trabajo')
            }
            preventDismissal={savingOccurrence}
            onClose={() => {
              setSkipVisitId(null)
              setSelectedCalendarVisitId(null)
              setReviewingVisit(null)
              setReplanning(null)
              setOpenReportId(null)
              setAppointmentVisitId(null)
            }}
          >
            <div className="space-y-4">
              {detailsVisits.map((selectedCalendarVisit) => (
                <div
                  key={selectedCalendarVisit.id}
                  className="border-border space-y-3 rounded-lg border p-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h3 className="font-semibold">{selectedCalendarVisit.title}</h3>
                      <p className="text-muted-foreground text-sm">
                        {new Date(selectedCalendarVisit.scheduled_start_at).toLocaleString(
                          'es-ES',
                          {
                            timeZone: selectedCalendarVisit.timezone,
                            dateStyle: 'full',
                            timeStyle: 'short',
                          },
                        )}{' '}
                        · {selectedCalendarVisit.client_name}
                        {selectedCalendarVisit.location_name
                          ? ` · ${selectedCalendarVisit.location_name}`
                          : ''}
                      </p>
                      <p className="text-muted-foreground text-sm">
                        {planningAssignment(selectedCalendarVisit)} ·{' '}
                        {statusLabels[selectedCalendarVisit.status]}
                        {selectedCalendarVisit.priority === 'urgent' ? ' · Urgente' : ''}
                      </p>
                      <VisitOccurrenceReference
                        date={selectedCalendarVisit.contract_occurrence_on}
                      />
                      {renderPlanningWarnings(selectedCalendarVisit, !reviewedVisit)}
                    </div>
                    {renderVisitActions(selectedCalendarVisit)}
                  </div>
                  {renderVisitExpandedDetails(selectedCalendarVisit)}
                </div>
              ))}
            </div>
          </CalendarDetailsDialog>
        ) : null}
      </div>
      {!global && canReplan ? (
        <AgendaResolutionPanel
          key={tenant.id}
          tenantId={tenant.id}
          today={today}
          technicians={technicians.data ?? []}
          editingState={technicians.isSuccess ? 'ready' : technicians.isError ? 'error' : 'loading'}
          onRetryTechnicians={() => void technicians.refetch()}
          onSaved={refreshReplannedVisits}
        />
      ) : null}
      {!global && canReplan && session?.userId ? (
        <VisitSwapsPanel
          key={`${tenant.id}:${session.userId}`}
          tenantId={tenant.id}
          userId={session.userId}
          office
          onSaved={refreshReplannedVisits}
        />
      ) : null}
      {!global && canReplan ? (
        <AppointmentChangeInbox
          key={tenant.id}
          tenantId={tenant.id}
          onSaved={refreshReplannedVisits}
        />
      ) : null}
    </div>
  )
}

import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  toast,
} from '@doscientos/ui'
import {
  CaretDownIcon,
  CaretLeftIcon,
  CaretRightIcon,
  DownloadSimpleIcon,
  ClockIcon,
  MapPinIcon,
  NotePencilIcon,
} from '@phosphor-icons/react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useMemo, useRef, useState } from 'react'

import { useSession } from '@/features/auth'
import { assignedCentreProtocolsQuery, WorkerCentreProtocol } from '@/features/centre-protocols'
import {
  fieldEntryQueueKey,
  readFieldEntryQueue,
} from '@/features/field-entries/application/field-entry-queue'
import {
  readVisitIncidentQueue,
  visitIncidentQueueKey,
} from '@/features/incidents/application/incident-queue'
import { listMyDayTasks } from '@/features/visits/application/my-day-tasks'
import { calendarDate, moveDays, todayInMadrid } from '@/shared/lib/date-range'
import { useActionLock } from '@/shared/lib/use-action-lock'
import { browserOnline, useBrowserOnline } from '@/shared/lib/use-browser-online'
import { WorkerLoading, WorkerState } from '@/shared/ui/worker-state'
import { WorkspacePageHeading, WorkspacePageTabs } from '@/shared/ui/workspace-page-chrome'

import { visitEvidenceAnchor, type EvidenceKind } from '../application/pending-visit-evidence'
import { listAssignedVisitArrivals } from '../application/staff-arrival-actions'
import {
  listMyVisits,
  transitionServiceVisit,
  type VisitSummary,
} from '../application/visit-actions'
import { listPendingVisitPhotos } from '../application/visit-photo-queue'
import {
  readVisitReportLocalDraft,
  visitReportDraftKey,
} from '../application/visit-report-local-draft'
import { prepareWorkerDay, type PreparedWorkerDay } from '../application/worker-offline-day'
import {
  listenForWorkerPackChange,
  preparedDayFromPack,
  readWorkerOfflinePack,
  readWorkerOfflinePackOptions,
  removeWorkerOfflinePack,
  requestWorkerNotificationPermission,
  saveWorkerOfflinePack,
  updateWorkerOfflinePackOptions,
} from '../application/worker-offline-pack'
import {
  readPendingWorkerVisitCompletion,
  removePendingWorkerVisitCompletion,
  retryPendingWorkerVisitCompletion,
  savePendingWorkerVisitCompletion,
  type PendingWorkerVisitCompletion,
  workerVisitCompletionKey,
} from '../application/worker-visit-completion-queue'
import type { CalendarVisitLink } from '../domain/calendar-visit-link'
import {
  activeAssignedVisit,
  localVisitDay,
  nextAssignedVisit,
} from '../domain/next-assigned-visit'
import { visitCanPrepareDelay } from '../domain/visit-delay-notice'
import {
  visitReportReviewAnchor,
  type VisitReportReviewSection,
} from '../domain/visit-report-close-review'
import { MyVisitsCalendar } from './my-visits-calendar'
import { useWorkerOfflineOutbox } from './use-worker-offline-outbox'
import { useWorkerVisitCompletionOutbox } from './use-worker-visit-completion-outbox'
import { groupVisitsByContractDay } from './visit-calendar-groups'
import { VisitReportCloseReview } from './visit-report-close-review'
import { VisitReportEditor } from './visit-report-editor'
import { VisitSwapsPanel } from './visit-swaps-panel'
import { WorkerAgendaChangeNotices } from './worker-agenda-change-notices'
import { WorkerBatchPaperReports } from './worker-batch-paper-reports'
import { WorkerClosedVisitHistory } from './worker-closed-visit-history'
import { WorkerDayHighlight } from './worker-next-visit'
import { WorkerPaperReport } from './worker-paper-report'
import { WorkerPendingEvidence } from './worker-pending-evidence'
import { WorkerPendingReports } from './worker-pending-reports'
import { WorkerPendingVisitCompletions } from './worker-pending-visit-completions'
import { WorkerVisitArrival } from './worker-visit-arrival'
import { WorkerVisitDelayNotice } from './worker-visit-delay-notice'
import { WorkerVisitStatus } from './worker-visit-status'

const longDay = new Intl.DateTimeFormat('es-ES', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
})

const visitAnchor = (id: string) => `worker-visit-${id}`
const reportAnchor = (id: string) => `worker-report-${id}`
type ReportSection = EvidenceKind | VisitReportReviewSection

function isTransientVisitTransitionFailure(error: unknown) {
  return /failed to fetch|network error|network request failed|load failed|connection|timed out|timeout|networkerror/i.test(
    error instanceof Error ? error.message : String(error),
  )
}

function sectionAnchor(id: string, section?: ReportSection) {
  if (section === 'checklist' || section === 'notes') return visitReportReviewAnchor(id, section)
  return section ? visitEvidenceAnchor(id, section) : reportAnchor(id)
}

function focusSection(anchor: string) {
  const target = document.getElementById(anchor)
  target?.focus({ preventScroll: true })
  target?.scrollIntoView({ block: 'start' })
}

const dayViews = [
  ['day', 'Día'],
  ['calendar', 'Calendario'],
  ['history', 'Historial'],
  ['evidence', 'Envíos'],
] as const
type DayView = (typeof dayViews)[number][0]

const dayStatusLabels = [
  ['in_progress', 'En curso'],
  ['scheduled', 'Planificadas'],
  ['completed', 'Completadas'],
  ['skipped', 'Omitidas'],
  ['canceled', 'Canceladas'],
] as const satisfies readonly (readonly [VisitSummary['status'], string])[]

const taskStatusLabels = {
  pending: 'Pendiente',
  in_progress: 'En curso',
  done: 'Hecha',
  skipped: 'No aplica',
} as const

export function MyDayPage({ calendarVisit = null }: { calendarVisit?: CalendarVisitLink | null }) {
  const session = useSession()
  const tenantId = session?.tenantId
  const userId = session?.userId
  const queryClient = useQueryClient()
  const online = useBrowserOnline()
  const preparationLock = useActionLock()
  function loadStored() {
    const saved = readWorkerOfflinePack()
    return saved && saved.tenantId === tenantId && saved.userId === userId ? saved : null
  }
  const [stored, setStored] = useState(loadStored)
  const storedOptions = userId && tenantId ? readWorkerOfflinePackOptions(userId, tenantId) : null
  const [retainCopy, setRetainCopy] = useState(Boolean(stored))
  const [autoSend, setAutoSend] = useState(stored?.autoSend ?? storedOptions?.autoSend ?? false)
  const [notifyOnReceipt, setNotifyOnReceipt] = useState(
    stored?.notifyOnReceipt ?? storedOptions?.notifyOnReceipt ?? false,
  )
  const [notificationMessage, setNotificationMessage] = useState('')
  const [prepared, setPrepared] = useState<PreparedWorkerDay | null>(null)
  useEffect(
    () =>
      listenForWorkerPackChange(() => {
        const saved = readWorkerOfflinePack()
        const matchingPack =
          saved && saved.tenantId === tenantId && saved.userId === userId ? saved : null
        const preferences =
          tenantId && userId ? readWorkerOfflinePackOptions(userId, tenantId) : null
        setStored(matchingPack)
        setAutoSend(matchingPack?.autoSend ?? preferences?.autoSend ?? false)
        setNotifyOnReceipt(matchingPack?.notifyOnReceipt ?? preferences?.notifyOnReceipt ?? false)
      }),
    [tenantId, userId],
  )
  const [preparing, setPreparing] = useState(false)
  const [prepareError, setPrepareError] = useState('')
  const scopedPrepared = useMemo(
    () =>
      prepared?.scope === `${tenantId}:${userId}`
        ? prepared
        : stored
          ? preparedDayFromPack(stored)
          : null,
    [prepared, stored, tenantId, userId],
  )
  const [date, setDate] = useState(() => calendarVisit?.fecha ?? todayInMadrid())
  const [busyId, setBusyId] = useState<string | null>(null)
  const [visitError, setVisitError] = useState<{ id: string; message: string } | null>(null)
  const [focusTarget, setFocusTarget] = useState<string | null>(null)
  const statusLock = useActionLock()
  const reportGuard = useRef<'saving' | 'unpersisted' | null>(null)
  const [openReportId, setOpenReportId] = useState<string | null>(null)
  const offlineDelivery = useWorkerOfflineOutbox(userId, tenantId, openReportId, online)
  const completionOutbox = useWorkerVisitCompletionOutbox(userId, tenantId, openReportId, online)
  const [view, setView] = useState<DayView>('day')
  const dayOpen = view === 'day'
  const calendarOpen = view === 'calendar'
  const [selectedContractId, setSelectedContractId] = useState<string | null>(null)
  const [linkedGroupDismissed, setLinkedGroupDismissed] = useState(false)
  const operations = useRef(new Map<string, string>())
  const [now, setNow] = useState(Date.now)
  const today = todayInMadrid(new Date(now))
  useEffect(() => {
    const update = () => setNow(Date.now())
    const timer = window.setInterval(update, 60_000)
    window.addEventListener('focus', update)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', update)
    }
  }, [])
  const queryKey = ['my-visits', tenantId, date, userId]
  const visits = useQuery({
    queryKey,
    enabled: Boolean(tenantId && dayOpen),
    queryFn: () => {
      if (!tenantId) throw new Error('Selecciona una empresa.')
      return listMyVisits(tenantId, date, date)
    },
  })
  const readyDay = scopedPrepared?.date === date ? scopedPrepared : null
  const offlineDay = online ? null : readyDay
  const dayVisits = visits.data ?? offlineDay?.visits ?? []
  const openVisitIds = dayVisits
    .filter(({ status }) => status === 'scheduled' || status === 'in_progress')
    .map(({ id }) => id)
    .sort()
  // The arrivals RPC serves assigned field staff only; office roles can still
  // open Mi jornada but must not query or display this payload.
  const canReadArrivals = online && session?.role === 'user'
  const arrival = useQuery({
    queryKey: ['assigned-visit-arrivals', tenantId, userId, openVisitIds],
    enabled: Boolean(
      canReadArrivals && tenantId && userId && dayOpen && visits.isSuccess && openVisitIds.length,
    ),
    staleTime: 0,
    retry: false,
    refetchOnMount: 'always',
    queryFn: () => (tenantId ? listAssignedVisitArrivals(tenantId, openVisitIds) : []),
  })
  const arrivalByVisit = new Map(
    canReadArrivals && arrival.isSuccess && arrival.isFetchedAfterMount && !arrival.isFetching
      ? arrival.data.map((details) => [details.visit_id, details])
      : [],
  )
  const protocols = useQuery({
    ...assignedCentreProtocolsQuery(tenantId, userId, openVisitIds),
    enabled: Boolean(
      online && tenantId && userId && dayOpen && visits.isSuccess && openVisitIds.length,
    ),
  })
  const protocolByVisit = new Map(
    online &&
      protocols.isSuccess &&
      protocols.isFetchedAfterMount &&
      !protocols.isFetching &&
      !protocols.isPaused
      ? protocols.data.map((details) => [details.visit_id, details])
      : [],
  )
  const previewNext = date === today && dayOpen && (visits.isSuccess || !!offlineDay)
  const activeVisit = dayOpen ? activeAssignedVisit(dayVisits) : undefined
  const nextToday = previewNext && !activeVisit ? nextAssignedVisit(dayVisits, now) : undefined
  const futureVisits = useQuery({
    queryKey: ['my-visits', tenantId, 'next', today, userId],
    enabled: Boolean(tenantId && online && previewNext && !activeVisit && !nextToday),
    queryFn: () => {
      if (!tenantId) throw new Error('Selecciona una empresa.')
      return listMyVisits(tenantId, moveDays(today, 1), moveDays(today, 7))
    },
  })
  const featuredVisit =
    activeVisit ??
    (previewNext
      ? (nextToday ?? (online ? nextAssignedVisit(futureVisits.data ?? [], now) : undefined))
      : undefined)
  const canStartFeatured = Boolean(
    online && visits.isSuccess && featuredVisit && featuredVisit.id === nextToday?.id,
  )
  const featuredDay = featuredVisit ? localVisitDay(featuredVisit) : date
  const hasDayData = visits.data !== undefined || offlineDay !== null
  const dayStatusCounts = new Map<VisitSummary['status'], number>()
  for (const { status } of dayVisits) {
    dayStatusCounts.set(status, (dayStatusCounts.get(status) ?? 0) + 1)
  }
  const hasVisitTasks = dayVisits.some((visit) => visit.work_order_id)
  const tasks = useQuery({
    queryKey: ['my-day-tasks', tenantId, date, userId, visits.data],
    enabled: Boolean(tenantId) && visits.isSuccess && hasVisitTasks,
    queryFn: () => {
      if (!tenantId || !visits.data) throw new Error('Selecciona una empresa.')
      return listMyDayTasks(tenantId, visits.data)
    },
  })
  const tasksByVisit = new Map(tasks.data?.map((entry) => [entry.visitId, entry.tasks]) ?? [])
  const pendingCompletionsByVisit = new Map(
    completionOutbox.pending.map((item) => [item.visitId, item]),
  )
  const linkCompanyMismatch = Boolean(
    calendarVisit && tenantId && calendarVisit.empresa !== tenantId,
  )
  const linkedVisit =
    !linkCompanyMismatch && calendarVisit?.fecha === date
      ? visits.data?.find((visit) => visit.id === calendarVisit.visita)
      : undefined

  useEffect(() => {
    if (dayOpen && (visits.isSuccess || offlineDay)) {
      const target = focusTarget ?? (linkedVisit ? visitAnchor(linkedVisit.id) : null)
      if (target) focusSection(target)
    }
  }, [dayOpen, focusTarget, linkedVisit, offlineDay, visits.isSuccess])

  async function prepareOfflineCopy() {
    if (!tenantId || !userId || !browserOnline() || preparing || !preparationLock.acquire()) return
    setPreparing(true)
    setPrepareError('')
    try {
      const copy = await prepareWorkerDay(tenantId, userId, date)
      setPrepared(copy)
      if (retainCopy)
        await saveWorkerOfflinePack(
          copy,
          { tenantId, userId, onlyCompany: session?.companies.length === 1 },
          { autoSend, notifyOnReceipt: autoSend && notifyOnReceipt },
        )
    } catch (error) {
      setPrepareError(error instanceof Error ? error.message : 'No se pudo preparar esta jornada.')
    } finally {
      setPreparing(false)
      preparationLock.release()
    }
  }

  const [pendingLeave, setPendingLeave] = useState<(() => void) | null>(null)

  // Leaving the report discards an unpersisted draft. While a save is in flight
  // the action is held silently; otherwise the user is asked in a named dialog.
  function requestLeave(action: () => void) {
    if (reportGuard.current === 'saving') return
    if (reportGuard.current !== 'unpersisted') {
      action()
      return
    }
    setPendingLeave(() => action)
  }

  function selectDay(nextDate: string | ((current: string) => string)) {
    setSelectedContractId(null)
    setOpenReportId(null)
    setFocusTarget(null)
    setDate(nextDate)
  }

  function goToDate(nextDate: string | ((current: string) => string)) {
    requestLeave(() => selectDay(nextDate))
  }

  function changeView(nextView: DayView) {
    if (view === nextView) return
    requestLeave(() => {
      setOpenReportId(null)
      setFocusTarget(null)
      setView(nextView)
    })
  }

  function openVisit(nextDate: string, contractId: string | null, visitId: string) {
    requestLeave(() => {
      setDate(nextDate)
      setSelectedContractId(contractId)
      setOpenReportId(null)
      setFocusTarget(visitAnchor(visitId))
      setView('day')
      if (nextDate === date && dayOpen && selectedContractId === contractId) {
        focusSection(visitAnchor(visitId))
      }
    })
  }

  function openReport(id: string, section?: ReportSection) {
    const run = () => {
      const anchor = sectionAnchor(id, section)
      setOpenReportId(id)
      setFocusTarget(anchor)
      if (openReportId === id) focusSection(anchor)
    }
    if (openReportId === id) run()
    else requestLeave(run)
  }

  function resumeReport(
    nextDate: string,
    contractId: string | null,
    visitId: string,
    section?: ReportSection,
  ) {
    const run = () => {
      setDate(nextDate)
      setSelectedContractId(contractId)
      setOpenReportId(visitId)
      const anchor = sectionAnchor(visitId, section)
      setFocusTarget(anchor)
      setView('day')
      if (
        nextDate === date &&
        dayOpen &&
        selectedContractId === contractId &&
        openReportId === visitId
      ) {
        focusSection(anchor)
      }
    }
    if (openReportId === visitId) run()
    else requestLeave(run)
  }

  function statusProblem(id: string, message: string) {
    setVisitError({ id, message })
    toast.error(message)
  }

  async function changeStatus(visit: VisitSummary, nextStatus: 'in_progress' | 'completed') {
    if (!tenantId || (nextStatus === 'in_progress' && !browserOnline()) || !statusLock.acquire())
      return
    setBusyId(visit.id)
    setVisitError(null)
    try {
      await applyStatus(tenantId, visit, nextStatus)
    } finally {
      setBusyId(null)
      statusLock.release()
    }
  }

  async function applyStatus(
    tenantId: string,
    visit: VisitSummary,
    nextStatus: 'in_progress' | 'completed',
  ) {
    if (nextStatus === 'completed' && reportGuard.current && openReportId === visit.id) {
      statusProblem(visit.id, 'Termina de guardar el parte antes de completar la visita.')
      return
    }
    if (
      nextStatus === 'completed' &&
      browserOnline() &&
      session?.userId &&
      readPendingWorkerVisitCompletion(workerVisitCompletionKey(session.userId, tenantId, visit.id))
    ) {
      statusProblem(
        visit.id,
        'Ya hay un cierre pendiente. Espera la sincronización o revísalo antes de continuar.',
      )
      return
    }
    const key = `${visit.id}:${nextStatus}:${visit.updated_at}`
    let operationId = operations.current.get(key)
    if (!operationId) {
      operationId = crypto.randomUUID()
      operations.current.set(key, operationId)
    }
    if (nextStatus === 'completed' && !browserOnline()) {
      if (!session?.userId) {
        statusProblem(visit.id, 'No se pudo identificar la sesión para guardar el cierre local.')
        return
      }
      try {
        savePendingWorkerVisitCompletion({
          userId: session.userId,
          tenantId,
          visitId: visit.id,
          visitDay: localVisitDay(visit),
          expectedUpdatedAt: visit.updated_at,
          operationId,
        })
        operations.current.delete(key)
        setVisitError(null)
        toast.success('Finalización guardada. Se sincronizará al recuperar conexión.')
      } catch (error) {
        statusProblem(
          visit.id,
          error instanceof Error
            ? error.message
            : 'No se pudo guardar la finalización en este dispositivo.',
        )
      }
      return
    }
    let startLocation: { latitude: number; longitude: number } | null = null
    if (nextStatus === 'in_progress' && session?.role === 'user') {
      if (!navigator.geolocation) {
        statusProblem(
          visit.id,
          'Este dispositivo no permite compartir la ubicación requerida por la empresa.',
        )
        return
      }
      try {
        const position = await new Promise<GeolocationPosition>((resolve, reject) => {
          navigator.geolocation.getCurrentPosition(resolve, reject, {
            enableHighAccuracy: false,
            timeout: 12_000,
            maximumAge: 60_000,
          })
        })
        startLocation = {
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
        }
      } catch {
        statusProblem(
          visit.id,
          'No se pudo obtener tu ubicación. Activa el permiso de ubicación en el navegador e inténtalo de nuevo.',
        )
        return
      }
    }
    if (nextStatus === 'completed' && session?.userId) {
      try {
        if ((await listPendingVisitPhotos(session.userId, tenantId, visit.id)).length > 0) {
          openReport(visit.id, 'photos')
          statusProblem(
            visit.id,
            'Envía o descarta las fotografías pendientes antes de completar la visita.',
          )
          return
        }
      } catch {
        openReport(visit.id, 'photos')
        statusProblem(
          visit.id,
          'No se pudo comprobar si hay fotografías pendientes en este dispositivo.',
        )
        return
      }
    }
    if (
      nextStatus === 'completed' &&
      session?.userId &&
      readVisitIncidentQueue(visitIncidentQueueKey(session.userId, tenantId, visit.id)).length > 0
    ) {
      openReport(visit.id, 'incidents')
      statusProblem(
        visit.id,
        'Envía o descarta las incidencias pendientes antes de completar la visita.',
      )
      return
    }
    if (
      nextStatus === 'completed' &&
      session?.userId &&
      readFieldEntryQueue(fieldEntryQueueKey(session.userId, tenantId, visit.id)).length > 0
    ) {
      openReport(visit.id, 'activity')
      statusProblem(
        visit.id,
        'Envía o descarta la actividad pendiente antes de completar la visita.',
      )
      return
    }
    if (
      nextStatus === 'completed' &&
      session?.userId &&
      readVisitReportLocalDraft(visitReportDraftKey(session.userId, tenantId, visit.id))
    ) {
      openReport(visit.id)
      statusProblem(
        visit.id,
        'Guarda o descarta el borrador del parte antes de completar la visita.',
      )
      return
    }
    try {
      await transitionServiceVisit({
        tenantId,
        visitId: visit.id,
        expectedUpdatedAt: visit.updated_at,
        nextStatus,
        reason: '',
        operationId,
        startLocation,
      })
      operations.current.delete(key)
      await queryClient.invalidateQueries({ queryKey: ['my-visits', tenantId] })
      toast.success(nextStatus === 'completed' ? 'Visita completada' : 'Visita iniciada')
    } catch (error) {
      if (
        nextStatus === 'completed' &&
        session?.userId &&
        isTransientVisitTransitionFailure(error)
      ) {
        try {
          savePendingWorkerVisitCompletion({
            userId: session.userId,
            tenantId,
            visitId: visit.id,
            visitDay: localVisitDay(visit),
            expectedUpdatedAt: visit.updated_at,
            operationId,
          })
          operations.current.delete(key)
          toast.success('Sin respuesta del servidor. El cierre se reintentará al sincronizar.')
          return
        } catch (saveError) {
          statusProblem(
            visit.id,
            saveError instanceof Error
              ? saveError.message
              : 'No se pudo conservar la finalización en este dispositivo.',
          )
          return
        }
      }
      statusProblem(
        visit.id,
        error instanceof Error
          ? error.message
          : 'No se pudo cambiar la visita. Inténtalo de nuevo.',
      )
      await queryClient.invalidateQueries({ queryKey: ['my-visits', tenantId] })
    }
  }

  function openPendingCompletion(day: string, visitId: string) {
    openVisit(day, null, visitId)
  }

  function retryPendingCompletion(item: PendingWorkerVisitCompletion) {
    if (!retryPendingWorkerVisitCompletion(item)) {
      toast.error('La finalización pendiente cambió. Actualiza la jornada e inténtalo de nuevo.')
    }
  }

  function discardPendingCompletion(item: PendingWorkerVisitCompletion) {
    requestLeave(() => {
      if (!removePendingWorkerVisitCompletion(item)) {
        toast.error('La finalización pendiente cambió. Actualiza la jornada e inténtalo de nuevo.')
        return
      }
      setDate(item.visitDay)
      setSelectedContractId(null)
      setOpenReportId(null)
      setFocusTarget(visitAnchor(item.visitId))
      setView('day')
      setLinkedGroupDismissed(false)
      void queryClient.invalidateQueries({ queryKey: ['my-visits', tenantId] })
      toast.success('Cierre pendiente retirado. Comprueba el estado actualizado antes de cerrarla.')
    })
  }

  return (
    <div className="worker-page space-y-6">
      {pendingLeave ? (
        <AlertDialog
          open
          onOpenChange={(open) => {
            if (!open) setPendingLeave(null)
          }}
        >
          <AlertDialogContent size="sm" className="app-dialog--alert">
            <AlertDialogHeader>
              <AlertDialogTitle>¿Salir sin guardar el parte?</AlertDialogTitle>
              <AlertDialogDescription>
                El dispositivo no pudo conservar los cambios del parte. ¿Salir sin guardarlos?
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <Button variant="outline" onPress={() => setPendingLeave(null)}>
                Seguir en el parte
              </Button>
              <Button
                variant="destructive"
                onPress={() => {
                  const action = pendingLeave
                  setPendingLeave(null)
                  action()
                }}
              >
                Salir sin guardar
              </Button>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      ) : null}
      <WorkspacePageHeading title="Mi jornada" />
      <WorkspacePageTabs>
        <fieldset className="workspace-view-switcher">
          <legend className="sr-only">Vista de mi jornada</legend>
          {dayViews.map(([key, label]) => (
            <button
              key={key}
              type="button"
              aria-pressed={view === key}
              onClick={() => changeView(key)}
            >
              {label}
            </button>
          ))}
        </fieldset>
      </WorkspacePageTabs>
      {linkCompanyMismatch ? (
        <p role="alert">Esta visita pertenece a otra empresa. Cambia de empresa para verla.</p>
      ) : calendarVisit && calendarVisit.fecha === date && visits.isSuccess && !linkedVisit ? (
        <p role="alert">
          No se encuentra esta visita en tu jornada. Puede haber cambiado de fecha o asignación.
        </p>
      ) : null}
      {dayOpen ? (
        <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2 border-b pb-3">
          <time
            dateTime={date}
            className="block text-lg leading-tight font-semibold first-letter:uppercase sm:text-xl"
          >
            {date === today ? 'Hoy · ' : ''}
            {longDay.format(calendarDate(date))}
          </time>
          <div className="worker-day-controls">
            <Button
              variant="outline"
              className="min-h-10"
              onPress={() => goToDate(todayInMadrid())}
            >
              Hoy
            </Button>
            <div className="worker-day-picker">
              <Button
                variant="outline"
                className="size-10 p-0"
                aria-label="Día anterior"
                onPress={() => goToDate((current) => moveDays(current, -1))}
              >
                <CaretLeftIcon aria-hidden="true" />
              </Button>
              <label className="flex min-w-0 flex-1 flex-col gap-1 text-sm font-medium">
                <span className="sr-only">Día</span>
                <input
                  type="date"
                  value={date}
                  onChange={(event) => {
                    if (event.target.value) goToDate(event.target.value)
                  }}
                  className="border-input bg-background h-10 w-full min-w-0 rounded-lg border px-3 py-2"
                />
              </label>
              <Button
                variant="outline"
                className="size-10 p-0"
                aria-label="Día siguiente"
                onPress={() => goToDate((current) => moveDays(current, 1))}
              >
                <CaretRightIcon aria-hidden="true" />
              </Button>
            </div>
          </div>
        </div>
      ) : null}
      {featuredVisit ? (
        <WorkerDayHighlight
          visit={featuredVisit}
          today={today}
          now={now}
          busy={Boolean(busyId)}
          error={visitError?.id === featuredVisit.id ? visitError.message : undefined}
          recordsLocation={session?.role === 'user'}
          onOpen={() => openVisit(featuredDay, featuredVisit.contract_id ?? null, featuredVisit.id)}
          onStart={
            canStartFeatured ? () => void changeStatus(featuredVisit, 'in_progress') : undefined
          }
          onReport={
            activeVisit && tenantId && userId
              ? (section) =>
                  resumeReport(
                    featuredDay,
                    featuredVisit.contract_id ?? null,
                    featuredVisit.id,
                    section,
                  )
              : undefined
          }
        />
      ) : null}
      {dayOpen && (!online || offlineDelivery) ? (
        <section
          className="border-border bg-muted/50 space-y-1 rounded-lg border px-3 py-2 text-sm"
          aria-label="Conexión y envíos"
        >
          {!online ? (
            <p>
              <strong>Sin conexión.</strong>{' '}
              {visits.data
                ? 'Mostrando la última agenda de esta pestaña.'
                : offlineDay
                  ? 'Mostrando la copia preparada de la jornada.'
                  : 'No hay una agenda disponible para este día.'}{' '}
              No se pueden iniciar visitas. Puedes guardar el cierre para sincronizarlo después.
            </p>
          ) : null}
          {offlineDelivery ? (
            <output className="block">
              {offlineDelivery.received > 0
                ? `${offlineDelivery.received} ${offlineDelivery.received === 1 ? 'parte recibido' : 'partes recibidos'} por la empresa. `
                : ''}
              {offlineDelivery.needsReview > 0
                ? 'Quedan partes pendientes. Ábrelos para revisar o volver a intentar el envío.'
                : ''}
            </output>
          ) : null}
        </section>
      ) : null}
      <WorkerPendingVisitCompletions
        describeVisit={(visitId) => {
          const visit = dayVisits.find((candidate) => candidate.id === visitId)
          return visit ? `${visit.client_name || visit.title} · ${visit.title}` : undefined
        }}
        pending={completionOutbox.pending}
        delivery={completionOutbox.delivery}
        online={online}
        onOpen={openPendingCompletion}
        onRetry={retryPendingCompletion}
        onDiscard={discardPendingCompletion}
      />
      {session?.role === 'user' && tenantId && userId ? (
        <WorkerAgendaChangeNotices
          key={`${tenantId}:${userId}`}
          tenantId={tenantId}
          userId={userId}
        />
      ) : null}
      {calendarOpen && tenantId && userId ? (
        <MyVisitsCalendar
          key={`${tenantId}:${userId}`}
          tenantId={tenantId}
          userId={userId}
          online={online}
          date={date}
          onDateChange={goToDate}
          onSelectDay={(nextDate) => {
            requestLeave(() => {
              selectDay(nextDate)
              setView('day')
            })
          }}
          onOpenVisit={openVisit}
        />
      ) : null}
      {tenantId && userId && view === 'history' ? (
        <WorkerClosedVisitHistory tenantId={tenantId} userId={userId} today={today} />
      ) : null}
      {tenantId && userId && view === 'evidence' ? (
        <>
          <WorkerPendingReports
            key={`${tenantId}:${userId}:reports`}
            dayVisits={dayVisits}
            online={online}
            queuedOnly
            tenantId={tenantId}
            today={today}
            userId={userId}
            onResume={resumeReport}
          />
          <WorkerPendingEvidence
            tenantId={tenantId}
            userId={userId}
            today={today}
            onOpen={resumeReport}
          />
        </>
      ) : null}
      <div hidden={!dayOpen} className="space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2">
          <h2 className="text-xl font-semibold tracking-tight">Visitas del día</h2>
          {dayVisits.length ? (
            <dl aria-label="Estado de las visitas" className="flex flex-wrap gap-1.5 text-xs">
              {dayStatusLabels.map(([status, label]) => {
                const count = dayStatusCounts.get(status)
                return count ? (
                  <div
                    key={status}
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 ${status === 'in_progress' ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground'}`}
                  >
                    <dt>{label}</dt>
                    <dd className="font-semibold tabular-nums">{count}</dd>
                  </div>
                ) : null
              })}
            </dl>
          ) : null}
        </div>
        {canReadArrivals && arrival.isError && openVisitIds.length > 0 && dayOpen ? (
          <div className="border-border flex flex-wrap items-center gap-2 rounded-lg border p-3 text-sm">
            <p role="alert">No se pudieron cargar las indicaciones de llegada.</p>
            <Button variant="outline" size="sm" onPress={() => void arrival.refetch()}>
              Reintentar indicaciones
            </Button>
          </div>
        ) : null}
        {protocols.isError && online && openVisitIds.length > 0 && dayOpen ? (
          <div className="border-border flex flex-wrap items-center gap-2 rounded-lg border p-3 text-sm">
            <p role="alert">No se pudieron consultar los protocolos de centro.</p>
            <Button
              variant="outline"
              size="sm"
              className="min-h-11"
              onPress={() => void protocols.refetch()}
            >
              Reintentar protocolos
            </Button>
          </div>
        ) : null}
        {visits.isPending && online && !offlineDay ? (
          <WorkerLoading label="Cargando visitas…" />
        ) : null}
        {!online && !visits.data && !offlineDay ? (
          <p className="text-muted-foreground text-sm">
            No se ha preparado este día. Conéctate para cargar sus visitas.
          </p>
        ) : null}
        {online && visits.isError ? (
          hasDayData ? (
            <div className="border-border flex flex-wrap items-center gap-2 rounded-lg border p-3 text-sm">
              <p role="alert">No se pudo actualizar la jornada. Se muestran las últimas visitas.</p>
              <Button variant="outline" size="sm" onPress={() => void visits.refetch()}>
                Reintentar
              </Button>
            </div>
          ) : (
            <WorkerState
              error
              title="No se pudo cargar tu jornada"
              description="Comprueba tu conexión y vuelve a intentarlo."
              onRetry={() => void visits.refetch()}
            />
          )
        ) : null}
        {hasDayData && dayVisits.length === 0 ? (
          <WorkerState
            compact
            title={online ? 'Tu agenda está despejada' : 'No hay visitas en la copia disponible'}
            description={
              online
                ? !featuredVisit &&
                  previewNext &&
                  futureVisits.isSuccess &&
                  !futureVisits.data.length
                  ? 'No tienes visitas asignadas para este día ni para los próximos 7 días.'
                  : 'No tienes visitas asignadas para este día.'
                : 'Conéctate para comprobar si se han asignado nuevas visitas.'
            }
            {...(online
              ? { actionLabel: 'Ver calendario', onAction: () => changeView('calendar') }
              : {})}
          />
        ) : null}
        {groupVisitsByContractDay(dayVisits).map((group) => {
          const cards = group.visits.map((visit) => (
            <article
              key={visit.id}
              id={visitAnchor(visit.id)}
              aria-label={visit.title}
              tabIndex={-1}
              className="focus-visible:outline-ring scroll-m-3 rounded-xl outline-offset-2"
            >
              <Card
                className={`worker-visit-card overflow-visible ${visit.status === 'in_progress' ? '!border-primary' : ''}`}
              >
                <CardHeader className="gap-2 pb-3">
                  {linkedVisit?.id === visit.id ? <p>Visita abierta desde tu calendario</p> : null}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <CardTitle>
                      <h3 className="wrap-break-word">{visit.title}</h3>
                    </CardTitle>
                    <WorkerVisitStatus status={visit.status} />
                  </div>
                  {pendingCompletionsByVisit.get(visit.id) ? (
                    <output className="text-warning text-sm">
                      {pendingCompletionsByVisit.get(visit.id)?.issue === 'review'
                        ? 'El cierre requiere revisión.'
                        : 'Cierre guardado, pendiente de sincronizar.'}
                    </output>
                  ) : null}
                </CardHeader>
                <CardContent className="space-y-3 text-sm">
                  <p className="flex flex-wrap items-center gap-1 font-medium tabular-nums">
                    <ClockIcon aria-hidden="true" />
                    {new Date(visit.scheduled_start_at).toLocaleTimeString('es-ES', {
                      timeZone: visit.timezone,
                      hour: '2-digit',
                      minute: '2-digit',
                    })}{' '}
                    –{' '}
                    {new Date(visit.scheduled_end_at).toLocaleTimeString('es-ES', {
                      timeZone: visit.timezone,
                      hour: '2-digit',
                      minute: '2-digit',
                    })}{' '}
                    <span className="text-muted-foreground font-normal"> · {visit.timezone}</span>
                  </p>
                  {visit.work_team_id ? (
                    <p className="text-muted-foreground">Visita de tu equipo</p>
                  ) : null}
                  <WorkerVisitArrival
                    key={visit.address}
                    title={visit.title}
                    locationName={visit.location_name}
                    clientName={visit.client_name}
                    address={visit.address}
                    shared={arrivalByVisit.get(visit.id)}
                  />
                  <WorkerCentreProtocol protocol={protocolByVisit.get(visit.id)} />
                  {visit.notes ? (
                    <section aria-label="Notas de la visita" className="space-y-1">
                      <h4 className="font-medium">Notas de la visita</h4>
                      <p className="wrap-break-word whitespace-pre-line">{visit.notes}</p>
                    </section>
                  ) : null}
                  {visit.work_order_id ? (
                    <section
                      aria-label="Tareas del servicio"
                      className="space-y-2 rounded-lg border p-3"
                    >
                      <h4 className="font-medium">Tareas del servicio</h4>
                      {tasks.isPending ? (
                        <p className="text-muted-foreground">Cargando tareas…</p>
                      ) : null}
                      {tasks.isError ? (
                        <div className="space-y-1">
                          <p role="alert" className="text-destructive">
                            No se pudieron cargar las tareas.
                          </p>
                          <Button size="sm" variant="outline" onPress={() => void tasks.refetch()}>
                            Volver a cargar tareas
                          </Button>
                        </div>
                      ) : null}
                      {tasks.isSuccess && !tasksByVisit.get(visit.id)?.length ? (
                        <p className="text-muted-foreground">
                          Este servicio no tiene tareas añadidas.
                        </p>
                      ) : null}
                      {tasksByVisit.get(visit.id)?.map((task) => (
                        <div key={task.id} className="border-t pt-2 first:border-0 first:pt-0">
                          <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                            <p className="font-medium">{task.title}</p>
                            <span aria-label={`Estado: ${taskStatusLabels[task.status]}`}>
                              {taskStatusLabels[task.status]}
                            </span>
                          </div>
                          <p className="text-muted-foreground">{task.phaseTitle}</p>
                          {task.notes ? <p className="whitespace-pre-line">{task.notes}</p> : null}
                          {task.checklist.length ? (
                            <ul className="mt-1 space-y-1 pl-4">
                              {task.checklist.map((item) => (
                                <li key={item.id} className="flex gap-2">
                                  <span aria-hidden="true">{item.done ? '✓' : '○'}</span>
                                  <span>
                                    <span className="sr-only">
                                      {item.done ? 'Hecha: ' : 'Pendiente: '}
                                    </span>
                                    {item.label}
                                  </span>
                                </li>
                              ))}
                            </ul>
                          ) : null}
                        </div>
                      ))}
                    </section>
                  ) : null}
                  {visitError?.id === visit.id ? (
                    <p
                      role="alert"
                      className="bg-destructive/10 text-destructive rounded-md px-3 py-2"
                    >
                      {visitError.message}
                    </p>
                  ) : null}
                  <div className="grid gap-2 sm:flex sm:flex-wrap">
                    {visit.status === 'scheduled' ? (
                      <Button
                        variant={
                          canStartFeatured && featuredVisit?.id === visit.id ? 'outline' : 'default'
                        }
                        className="min-h-11"
                        isDisabled={!online || Boolean(busyId)}
                        onPress={() => void changeStatus(visit, 'in_progress')}
                      >
                        {busyId === visit.id ? 'Iniciando…' : 'Iniciar visita'}
                      </Button>
                    ) : null}
                    {visits.isSuccess &&
                    dayOpen &&
                    tenantId &&
                    userId &&
                    !busyId &&
                    visitCanPrepareDelay(visit, now) ? (
                      <WorkerVisitDelayNotice
                        key={`${tenantId}:${userId}:${visit.id}:${visit.scheduled_start_at}`}
                        visit={{
                          status: visit.status,
                          scheduled_start_at: visit.scheduled_start_at,
                          timezone: visit.timezone,
                        }}
                        hasSharedContact={/^\+[1-9][0-9]{6,14}$/.test(
                          arrivalByVisit.get(visit.id)?.contact_phone ?? '',
                        )}
                      />
                    ) : null}
                    {visit.status === 'in_progress' && tenantId && userId ? (
                      <VisitReportCloseReview
                        visitId={visit.id}
                        tenantId={tenantId}
                        userId={userId}
                        disabled={Boolean(busyId) || pendingCompletionsByVisit.has(visit.id)}
                        completing={busyId === visit.id}
                        online={online}
                        onReview={(section) => openReport(visit.id, section)}
                        onConfirm={() => void changeStatus(visit, 'completed')}
                      />
                    ) : null}
                    <Button
                      variant="outline"
                      className="min-h-11"
                      aria-expanded={openReportId === visit.id}
                      {...(openReportId === visit.id
                        ? { 'aria-controls': reportAnchor(visit.id) }
                        : {})}
                      onPress={() => {
                        if (openReportId === visit.id) {
                          requestLeave(() => {
                            setOpenReportId(null)
                            setFocusTarget(null)
                          })
                        } else openReport(visit.id)
                      }}
                    >
                      <NotePencilIcon aria-hidden="true" />
                      {openReportId === visit.id
                        ? 'Ocultar parte'
                        : visit.status === 'completed'
                          ? 'Ver parte'
                          : 'Abrir parte'}
                    </Button>
                  </div>
                  {tenantId ? (
                    <WorkerPaperReport key={visit.id} tenantId={tenantId} visit={visit} />
                  ) : null}
                  {openReportId === visit.id && tenantId && session?.userId ? (
                    <section
                      id={reportAnchor(visit.id)}
                      aria-label={`Parte de ${visit.title}`}
                      tabIndex={-1}
                      className="focus-visible:outline-ring scroll-m-3 rounded-xl outline-offset-2"
                    >
                      <VisitReportEditor
                        key={`${session.userId}:${tenantId}:${visit.id}`}
                        visit={visit}
                        tenantId={tenantId}
                        userId={session.userId}
                        guardRef={reportGuard}
                        offlineBase={readyDay?.reports.get(visit.id)}
                        allowAutomaticQueue={Boolean(
                          stored?.autoSend &&
                          stored.date === date &&
                          stored.visits.some(({ id }) => id === visit.id),
                        )}
                      />
                    </section>
                  ) : null}
                </CardContent>
              </Card>
            </article>
          ))
          const contractId = group.visits[0]?.contract_id
          return contractId ? (
            <details
              key={group.id}
              open={
                selectedContractId === contractId ||
                (!linkedGroupDismissed && linkedVisit?.contract_id === contractId) ||
                undefined
              }
              onToggle={(event) => {
                if (!event.currentTarget.open && linkedVisit?.contract_id === contractId) {
                  setLinkedGroupDismissed(true)
                }
                if (!event.currentTarget.open && selectedContractId === contractId) {
                  setSelectedContractId(null)
                }
              }}
              className="rounded-lg border"
            >
              <summary className="cursor-pointer px-4 py-3 font-semibold">
                <span>{group.title}</span>{' '}
                <span className="text-muted-foreground text-sm font-normal">
                  · {group.visits.length} {group.visits.length === 1 ? 'trabajo' : 'trabajos'}
                </span>
                <span className="text-muted-foreground mt-1 block text-sm font-normal">
                  {group.visits[0].client_name}
                  {group.visits[0].location_name
                    ? ` · ${group.visits[0].location_name}`
                    : ''} ·{' '}
                  {group.start.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}
                  {' – '}
                  {group.end.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}
                </span>
              </summary>
              <div className="space-y-3 px-3 pb-3">{cards}</div>
            </details>
          ) : (
            cards
          )
        })}
        {visits.isSuccess && dayVisits.length > 0 && tenantId ? (
          <WorkerBatchPaperReports
            key={`${tenantId}:${date}`}
            tenantId={tenantId}
            visits={dayVisits}
            disabled={visits.isFetching}
          />
        ) : null}
        {!featuredVisit && previewNext && online && futureVisits.isError ? (
          <div className="border-border flex flex-wrap items-center gap-2 rounded-lg border p-3 text-sm">
            <p role="alert">No se pudo consultar la siguiente visita.</p>
            <Button size="sm" variant="outline" onPress={() => void futureVisits.refetch()}>
              Reintentar
            </Button>
          </div>
        ) : null}
        {tenantId && userId && dayOpen ? (
          <WorkerPendingReports
            dayVisits={dayVisits}
            online={online}
            tenantId={tenantId}
            today={today}
            userId={userId}
            onResume={resumeReport}
          />
        ) : null}
        {dayOpen && tenantId && userId && session?.role === 'user' ? (
          <VisitSwapsPanel
            key={`${tenantId}:${userId}`}
            tenantId={tenantId}
            userId={userId}
            office={false}
          />
        ) : null}
        <section
          aria-label="Jornada sin conexión"
          className="border-border bg-card/60 rounded-lg border"
        >
          <details className="group">
            <summary className="outline-ring flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-lg px-3 py-2 text-sm -outline-offset-2 focus-visible:outline-2 [&::-webkit-details-marker]:hidden">
              <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <DownloadSimpleIcon aria-hidden="true" className="text-muted-foreground size-4" />
                <span className="font-medium">Jornada sin conexión</span>
                {readyDay ? (
                  <span className="bg-primary/10 text-primary rounded-full px-2 py-0.5 text-xs font-medium">
                    Copia preparada
                  </span>
                ) : null}
              </span>
              <CaretDownIcon
                aria-hidden="true"
                className="text-muted-foreground size-4 shrink-0 group-open:rotate-180 motion-safe:transition-transform"
              />
            </summary>
            <div className="space-y-2 px-4 pb-4">
              <p className="text-muted-foreground text-sm">
                Prepara hasta 20 visitas abiertas y sus partes. Sin marcar «Guardar en este
                dispositivo», mantén Mi jornada abierta: la copia no se conserva al recargar ni al
                cerrar. Los borradores se guardan aparte.
              </p>
              <div className="space-y-2 text-sm">
                <label className="flex min-h-11 items-center gap-2">
                  <input
                    type="checkbox"
                    checked={retainCopy}
                    disabled={preparing}
                    onChange={(event) => {
                      setRetainCopy(event.target.checked)
                      if (!event.target.checked) removeWorkerOfflinePack()
                    }}
                  />
                  Guardar en este dispositivo de confianza
                </label>
                {retainCopy ? (
                  <div className="space-y-2 pl-5">
                    <p className="text-muted-foreground">
                      No lo actives en dispositivos compartidos. Guarda la última jornada durante un
                      máximo de 24 horas y requiere una sesión local vigente para reabrirla.
                    </p>
                    <label className="flex min-h-11 items-center gap-2">
                      <input
                        type="checkbox"
                        checked={autoSend}
                        disabled={preparing}
                        onChange={(event) => {
                          const value = event.target.checked
                          const saved =
                            tenantId && userId
                              ? updateWorkerOfflinePackOptions(userId, tenantId, {
                                  autoSend: value,
                                  notifyOnReceipt: value && notifyOnReceipt,
                                })
                              : false
                          if (!saved) {
                            setNotificationMessage(
                              'No se pudo guardar la preferencia en este dispositivo.',
                            )
                            return
                          }
                          setAutoSend(value)
                          if (!value) setNotifyOnReceipt(false)
                          setNotificationMessage(
                            'Preferencia guardada para este usuario y esta empresa.',
                          )
                        }}
                      />
                      Enviar los partes pendientes al volver, con Mi jornada abierta
                    </label>
                    {autoSend ? (
                      <Button
                        size="sm"
                        variant="outline"
                        className="min-h-11"
                        onPress={() => {
                          if (notifyOnReceipt) {
                            const saved =
                              tenantId && userId
                                ? updateWorkerOfflinePackOptions(userId, tenantId, {
                                    notifyOnReceipt: false,
                                  })
                                : false
                            if (!saved) {
                              setNotificationMessage(
                                'No se pudo guardar la preferencia en este dispositivo.',
                              )
                              return
                            }
                            setNotifyOnReceipt(false)
                            setNotificationMessage('Avisos desactivados en la aplicación.')
                            return
                          }
                          void requestWorkerNotificationPermission().then((granted) => {
                            const saved =
                              granted && tenantId && userId
                                ? updateWorkerOfflinePackOptions(userId, tenantId, {
                                    notifyOnReceipt: true,
                                  })
                                : !granted
                            setNotifyOnReceipt(granted && saved)
                            setNotificationMessage(
                              granted
                                ? saved
                                  ? 'Avisos activados para partes recibidos con la app abierta.'
                                  : 'No se pudo guardar la preferencia en este dispositivo.'
                                : 'No se permiten avisos del dispositivo. Verás el resultado aquí.',
                            )
                          })
                        }}
                      >
                        {notifyOnReceipt
                          ? 'Desactivar aviso de entrega'
                          : 'Activar aviso de entrega en el dispositivo'}
                      </Button>
                    ) : null}
                    {notificationMessage ? (
                      <output className="block">{notificationMessage}</output>
                    ) : null}
                  </div>
                ) : null}
              </div>
              {stored ? (
                <p className="text-muted-foreground text-sm">
                  Última copia: {new Date(stored.preparedAt).toLocaleString('es-ES')}
                </p>
              ) : null}
              {readyDay ? (
                <output className="text-sm">
                  Copia preparada · {readyDay.visits.length}{' '}
                  {readyDay.visits.length === 1 ? 'visita abierta' : 'visitas abiertas'}
                </output>
              ) : null}
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  className="min-h-11"
                  isDisabled={!online || preparing}
                  onPress={() => void prepareOfflineCopy()}
                >
                  {preparing
                    ? 'Preparando jornada…'
                    : readyDay
                      ? 'Actualizar copia sin conexión'
                      : 'Preparar jornada sin conexión'}
                </Button>
                {scopedPrepared ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    className="min-h-11"
                    isDisabled={preparing}
                    onPress={() => {
                      setPrepared(null)
                      removeWorkerOfflinePack()
                      setPrepareError('')
                    }}
                  >
                    Quitar copia preparada
                  </Button>
                ) : null}
              </div>
              {prepareError ? (
                <p role="alert" className="text-destructive text-sm">
                  {prepareError}
                </p>
              ) : null}
            </div>
          </details>
        </section>
        {session?.role === 'user' ? (
          <p className="worker-privacy">
            <MapPinIcon size={16} aria-hidden="true" /> Al iniciar una visita se guarda la hora y
            una ubicación puntual; no hay seguimiento continuo.
          </p>
        ) : null}
      </div>
    </div>
  )
}

import type { Session } from '@supabase/supabase-js'

import { getPreferredCompanyId } from '@/features/auth/infrastructure/active-company'
import { createBrowserSupabaseClient } from '@/shared/lib/supabase/client'

import type { VisitSummary } from './visit-actions'
import { validDraftVisitDay } from './visit-report-local-draft'
import type { OfflineReportBase, PreparedWorkerDay } from './worker-offline-day'

const storageKey = 'menoslios:worker-offline-pack:v1'
const changeEvent = 'menoslios:worker-offline-pack'
const maxAge = 24 * 60 * 60 * 1000
const maxBytes = 520_000
const maxVisits = 20

type WorkerOfflinePack = {
  version: 1
  tenantId: string
  userId: string
  preferredTenant: string | null
  date: string
  preparedAt: number
  autoSend: boolean
  notifyOnReceipt: boolean
  visits: VisitSummary[]
  reports: [string, OfflineReportBase][]
}

function changed() {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(changeEvent))
}

export function listenForWorkerPackChange(listener: () => void) {
  function onStorage(event: StorageEvent) {
    if (event.key === storageKey || event.key === null) listener()
  }
  window.addEventListener('storage', onStorage)
  window.addEventListener(changeEvent, listener)
  return () => {
    window.removeEventListener('storage', onStorage)
    window.removeEventListener(changeEvent, listener)
  }
}

export function removeWorkerOfflinePack() {
  try {
    if (localStorage.getItem(storageKey) !== null) {
      localStorage.removeItem(storageKey)
      changed()
    }
  } catch {
    // Browser storage may be disabled; never recover data on access failure.
  }
}

export function readWorkerOfflinePack(now = Date.now()): WorkerOfflinePack | null {
  try {
    const raw = localStorage.getItem(storageKey)
    if (!raw) return null
    const pack = (raw.length <= maxBytes ? JSON.parse(raw) : null) as WorkerOfflinePack | null
    if (
      !pack ||
      pack.version !== 1 ||
      typeof pack.userId !== 'string' ||
      typeof pack.tenantId !== 'string' ||
      (pack.preferredTenant !== null && pack.preferredTenant !== pack.tenantId) ||
      !validDraftVisitDay(pack.date) ||
      !Number.isSafeInteger(pack.preparedAt) ||
      pack.preparedAt > now ||
      now - pack.preparedAt >= maxAge ||
      typeof pack.autoSend !== 'boolean' ||
      typeof pack.notifyOnReceipt !== 'boolean' ||
      !Array.isArray(pack.visits) ||
      pack.visits.length > maxVisits ||
      !Array.isArray(pack.reports) ||
      pack.reports.length !== pack.visits.length
    ) {
      removeWorkerOfflinePack()
      return null
    }
    const identifiers = new Set<string>()
    for (const visit of pack.visits) {
      if (
        !visit ||
        typeof visit.id !== 'string' ||
        identifiers.has(visit.id) ||
        typeof visit.title !== 'string' ||
        typeof visit.scheduled_start_at !== 'string' ||
        typeof visit.scheduled_end_at !== 'string' ||
        typeof visit.timezone !== 'string' ||
        (visit.status !== 'scheduled' && visit.status !== 'in_progress') ||
        visit.client_name ||
        visit.location_name ||
        visit.address ||
        visit.notes
      )
        return null
      identifiers.add(visit.id)
    }
    for (const entry of pack.reports) {
      if (!Array.isArray(entry) || entry.length !== 2 || !identifiers.delete(entry[0])) return null
      const base = entry[1]
      if (!base || !Number.isSafeInteger(base.revision) || base.revision < 0) return null
      const data = base.data
      if (data === null) continue
      if (
        !data ||
        typeof data.notes !== 'string' ||
        data.notes.length > 4000 ||
        (data.recommendations !== undefined &&
          (typeof data.recommendations !== 'string' || data.recommendations.length > 2000)) ||
        (data.next_actions !== undefined &&
          (typeof data.next_actions !== 'string' || data.next_actions.length > 2000)) ||
        !Array.isArray(data.checklist) ||
        data.checklist.length > 50 ||
        data.checklist.some(
          ({ id, label, done }) =>
            typeof id !== 'string' || typeof label !== 'string' || typeof done !== 'boolean',
        )
      )
        return null
    }
    return pack
  } catch {
    removeWorkerOfflinePack()
    return null
  }
}

function matching(pack: WorkerOfflinePack, session: Session) {
  return (
    pack.userId === session.user.id && pack.preferredTenant === getPreferredCompanyId(session.user)
  )
}

export function purgeWorkerOfflinePackForSession(session: Session | null) {
  const pack = readWorkerOfflinePack()
  if (pack && (!session || !matching(pack, session))) removeWorkerOfflinePack()
}

export async function readWorkerOfflinePackForSdk() {
  const pack = readWorkerOfflinePack()
  if (!pack) return null
  const { data, error } = await createBrowserSupabaseClient().auth.getSession()
  const session = data.session
  if (error || !session || !session.expires_at || session.expires_at * 1000 <= Date.now())
    return null
  if (!matching(pack, session)) {
    removeWorkerOfflinePack()
    return null
  }
  return pack
}

export async function saveWorkerOfflinePack(
  day: PreparedWorkerDay,
  { tenantId, userId, onlyCompany }: { tenantId: string; userId: string; onlyCompany: boolean },
  { autoSend, notifyOnReceipt }: { autoSend: boolean; notifyOnReceipt: boolean },
) {
  const { data, error } = await createBrowserSupabaseClient().auth.getSession()
  const session = data.session
  const preferredTenant = session ? getPreferredCompanyId(session.user) : null
  if (
    error ||
    !session ||
    session.user.id !== userId ||
    !session.expires_at ||
    session.expires_at * 1000 <= Date.now() ||
    (preferredTenant !== tenantId && !(onlyCompany && preferredTenant === null)) ||
    day.scope !== `${tenantId}:${userId}`
  )
    throw new Error('Selecciona la empresa con conexión antes de guardar la copia.')

  const pack: WorkerOfflinePack = {
    version: 1,
    tenantId,
    userId,
    preferredTenant,
    preparedAt: Date.now(),
    date: day.date,
    autoSend,
    notifyOnReceipt,
    visits: day.visits,
    reports: [...day.reports],
  }
  const serialized = JSON.stringify(pack)
  if (serialized.length > maxBytes)
    throw new Error('La copia supera el espacio previsto para una jornada.')
  localStorage.setItem(storageKey, serialized)
  const saved = readWorkerOfflinePack()
  if (!saved) {
    removeWorkerOfflinePack()
    throw new Error('No se pudo comprobar la copia guardada en este dispositivo.')
  }
  changed()
  return saved
}

export function preparedDayFromPack(pack: WorkerOfflinePack): PreparedWorkerDay {
  return {
    scope: `${pack.tenantId}:${pack.userId}`,
    date: pack.date,
    visits: pack.visits,
    reports: new Map(pack.reports),
  }
}

export async function requestWorkerNotificationPermission() {
  if (typeof Notification === 'undefined' || !('serviceWorker' in navigator)) return false
  try {
    return (await Notification.requestPermission()) === 'granted'
  } catch {
    return false
  }
}

export async function notifyWorkerReceipt(active: () => boolean) {
  if (!active() || typeof Notification === 'undefined' || Notification.permission !== 'granted')
    return
  try {
    const registration = await navigator.serviceWorker.getRegistration()
    if (!active()) return
    await registration?.showNotification('Menos Líos', {
      body: 'La empresa ha recibido un parte pendiente.',
      tag: 'menoslios-visit-report-received',
    })
  } catch {
    // Optional OS alerts cannot change the delivery or receipt state.
  }
}

export function updateWorkerOfflinePackOptions(
  userId: string,
  tenantId: string,
  options: { autoSend?: boolean; notifyOnReceipt?: boolean },
) {
  const pack = readWorkerOfflinePack()
  if (!pack || pack.userId !== userId || pack.tenantId !== tenantId) return
  try {
    const autoSend = options.autoSend ?? pack.autoSend
    const notifyOnReceipt = autoSend && (options.notifyOnReceipt ?? pack.notifyOnReceipt)
    localStorage.setItem(storageKey, JSON.stringify({ ...pack, autoSend, notifyOnReceipt }))
    changed()
  } catch {
    // If an updated preference cannot be made durable, stop using the copy.
    removeWorkerOfflinePack()
  }
}

export function purgeWorkerOfflinePackForVerifiedScope(
  scope: { userId: string; tenantId: string | null } | null,
) {
  const pack = readWorkerOfflinePack()
  if (pack && (!scope || pack.userId !== scope.userId || pack.tenantId !== scope.tenantId))
    removeWorkerOfflinePack()
}

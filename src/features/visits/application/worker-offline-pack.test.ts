import type { Session } from '@supabase/supabase-js'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { PreparedWorkerDay } from './worker-offline-day'
import {
  purgeWorkerOfflinePackForSession,
  purgeWorkerOfflinePackForVerifiedScope,
  readWorkerOfflinePack,
  readWorkerOfflinePackOptions,
  readWorkerOfflinePackForSdk,
  removeWorkerOfflinePack,
  saveWorkerOfflinePack,
  updateWorkerOfflinePackOptions,
} from './worker-offline-pack'

const mock = vi.hoisted(() => ({ getSession: vi.fn() }))
vi.mock('@/shared/lib/supabase/client', () => ({
  createBrowserSupabaseClient: () => ({ auth: { getSession: mock.getSession } }),
}))

const fixture: PreparedWorkerDay = {
  scope: 'a:u',
  date: '2026-11-29',
  visits: [
    {
      id: 'visit',
      title: 'Visita ficticia',
      client_name: '',
      address: '',
      location_name: '',
      notes: '',
      timezone: 'Europe/Madrid',
      status: 'scheduled',
      priority: 'normal',
      scheduled_start_at: '2026-11-29T10:00Z',
      scheduled_end_at: '2026-11-29T11:00Z',
      updated_at: '2026-11-29T09:00Z',
    },
  ],
  reports: new Map([['visit', { revision: 1, data: { notes: 'Nota previa', checklist: [] } }]]),
}
const scope = { tenantId: 'a', userId: 'u', onlyCompany: false }
const options = { autoSend: true, notifyOnReceipt: true }

function session(
  user = 'u',
  company: string | null = 'a',
  expires_at = Math.floor(Date.now() / 1000) + 4000,
) {
  return {
    expires_at,
    access_token: 'SESSION_TOKEN_NEVER_STORE',
    refresh_token: 'REFRESH_TOKEN_NEVER_STORE',
    user: { id: user, user_metadata: company ? { active_company_id: company } : {} },
  } as Session
}

describe('prepared offline device copy', () => {
  const store = new Map<string, string>()
  beforeEach(() => {
    store.clear()
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
      removeItem: (key: string) => store.delete(key),
    })
    mock.getSession.mockResolvedValue({ data: { session: session() }, error: null })
  })
  afterEach(() => vi.unstubAllGlobals())

  it('stores only the prepared projection, its timestamp and explicit preferences', async () => {
    await saveWorkerOfflinePack(fixture, scope, options)
    expect(store.size).toBe(1)
    const raw = [...store.values()][0] ?? ''
    expect(raw).not.toMatch(/SESSION_TOKEN|REFRESH_TOKEN/)
    expect(await readWorkerOfflinePackForSdk()).toMatchObject({
      userId: 'u',
      tenantId: 'a',
      autoSend: true,
      notifyOnReceipt: true,
      date: fixture.date,
      preparedAt: expect.any(Number),
    })
  })

  it('persists delivery preferences before preparing a day and isolates them by user and company', () => {
    expect(
      updateWorkerOfflinePackOptions('u', 'a', { autoSend: true, notifyOnReceipt: true }),
    ).toBe(true)
    expect(readWorkerOfflinePackOptions('u', 'a')).toEqual({
      autoSend: true,
      notifyOnReceipt: true,
    })
    expect(readWorkerOfflinePack()).toBeNull()
    expect(readWorkerOfflinePackOptions('another-user', 'a')).toBeNull()
    expect(readWorkerOfflinePackOptions('u', 'another-company')).toBeNull()

    expect(updateWorkerOfflinePackOptions('u', 'another-company', { autoSend: false })).toBe(true)
    expect(readWorkerOfflinePackOptions('u', 'a')).toEqual({
      autoSend: true,
      notifyOnReceipt: true,
    })
  })

  it('does not open a copy for an expired, signed-out or changed company/session', async () => {
    await saveWorkerOfflinePack(fixture, scope, options)
    mock.getSession.mockResolvedValue({ data: { session: session('u', 'a', 10) }, error: null })
    expect(await readWorkerOfflinePackForSdk()).toBeNull()
    mock.getSession.mockResolvedValue({ data: { session: session('another') }, error: null })
    expect(await readWorkerOfflinePackForSdk()).toBeNull()
    expect(readWorkerOfflinePack()).toBeNull()

    mock.getSession.mockResolvedValue({ data: { session: session() }, error: null })
    await saveWorkerOfflinePack(fixture, scope, options)
    purgeWorkerOfflinePackForSession(session('u', 'another'))
    expect(readWorkerOfflinePack()).toBeNull()
    await saveWorkerOfflinePack(fixture, scope, options)
    purgeWorkerOfflinePackForSession(null)
    expect(readWorkerOfflinePack()).toBeNull()
  })

  it('removes expired copies and permits a missing preference only when online saw one company', async () => {
    mock.getSession.mockResolvedValue({ data: { session: session('u', null) }, error: null })
    await expect(saveWorkerOfflinePack(fixture, scope, options)).rejects.toThrow('empresa')
    const saved = await saveWorkerOfflinePack(fixture, { ...scope, onlyCompany: true }, options)
    expect(readWorkerOfflinePack(saved.preparedAt + 24 * 3600 * 1000)).toBeNull()
    expect(store.size).toBe(0)
  })

  it('never lets an outstanding notification prompt turn auto-send back on', async () => {
    await saveWorkerOfflinePack(fixture, scope, options)
    updateWorkerOfflinePackOptions('u', 'a', { autoSend: false })
    updateWorkerOfflinePackOptions('u', 'a', { notifyOnReceipt: true })
    expect(readWorkerOfflinePack()).toMatchObject({ autoSend: false, notifyOnReceipt: false })
    purgeWorkerOfflinePackForVerifiedScope({ userId: 'u', tenantId: 'other' })
    expect(readWorkerOfflinePack()).toBeNull()
    await saveWorkerOfflinePack(fixture, scope, options)
    removeWorkerOfflinePack()
    expect(readWorkerOfflinePack()).toBeNull()
  })
})

import type * as React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { VisitSummary } from '../application/visit-actions'
import type { listVisitReportLocalDrafts } from '../application/visit-report-local-draft'
import { WorkerPendingReports } from './worker-pending-reports'

const mocks = vi.hoisted(() => ({
  drafts: [] as ReturnType<typeof listVisitReportLocalDrafts>,
  queryEnabled: true,
  actions: new Map<string, () => void>(),
}))

vi.mock('react', async (load) => ({
  ...(await load<typeof React>()),
  useSyncExternalStore: () => JSON.stringify(mocks.drafts),
}))
vi.mock('@doscientos/ui', () => ({
  Button: ({
    children,
    'aria-label': label,
    onPress,
  }: {
    children: React.ReactNode
    'aria-label'?: string
    onPress: () => void
  }) => {
    if (label) mocks.actions.set(label, onPress)
    return <button aria-label={label}>{children}</button>
  },
}))
vi.mock('@tanstack/react-query', () => ({
  useQuery: (options: { enabled: boolean }) => {
    mocks.queryEnabled = options.enabled
    return {}
  },
}))
vi.mock('../application/visit-actions', () => ({ listMyVisits: vi.fn() }))

const visit: VisitSummary = {
  id: 'mock-visit',
  title: 'Visita ficticia',
  client_name: 'Cliente ficticio',
  location_name: 'Centro ficticio',
  address: '',
  timezone: 'Europe/Madrid',
  scheduled_start_at: '2026-11-28T07:30:00Z',
  scheduled_end_at: '2026-11-28T08:30:00Z',
  status: 'scheduled',
  priority: 'normal',
  notes: '',
  updated_at: '2026-11-28T07:30:00Z',
}

describe('Bandeja de partes pendientes', () => {
  beforeEach(() => {
    mocks.drafts = []
    mocks.actions.clear()
    mocks.queryEnabled = true
  })

  it('conserva los partes en espera aun sin información de su visita', () => {
    mocks.drafts = [{ visitId: 'unsynced', day: '2026-11-28', delivery: 'queued' }]
    const onResume = vi.fn()
    const html = renderToStaticMarkup(
      <WorkerPendingReports
        dayVisits={[]}
        tenantId="tenant"
        userId="worker"
        today="2026-11-28"
        online={false}
        queuedOnly
        onResume={onResume}
      />,
    )
    expect(html).toContain('Partes por enviar')
    expect(html).toContain('Esperando conexión')
    expect(html).not.toContain('Buscando partes de otros días')
    expect(mocks.queryEnabled).toBe(false)
    expect(onResume).not.toHaveBeenCalled()
  })

  it('distingue la revisión y abre el editor sin reenviar al pulsar', () => {
    mocks.drafts = [
      { visitId: 'non-queued', day: '2026-11-28' },
      { visitId: visit.id, day: '2026-11-28', delivery: 'queued', deliveryIssue: 'review' },
    ]
    const onResume = vi.fn()
    const html = renderToStaticMarkup(
      <WorkerPendingReports
        dayVisits={[visit]}
        tenantId="tenant"
        userId="worker"
        today="2026-11-28"
        online
        queuedOnly
        onResume={onResume}
      />,
    )
    expect(html).toContain('Requiere revisión')
    expect(html).toContain('1 parte local')
    expect(mocks.queryEnabled).toBe(false)
    expect(onResume).not.toHaveBeenCalled()
    mocks.actions.get('Revisar parte de Visita ficticia')?.()
    expect(onResume).toHaveBeenCalledExactlyOnceWith('2026-11-28', null, visit.id)
  })
})

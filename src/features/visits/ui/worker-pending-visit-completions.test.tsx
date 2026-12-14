import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

vi.mock('@doscientos/ui', () => ({
  Button: ({ children }: { children: ReactNode }) => <button>{children}</button>,
}))

import { WorkerPendingVisitCompletions } from './worker-pending-visit-completions'

const item = {
  userId: 'worker',
  tenantId: 'company',
  visitId: 'visit',
  visitDay: '2026-11-29',
  expectedUpdatedAt: '2026-11-29T09:00:00Z',
  operationId: 'operation',
  queuedAt: 1,
}
const handlers = { onOpen: vi.fn(), onRetry: vi.fn(), onDiscard: vi.fn() }

describe('pending worker visit completions', () => {
  it('explains that an offline close is saved locally, not yet completed', () => {
    const html = renderToStaticMarkup(
      <WorkerPendingVisitCompletions
        pending={[item]}
        delivery={null}
        online={false}
        {...handlers}
      />,
    )

    expect(html).toContain('Finalizaciones de visitas')
    expect(html).toContain('Guardada en este dispositivo')
    expect(html).toContain('no aparecerá completada hasta sincronizar')
    expect(html).toContain('Abrir visita')
  })

  it('names each pending close so two visits of the same day can be told apart', () => {
    const html = renderToStaticMarkup(
      <WorkerPendingVisitCompletions
        pending={[item, { ...item, visitId: 'other' }]}
        delivery={null}
        online
        describeVisit={(id) => (id === 'visit' ? 'Centro Norte · Revisión' : undefined)}
        {...handlers}
      />,
    )

    expect(html).toContain('Centro Norte · Revisión')
    expect(html).toContain('Visita pendiente de cierre')
  })

  it('stops a conflicting close for review and gives an explicit discard action', () => {
    const html = renderToStaticMarkup(
      <WorkerPendingVisitCompletions
        pending={[{ ...item, issue: 'review' }]}
        delivery={null}
        online
        {...handlers}
      />,
    )

    expect(html).toContain('no se cerrará automáticamente')
    expect(html).toContain('Quitar cierre pendiente y revisar')
    expect(html).not.toContain('Reintentar cierre')
  })

  it('confirms successful delivery when there are no remaining queued closes', () => {
    const html = renderToStaticMarkup(
      <WorkerPendingVisitCompletions
        pending={[]}
        delivery={{ completed: 2, waiting: 0, needsReview: 0 }}
        online
        {...handlers}
      />,
    )

    expect(html).toContain('2 visitas completadas al sincronizar')
  })
})

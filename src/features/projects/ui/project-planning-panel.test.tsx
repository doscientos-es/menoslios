import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { ProjectOverview } from '../application/project-actions'
import { ProjectPlanningPanel } from './project-planning-panel'

const mocks = vi.hoisted(() => ({ workOrderQuery: vi.fn(), useQuery: vi.fn() }))

vi.mock('@tanstack/react-query', () => ({
  useQuery: mocks.useQuery,
  useQueryClient: vi.fn(),
}))
vi.mock('@/features/work-orders', () => ({
  refreshWorkPlanningQueries: vi.fn(),
  workOrderQuery: mocks.workOrderQuery,
  WorkPlanForm: ({ tenantId, order }: { tenantId: string; order: { id: string } }) => (
    <form data-tenant={tenantId} data-work={order.id}>
      Fechas previstas
    </form>
  ),
}))
vi.mock('@/shared/ui/page-states', () => ({
  EmptyPanel: ({ title }: { title: ReactNode }) => <p>{title}</p>,
}))

const project = {
  tenantId: 'tenant-fixture',
  destination: 'work',
  estimateId: 'estimate-fixture',
  workOrderId: 'work-fixture',
  contractId: null,
  plannedStartAt: '2026-12-15T00:00:00Z',
  plannedEndAt: null,
  contractStartsOn: null,
  contractEndsOn: null,
} as ProjectOverview

describe('ProjectPlanningPanel', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.useQuery.mockReturnValue({
      isPending: false,
      isError: false,
      data: { id: 'work-fixture', updated_at: 'revision-fixture' },
    })
  })

  it('renders the existing direct editor for only the linked order', () => {
    const html = renderToStaticMarkup(<ProjectPlanningPanel project={project} canEdit />)
    expect(mocks.workOrderQuery).toHaveBeenCalledWith('tenant-fixture', 'work-fixture')
    expect(html).toContain('<form data-tenant="tenant-fixture" data-work="work-fixture">')
    expect(html).not.toContain('Calendario')
  })

  it('keeps read-only work dates visible without loading the editor', () => {
    const html = renderToStaticMarkup(<ProjectPlanningPanel project={project} canEdit={false} />)
    expect(mocks.workOrderQuery).not.toHaveBeenCalled()
    expect(html).toContain('Fechas previstas')
    expect(html).toContain('15 dic 2026')
    expect(html).not.toContain('<form')
  })

  it('does not open a work editor for a contract-only project', () => {
    const html = renderToStaticMarkup(
      <ProjectPlanningPanel
        project={{
          ...project,
          destination: 'contract',
          workOrderId: null,
          contractId: 'contract-fixture',
        }}
        canEdit
      />,
    )
    expect(mocks.workOrderQuery).not.toHaveBeenCalled()
    expect(html).toContain('Gestiona las fechas desde el contrato.')
  })
})

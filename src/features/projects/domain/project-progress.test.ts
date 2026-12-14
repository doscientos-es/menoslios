import { describe, expect, it } from 'vitest'

import type { EstimateLine } from '@/shared/domain/types'

import {
  projectProgressPercent,
  projectStatusFromDestination,
  projectStatusPresentation,
} from './project-progress'

const line = (id: string, amount: number): EstimateLine => ({
  id,
  catalogItemId: null,
  description: id,
  kind: 'labor',
  unit: 'ud',
  quantity: 1,
  unitPriceCents: amount,
  discountPercent: 0,
})

describe('project progress', () => {
  it('weights the total by accepted net line amounts', () => {
    expect(
      projectProgressPercent(
        [line('large', 300), line('small', 100)],
        [
          { estimateLineId: 'large', progressPercent: 50 },
          { estimateLineId: 'small', progressPercent: 0 },
        ],
      ),
    ).toBe(37.5)
  })

  it('uses equal weights when every accepted line has no amount', () => {
    expect(
      projectProgressPercent(
        [line('first', 0), line('second', 0)],
        [{ estimateLineId: 'first', progressPercent: 20 }],
      ),
    ).toBe(10)
  })

  it('does not show a finite completion rate for an empty scope', () => {
    expect(projectProgressPercent([], [])).toBeNull()
  })

  it('maps recurring contracts to operational status without a completion percentage', () => {
    expect(
      projectStatusFromDestination({ destination: 'contract', contractStatus: 'active' }),
    ).toBe('in_progress')
  })
})

describe('projectStatusPresentation', () => {
  const planned = {
    workOrderId: 'work-fixture',
    plannedStartAt: '2026-12-15T00:00:00Z',
  }

  it.each(['2026-12-15T00:00:00Z', '2026-12-15T10:00:00Z'])(
    'separates saved dates (%s) from the work lifecycle and team assignment',
    (plannedStartAt) => {
      expect(projectStatusPresentation({ status: 'pending', ...planned, plannedStartAt })).toEqual({
        status: 'planned',
        label: 'Fechas previstas',
      })
    },
  )

  it('keeps unscheduled, unlinked, active and ended states intact', () => {
    expect(
      projectStatusPresentation({ status: 'pending', ...planned, plannedStartAt: null }),
    ).toEqual({ status: 'pending', label: 'Pendiente de planificación' })
    expect(
      projectStatusPresentation({ status: 'pending', ...planned, workOrderId: null }).status,
    ).toBe('pending')
    expect(projectStatusPresentation({ status: 'in_progress', ...planned }).status).toBe(
      'in_progress',
    )
    expect(projectStatusPresentation({ status: 'completed', ...planned }).status).toBe('completed')
    expect(projectStatusPresentation({ status: 'canceled', ...planned }).status).toBe('canceled')
  })
})

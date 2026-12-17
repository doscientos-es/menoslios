import { describe, expect, it } from 'vitest'

import { projectPlanningScope } from './project-planning'

describe('projectPlanningScope', () => {
  const ids = { workOrderId: 'work-fixture', contractId: 'contract-fixture' }

  it('only picks the linked ID for the actual destination', () => {
    expect(projectPlanningScope({ ...ids, destination: 'work' })).toEqual({
      kind: 'work',
      id: ids.workOrderId,
    })
    expect(projectPlanningScope({ ...ids, destination: 'contract' })).toEqual({
      kind: 'contract',
      id: ids.contractId,
    })
    expect(projectPlanningScope({ ...ids, destination: null })).toBeNull()
    expect(projectPlanningScope({ ...ids, destination: 'work', workOrderId: null })).toBeNull()
  })
})

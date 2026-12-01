import { describe, expect, it } from 'vitest'

import { classifyWorkBilling } from './work-billing-queue'

const fixture = {
  clientId: 'client',
  originEstimateId: 'budget',
  origin: { id: 'budget', client_id: 'client', status: 'accepted', conversion_destination: 'work' },
  agreedTotal: 14999,
  milestones: [
    { id: 'finish', label: 'Final', percent: 60, position: 2 },
    { id: 'deposit', label: 'Anticipo', percent: 40, position: 1 },
  ],
  extras: [
    { id: 'extra', description: 'Bomba', status: 'approved', price_cents: 500, vat_rate: 21 },
  ],
  approvedExtraIds: new Set(['extra']),
  milestoneDrafts: new Map([['finish', { id: 'draft', total_cents: 8999 }]]),
  extraDrafts: new Map(),
  billedMilestones: new Set(['deposit']),
  billedExtras: new Set<string>(),
  hasUnallocatedInvoice: false,
} satisfies Parameters<typeof classifyWorkBilling>[0]

describe('evidencia de facturación por trabajo', () => {
  it('excludes the billed deposit and reports the exact existing draft and approved extra', () => {
    expect(classifyWorkBilling(fixture)).toEqual([
      {
        key: 'finish',
        label: 'Final',
        action: { kind: 'review', source: 'milestone', draftId: 'draft', totalCents: 8999 },
      },
      {
        key: 'extra',
        label: 'Bomba',
        action: { kind: 'prepare', target: { source: 'work_extra', extraId: 'extra' } },
      },
    ])
  })

  it('does not turn a non-allocated invoice or the absence of an approved extra into another invoice', () => {
    const result = classifyWorkBilling({
      ...fixture,
      hasUnallocatedInvoice: true,
      approvedExtraIds: new Set(),
    })
    expect(result).toHaveLength(2)
    expect(result[0]?.action).toMatchObject({
      kind: 'blocked',
      reason: expect.stringContaining('sin hito'),
    })
    expect(result[1]?.action).toMatchObject({
      kind: 'blocked',
      reason: expect.stringContaining('aprobación'),
    })
  })

  it('proposes a new milestone draft only when its agreed amount is available', () => {
    const noDraft = { ...fixture, extras: [], milestoneDrafts: new Map() }
    expect(classifyWorkBilling(noDraft)[0]?.action).toEqual({
      kind: 'prepare',
      target: { source: 'milestone', estimateId: 'budget', milestoneId: 'finish' },
    })
    expect(classifyWorkBilling({ ...noDraft, agreedTotal: undefined })[0]?.action).toMatchObject({
      kind: 'blocked',
    })
    expect(classifyWorkBilling({ ...noDraft, agreedTotal: 1 })).toHaveLength(1)
    expect(classifyWorkBilling({ ...noDraft, agreedTotal: 0 })[0]?.action).toMatchObject({
      kind: 'blocked',
    })
  })

  it('does not open a different client’s draft, even if its ID is present', () => {
    expect(classifyWorkBilling({ ...fixture, clientId: 'different', extras: [] })).toEqual([
      {
        key: 'work',
        label: 'Trabajo',
        action: {
          kind: 'blocked',
          reason: 'No se pudo verificar el presupuesto y el cliente de origen.',
        },
      },
    ])
  })

  it('has no suggestion when each linked billable concept is covered', () => {
    expect(
      classifyWorkBilling({
        ...fixture,
        billedMilestones: new Set(['deposit', 'finish']),
        billedExtras: new Set(['extra']),
      }),
    ).toEqual([])
  })

  it('marks a manual job as needing an agreed base amount without inventing a report requirement', () => {
    expect(
      classifyWorkBilling({
        ...fixture,
        originEstimateId: null,
        extras: [],
      })[0]?.action,
    ).toMatchObject({ kind: 'blocked', reason: expect.stringContaining('importe acordado') })
  })
})

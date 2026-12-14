import { describe, expect, it } from 'vitest'

import {
  classifyWorkBilling,
  orderWorkBilling,
  publishedEstimateLineItems,
  summarizeWorkBilling,
  summarizeWorkFieldEntries,
  type WorkBillingItem,
} from './work-billing-queue'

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

describe('evidencia del cierre para facturación', () => {
  it('uses accepted estimate lines and keeps malformed or unavailable snapshots explicit', () => {
    expect(
      publishedEstimateLineItems({
        estimate: {
          estimate_lines: [
            { description: '  Cambio de bomba ', quantity: '1.5', unit: 'ud' },
            { description: '', quantity: 2, unit: 'ud' },
          ],
        },
      }),
    ).toEqual([{ description: 'Cambio de bomba', quantity: 1.5, unit: 'ud' }])
    expect(publishedEstimateLineItems({ estimate: {} })).toBeNull()
  })

  it('replaces corrected entries, totals labor and groups material quantities without prices', () => {
    expect(
      summarizeWorkFieldEntries([
        {
          id: 'old',
          kind: 'labor',
          description: 'Ajuste',
          quantity: 60,
          unit: 'min',
          supersedes_id: null,
          office_review_requested: false,
        },
        {
          id: 'new',
          kind: 'labor',
          description: 'Ajuste',
          quantity: 45,
          unit: 'min',
          supersedes_id: 'old',
          office_review_requested: false,
        },
        {
          id: 'material-1',
          kind: 'material',
          description: 'Junta',
          quantity: 2,
          unit: 'ud',
          supersedes_id: null,
          office_review_requested: true,
        },
        {
          id: 'material-2',
          kind: 'spare',
          description: 'junta',
          quantity: 1,
          unit: 'UD',
          supersedes_id: null,
          office_review_requested: false,
        },
      ]),
    ).toEqual({
      laborMinutes: 45,
      materialsPendingReview: 1,
      materials: [{ description: 'Junta', quantity: 3, unit: 'ud' }],
    })
  })
})

describe('cola global de facturación', () => {
  const prepare: WorkBillingItem = {
    key: 'p',
    label: 'Hito',
    action: { kind: 'prepare', target: { source: 'milestone', estimateId: 'e', milestoneId: 'm' } },
  }
  const review: WorkBillingItem = {
    key: 'r',
    label: 'Hito',
    action: { kind: 'review', draftId: 'd', totalCents: 100, source: 'milestone' },
  }
  const blocked: WorkBillingItem = {
    key: 'b',
    label: 'Hito',
    action: { kind: 'blocked', reason: 'Falta el importe' },
  }
  const works = [
    { id: 'reciente-listo', completedAt: '2026-12-10', items: [prepare] },
    { id: 'antiguo-bloqueado', completedAt: '2026-01-05', items: [blocked] },
    { id: 'antiguo-listo', completedAt: '2026-02-01', items: [prepare, blocked] },
    { id: 'borrador', completedAt: '2026-03-01', items: [review] },
  ]

  it('puts what can be billed first and the longest wait first inside each group', () => {
    expect(orderWorkBilling(works, 'prioridad').map(({ id }) => id)).toEqual([
      'antiguo-listo',
      'reciente-listo',
      'borrador',
      'antiguo-bloqueado',
    ])
    expect(orderWorkBilling(works, 'recientes').map(({ id }) => id)).toEqual(
      works.map(({ id }) => id),
    )
  })

  it('counts the whole analysed queue, not only the visible page', () => {
    expect(summarizeWorkBilling(works, { analysed: 200, truncated: true })).toEqual({
      total: 4,
      ready: 2,
      inReview: 1,
      blocked: 1,
      oldestActionableAt: '2026-02-01',
      analysed: 200,
      truncated: true,
    })
  })
})

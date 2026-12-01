import { describe, expect, it } from 'vitest'

import { workProfitability, type WorkProfitabilitySummary } from './work-profitability'

const summary: WorkProfitabilitySummary = {
  actualCostCents: 7_000,
  activeCostCount: 1,
  approvedExtraSaleCents: 2_000,
  billedNetCents: 10_000,
  billedGrossCents: 12_100,
  collectedGrossCents: 6_050,
  invoiceCount: 1,
  costRevision: 1,
  costsReviewed: true,
  costsReviewedAt: '2026-12-01T12:00:00Z',
}

describe('workProfitability', () => {
  it('keeps approved sale, invoicing, cash and recorded cost separate', () => {
    expect(workProfitability(15_000, summary)).toMatchObject({
      saleNetCents: 17_000,
      recordedCostCents: 7_000,
      billedMarginCents: 3_000,
      billedMarginPercent: 30,
      costDataIncomplete: false,
    })
  })

  it('hides margin while recorded costs are pending review', () => {
    expect(workProfitability(15_000, { ...summary, costsReviewed: false })).toMatchObject({
      recordedCostCents: 7_000,
      billedMarginCents: null,
      billedMarginPercent: null,
      costDataIncomplete: true,
    })
  })

  it('keeps missing costs unknown until an owner explicitly confirms zero costs', () => {
    expect(
      workProfitability(null, { ...summary, activeCostCount: 0, costsReviewed: false }),
    ).toMatchObject({
      saleNetCents: null,
      recordedCostCents: null,
      billedMarginCents: null,
      billedMarginPercent: null,
    })
    expect(
      workProfitability(15_000, {
        ...summary,
        activeCostCount: 0,
        actualCostCents: 0,
        costsReviewed: false,
      }),
    ).toMatchObject({
      recordedCostCents: null,
      billedMarginCents: null,
      costDataIncomplete: true,
    })
    expect(workProfitability(0, { ...summary, invoiceCount: 0, billedNetCents: 0 })).toMatchObject({
      billedMarginCents: null,
      billedMarginPercent: null,
    })
  })

  it('allows an explicitly reviewed zero-cost job to show its margin', () => {
    expect(
      workProfitability(15_000, {
        ...summary,
        activeCostCount: 0,
        actualCostCents: 0,
        costsReviewed: true,
      }),
    ).toMatchObject({
      recordedCostCents: 0,
      billedMarginCents: 10_000,
      billedMarginPercent: 100,
      costDataIncomplete: false,
    })
  })
})

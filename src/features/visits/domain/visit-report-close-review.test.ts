import { describe, expect, it } from 'vitest'

import { reviewSavedVisitReport, visitReportReviewAnchor } from './visit-report-close-review'

describe('readiness review for a saved visit report', () => {
  it('distinguishes an absent report from blank notes and does not invent missing checklist items', () => {
    expect(reviewSavedVisitReport(null)).toEqual({
      hasReport: false,
      missingNotes: true,
      pendingChecks: 0,
    })
    expect(reviewSavedVisitReport({ notes: '   \n', checklist: [] })).toEqual({
      hasReport: true,
      missingNotes: true,
      pendingChecks: 0,
    })
  })

  it('only counts explicitly existing unfinished checks', () => {
    expect(
      reviewSavedVisitReport({
        notes: 'Se revisó el cuadro eléctrico.',
        checklist: [{ done: true }, { done: false }, { done: false }],
      }),
    ).toEqual({ hasReport: true, missingNotes: false, pendingChecks: 2 })
    expect(reviewSavedVisitReport({ notes: 'Todo revisado', checklist: [{ done: true }] })).toEqual(
      { hasReport: true, missingNotes: false, pendingChecks: 0 },
    )
  })

  it('gives each target a distinct ID scoped to the visit', () => {
    expect(visitReportReviewAnchor('visit-1', 'notes')).toBe('worker-report-review-notes-visit-1')
    expect(visitReportReviewAnchor('visit-2', 'notes')).not.toBe(
      visitReportReviewAnchor('visit-1', 'notes'),
    )
    expect(visitReportReviewAnchor('visit-1', 'checklist')).not.toBe(
      visitReportReviewAnchor('visit-1', 'notes'),
    )
  })
})

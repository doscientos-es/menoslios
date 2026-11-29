export type VisitReportReviewSection = 'checklist' | 'notes'

export function visitReportReviewAnchor(visitId: string, section: VisitReportReviewSection) {
  return `worker-report-review-${section}-${visitId}`
}

type SavedVisitReportReviewData = {
  notes: string
  checklist: readonly { done: boolean }[]
}

export function reviewSavedVisitReport(data: SavedVisitReportReviewData | null) {
  return {
    hasReport: data !== null,
    missingNotes: !data?.notes.trim(),
    pendingChecks: data?.checklist.filter(({ done }) => !done).length ?? 0,
  }
}

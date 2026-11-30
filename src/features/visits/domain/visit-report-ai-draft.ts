import type { VisitReportSuggestion } from '@/features/ai'

export const visitReportNotesLimit = 4000
export const visitReportFollowupLimit = 2000

type NoteFields = { notes: string; next_actions?: string }

function append(existing: string, text: string) {
  const next = text.trim()
  if (
    !next ||
    existing
      .trim()
      .split(/\n{2,}/)
      .some((line) => line.trim() === next)
  )
    return existing
  const separator =
    existing && !existing.endsWith('\n\n') ? (existing.endsWith('\n') ? '\n' : '\n\n') : ''
  return existing + separator + next
}

export function appendVisitReportSuggestion(current: NoteFields, proposal: VisitReportSuggestion) {
  const incident = proposal.incidents.trim()
  const notes = append(
    append(current.notes, proposal.workDone),
    incident ? 'Incidencias: ' + incident : '',
  )
  const previousActions = current.next_actions ?? ''
  const nextActions = append(previousActions, proposal.nextActions)
  return {
    notes,
    nextActions,
    changed: notes !== current.notes || nextActions !== previousActions,
    withinLimit:
      notes.length <= visitReportNotesLimit && nextActions.length <= visitReportFollowupLimit,
  }
}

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

export function appendVisitReportSuggestion(
  current: NoteFields,
  proposal: Pick<VisitReportSuggestion, 'workDone' | 'incidents' | 'nextActions'> &
    Partial<Pick<VisitReportSuggestion, 'duration' | 'materials'>>,
) {
  const incident = proposal.incidents.trim()
  const duration = proposal.duration?.trim()
  const materials = proposal.materials?.trim()
  const notes = [
    proposal.workDone,
    duration ? 'Tiempo empleado: ' + duration : '',
    materials ? 'Material utilizado: ' + materials : '',
    incident ? 'Incidencias: ' + incident : '',
  ].reduce(append, current.notes)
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

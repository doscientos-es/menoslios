import { describe, expect, it } from 'vitest'

import { appendVisitReportSuggestion, visitReportNotesLimit } from './visit-report-ai-draft'

describe('append visit report suggestion', () => {
  const suggestion = {
    workDone: 'Limpié los filtros.',
    incidents: 'Una junta desgastada.',
    nextActions: 'Confirmar disponibilidad de la junta.',
  }

  it('adds reviewed content while keeping existing notes and future actions', () => {
    const result = appendVisitReportSuggestion(
      { notes: 'Nota anterior.  ', next_actions: 'Programar revisión.' },
      suggestion,
    )
    expect(result).toEqual({
      notes: 'Nota anterior.  \n\nLimpié los filtros.\n\nIncidencias: Una junta desgastada.',
      nextActions: 'Programar revisión.\n\nConfirmar disponibilidad de la junta.',
      changed: true,
      withinLimit: true,
    })
    expect(
      appendVisitReportSuggestion(
        { notes: result.notes, next_actions: result.nextActions },
        suggestion,
      ).changed,
    ).toBe(false)
  })

  it('blocks exceeding the existing report limit without truncating original notes', () => {
    const current = 'a'.repeat(visitReportNotesLimit)
    const result = appendVisitReportSuggestion({ notes: current }, suggestion)
    expect(result.notes.startsWith(current)).toBe(true)
    expect(result.withinLimit).toBe(false)
  })

  it('includes only time and materials given by the user or approved in review', () => {
    const result = appendVisitReportSuggestion(
      { notes: '' },
      {
        workDone: 'Revisión del cuadro.',
        incidents: '',
        nextActions: '',
        duration: '45 minutos',
        materials: '  ',
      },
    )
    expect(result.notes).toBe('Revisión del cuadro.\n\nTiempo empleado: 45 minutos')
    expect(result.nextActions).toBe('')
    expect(result.notes).not.toContain('Material utilizado:')
  })
})

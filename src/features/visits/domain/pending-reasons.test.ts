import { describe, expect, it } from 'vitest'

import {
  checklistStatusLabel,
  cleanPendingNote,
  pendingNoteMaxLength,
  pendingReasonSuggestions,
} from './pending-reasons'

describe('motivos de tareas pendientes', () => {
  it('explains an unfinished check and never shows a reason on a done one', () => {
    expect(checklistStatusLabel({ done: true, note: 'Sin acceso' })).toBe('Hecha')
    expect(checklistStatusLabel({ done: false })).toBe('Pendiente')
    expect(checklistStatusLabel({ done: false, note: '  ' })).toBe('Pendiente')
    expect(checklistStatusLabel({ done: false, note: 'Sin acceso' })).toBe('Pendiente (Sin acceso)')
  })

  it('trims, limits and drops empty reasons', () => {
    expect(cleanPendingNote(' Falta pieza ')).toBe('Falta pieza')
    expect(cleanPendingNote('   ')).toBeUndefined()
    expect(cleanPendingNote('x'.repeat(500))).toHaveLength(pendingNoteMaxLength)
  })

  it('offers suggestions that fit the database limit', () => {
    expect(pendingReasonSuggestions.every((s) => s.length <= pendingNoteMaxLength)).toBe(true)
  })
})

import { describe, expect, it } from 'vitest'

import {
  absenceEndDateError,
  isValidAbsencePeriod,
  isValidVacationPeriod,
  vacationRequestStatusLabels,
} from './vacation-request'

describe('vacation request domain', () => {
  it('accepts one-day and inclusive multi-day date ranges', () => {
    expect(isValidVacationPeriod('2026-11-09', '2026-11-09')).toBe(true)
    expect(isValidVacationPeriod('2026-11-09', '2026-11-12')).toBe(true)
    expect(isValidVacationPeriod('2024-02-29', '2024-03-01')).toBe(true)
  })

  it('rejects reversed and impossible calendar dates', () => {
    expect(isValidVacationPeriod('2026-11-12', '2026-11-09')).toBe(false)
    expect(isValidVacationPeriod('2026-02-29', '2026-03-01')).toBe(false)
    expect(isValidVacationPeriod('09/11/2026', '2026-11-12')).toBe(false)
  })

  it('allows an unknown end date for an absence but validates one when supplied', () => {
    expect(isValidAbsencePeriod('2026-11-09', '')).toBe(true)
    expect(isValidAbsencePeriod('2026-11-09', '2026-11-12')).toBe(true)
    expect(isValidAbsencePeriod('2026-11-12', '2026-11-09')).toBe(false)
    expect(isValidAbsencePeriod('2026-02-29', '')).toBe(false)
  })

  it('explains a reversed end date without flagging an open or valid period', () => {
    expect(absenceEndDateError('2026-11-12', '2026-11-09')).toBe(
      'La fecha de fin debe ser igual o posterior al inicio.',
    )
    expect(absenceEndDateError('2026-11-09', '2026-11-09')).toBeNull()
    expect(absenceEndDateError('2026-11-09', '')).toBeNull()
  })

  it('uses clear labels for every persisted decision', () => {
    expect(vacationRequestStatusLabels).toEqual({
      pending: 'Pendiente',
      needs_info: 'Necesita información',
      approved: 'Aprobada',
      rejected: 'Rechazada',
      canceled: 'Cancelada',
    })
  })
})

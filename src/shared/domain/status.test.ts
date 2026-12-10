import { describe, expect, it } from 'vitest'

import { statusVariant } from './status'

describe('mapa semántico de estados', () => {
  it('deja pendiente y emitido en neutro: esperar no es un éxito ni un problema', () => {
    expect(statusVariant('pending')).toBe('neutral')
    expect(statusVariant('draft')).toBe('neutral')
    expect(statusVariant('issued')).toBe('neutral')
    expect(statusVariant('archived')).toBe('neutral')
    expect(statusVariant('empty')).toBe('neutral')
  })

  it('usa info para lo programado, enviado o en curso', () => {
    expect(statusVariant('scheduled')).toBe('info')
    expect(statusVariant('sent')).toBe('info')
    expect(statusVariant('inProgress')).toBe('info')
  })

  it('usa success solo para lo completado, aceptado, activo o cobrado', () => {
    expect(statusVariant('completed')).toBe('success')
    expect(statusVariant('accepted')).toBe('success')
    expect(statusVariant('active')).toBe('success')
    expect(statusVariant('paid')).toBe('success')
  })

  it('usa warning para lo que necesita acción o revisión, no danger', () => {
    expect(statusVariant('paused')).toBe('warning')
    expect(statusVariant('expired')).toBe('warning')
    expect(statusVariant('needsReview')).toBe('warning')
    expect(statusVariant('awaitingAction')).toBe('warning')
  })

  it('reserva danger para rechazo y cancelación', () => {
    expect(statusVariant('rejected')).toBe('danger')
    expect(statusVariant('canceled')).toBe('danger')
  })
})

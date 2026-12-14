import { DateRangeCalendar, DateRangePicker, type DateRangePickerProps } from '@doscientos/ui'
import { isValidElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

import { AbsenceDateRangePicker } from './absence-date-range-picker'

describe('selector compartido para ausencias', () => {
  it('mantiene el filtro inline con ambos límites opcionales y los cinco atajos de Menos Líos', () => {
    const onChange = vi.fn()
    const result = AbsenceDateRangePicker({
      start: '',
      end: '2027-01-03',
      mode: 'filter',
      endOptional: false,
      onChange,
    })

    expect(result.type).toBe(DateRangeCalendar)
    expect(result.props).toMatchObject({
      start: '',
      end: '2027-01-03',
      label: 'Filtrar por fechas',
      locale: 'es-ES',
      allowOpenStart: true,
      allowOpenEnd: true,
      presetKeys: ['today', 'yesterday', 'thisWeek', 'nextWeek', 'thisMonth'],
      onChange,
    })
    expect(result.props).not.toHaveProperty('clearable')
  })

  it.each([false, true])('respeta si el fin de la ausencia es opcional: %s', (endOptional) => {
    const onChange = vi.fn()
    const form = AbsenceDateRangePicker({
      start: '2026-12-31',
      end: '',
      endOptional,
      onChange,
    })
    const picker: ReactNode = form.props.children

    expect(isValidElement<DateRangePickerProps>(picker)).toBe(true)
    if (!isValidElement<DateRangePickerProps>(picker))
      throw new Error('Falta el selector de fechas')
    expect(picker.type).toBe(DateRangePicker)
    expect(picker.props).toMatchObject({
      start: '2026-12-31',
      end: '',
      label: 'Fechas de la ausencia',
      allowOpenStart: false,
      allowOpenEnd: endOptional,
      clearable: true,
      onChange,
    })
  })

  it('expresa un fin desconocido sin abrir el calendario', () => {
    const html = renderToStaticMarkup(
      <AbsenceDateRangePicker start="2026-12-31" end="" endOptional onChange={() => {}} />,
    )

    expect(html).toContain('Sin fecha de fin')
    expect(html).not.toContain('date-range-calendar')
  })

  it('usa la etiqueta personalizada y no renderiza el calendario hasta abrirlo', () => {
    const html = renderToStaticMarkup(
      <AbsenceDateRangePicker start="" end="" endOptional={false} onChange={() => {}} />,
    )

    expect(html).toContain('Fechas de la ausencia')
    expect(html).toContain('Elige un día o un rango')
    expect(html).not.toContain('date-range-calendar')
  })
})

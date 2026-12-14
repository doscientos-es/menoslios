import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

import { locationInput } from '../domain/client-location'
import { LocationFields } from './location-fields'

const optionalDetails = vi.hoisted(() => ({ open: false }))
vi.mock('react', async (load) => ({
  ...(await load<typeof import('react')>()),
  useRef: () => ({ current: optionalDetails }),
  useEffect: (run: () => void) => run(),
}))

vi.mock('@/shared/ui/form', () => ({
  TextField: ({
    label,
    required,
    value,
    error,
  }: {
    label: string
    required?: boolean
    value: string
    error?: string
  }) => (
    <label>
      {label}
      <input required={required} value={value} readOnly />
      {error ? <span role="alert">{error}</span> : null}
    </label>
  ),
  TextareaField: ({ label }: { label: string }) => <label>{label}</label>,
  SelectField: ({ label }: { label: ReactNode }) => <label>{label}</label>,
}))
vi.mock('./location-coordinate-search', () => ({
  LocationCoordinateSearch: () => <div>Buscar coordenadas</div>,
}))
vi.mock('./location-opening-schedule-editor', () => ({
  LocationOpeningScheduleEditor: () => <div>Horario semanal</div>,
}))

describe('información esencial y opcional del centro', () => {
  it('deja nombre y dirección obligatorios fuera del desplegable y agrupa lo opcional', () => {
    optionalDetails.open = false
    const html = renderToStaticMarkup(
      <LocationFields value={locationInput()} onChange={vi.fn()} nameLabel="Nombre" />,
    )
    const [essential, optional] = html.split('<details')
    expect(essential).toMatch(/Nombre.*Dirección del centro.*Ciudad.*Código postal/)
    expect(essential?.match(/ required=""/g)).toHaveLength(2)
    expect(optional).not.toMatch(/^ open| required=""/)
    expect(optional).toContain('Añadir más información')
    expect(optional).toContain('Coordenadas del centro')
    expect(optional).toContain('Horario semanal')
    expect(optional).toContain('Acceso al centro')
    expect(optionalDetails.open).toBe(false)
  })

  it('revela automáticamente las coordenadas inválidas sin perder el contenido', () => {
    optionalDetails.open = false
    const html = renderToStaticMarkup(
      <LocationFields
        value={{
          ...locationInput(),
          name: 'Sede',
          address: 'Calle central',
          coordinates: '95, -2',
        }}
        onChange={vi.fn()}
      />,
    )
    expect(optionalDetails.open).toBe(true)
    expect(html).toContain('Revisa estos datos')
    expect(html).toContain('95, -2')
    expect(html).toContain('Introduce una latitud y una longitud válidas.')
  })

  it('revela un horario semanal incompleto aunque las coordenadas estén vacías', () => {
    optionalDetails.open = false
    renderToStaticMarkup(
      <LocationFields
        value={{ ...locationInput(), opening_schedule: [{ weekday: 1, start: '', end: '' }] }}
        onChange={vi.fn()}
      />,
    )
    expect(optionalDetails.open).toBe(true)
  })
})

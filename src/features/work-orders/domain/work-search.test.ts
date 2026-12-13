import { describe, expect, it } from 'vitest'

import { parseWorkSearch } from './work-search'

describe('shareable work filters', () => {
  it.each(['planificacion', 'revision', 'contratados', 'anteriores'])(
    'retains section %s',
    (tab) => {
      expect(parseWorkSearch({ tab }).tab).toBe(tab)
    },
  )

  it('ignores an unknown section', () => {
    expect(parseWorkSearch({ tab: 'desconocido' }).tab).toBeUndefined()
  })

  it('keeps a linked visit only when it is a valid identifier', () => {
    const visita = '00000000-0000-4000-8000-000000000001'
    expect(parseWorkSearch({ tab: 'revision', visita })).toMatchObject({ tab: 'revision', visita })
    expect(parseWorkSearch({ tab: 'revision', visita: 'no-es-un-uuid' }).visita).toBeUndefined()
  })

  it('keeps planning and historical filters together without mixing their statuses', () => {
    expect(
      parseWorkSearch({
        view: 'calendar',
        date: '2026-11-13',
        period: 'week',
        team: 'unassigned',
        technician: 'unassigned',
        status: 'skipped',
        q: 'Oficina principal',
        equipo: 'unassigned',
        estado: 'ready',
        pagina: '2',
      }),
    ).toEqual({
      view: 'calendar',
      date: '2026-11-13',
      period: 'week',
      team: 'unassigned',
      technician: 'unassigned',
      status: 'skipped',
      q: 'Oficina principal',
      equipo: 'unassigned',
      estado: 'ready',
      pagina: 2,
    })
  })

  it('retains a valid team, status and page from a copied URL', () => {
    const equipo = '63000000-0000-4000-8000-000000000001'
    expect(parseWorkSearch({ equipo, estado: 'in_progress', pagina: '2' })).toEqual({
      equipo,
      estado: 'in_progress',
      pagina: 2,
    })
  })

  it('supports finding work without a team', () => {
    expect(parseWorkSearch({ equipo: 'unassigned' }).equipo).toBe('unassigned')
  })

  it('filters the office scheduling queue to ready work without a planned start', () => {
    expect(parseWorkSearch({ sinProgramar: 'si', estado: 'completed' })).toMatchObject({
      sinProgramar: 'si',
      estado: 'ready',
    })
  })

  it.each([-1, 1.5, 'no-page', 100001, Infinity])(
    'discards an invalid page %s while preserving filters',
    (pagina) => {
      expect(parseWorkSearch({ equipo: 'unassigned', pagina })).toEqual({
        equipo: 'unassigned',
        estado: undefined,
        sinProgramar: undefined,
        pagina: undefined,
      })
    },
  )

  it('discards invalid filters and unrelated URL input', () => {
    expect(parseWorkSearch({ equipo: 'not-a-team', estado: 'deleted', other: 'ignored' })).toEqual({
      equipo: undefined,
      estado: undefined,
      sinProgramar: undefined,
    })
  })
})

import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { CalendarEvent } from '@/shared/lib/event-calendar'

import { EventCalendar } from './event-calendar'

const value = new Date(2026, 10, 13, 12)
const item: CalendarEvent = {
  id: 'test',
  title: 'Limpieza',
  start: new Date(2026, 10, 13, 9),
  end: new Date(2026, 10, 13, 10, 30),
  editable: true,
}
describe('event calendar presentation', () => {
  afterEach(() => vi.useRealTimers())

  it('never presents the visual boundary of a start-only event as a real end time', () => {
    const html = renderToStaticMarkup(
      <EventCalendar
        value={value}
        view="day"
        items={[{ ...item, end: new Date(2026, 10, 13, 9, 1), startOnly: true, editable: false }]}
        onItemClick={vi.fn()}
      />,
    )
    expect(html).toContain('Limpieza, Inicio 09:00')
    expect(html).not.toContain('09:01')
    expect(html).not.toContain('Cambiar duración de Limpieza')
  })

  it('renders explicit start/end hours, a resize handle and keyboard help in the day view', () => {
    const html = renderToStaticMarkup(
      <EventCalendar
        value={value}
        view="day"
        items={[item]}
        onItemClick={vi.fn()}
        onItemChange={vi.fn()}
      />,
    )
    expect(html).toContain('09:00 – 10:30')
    expect(html).toContain('Cambiar duración de Limpieza')
    expect(html).toContain('Alt + Mayús')
    expect(html).toContain('top:37.5%')
    expect(html).toContain('height:6.25%')
    expect(html).toContain('23:00')
  })
  it('renders the previous and following dates as explicit daily drop targets', () => {
    const render = (view: 'day' | 'week') =>
      renderToStaticMarkup(
        <EventCalendar
          value={value}
          view={view}
          items={[item]}
          dayMoveTargets
          onItemClick={vi.fn()}
          onItemChange={vi.fn()}
          onDayClick={vi.fn()}
        />,
      )
    const day = render('day')
    expect(day).toContain('data-calendar-move-day="2026-11-12"')
    expect(day).toContain('data-calendar-move-day="2026-11-14"')
    expect(render('week')).not.toContain('data-calendar-move-day')
  })
  it('renders a full seven-day time grid and clips overnight events into two visible segments', () => {
    const night = { ...item, start: new Date(2026, 10, 13, 23), end: new Date(2026, 10, 14, 1) }
    const html = renderToStaticMarkup(
      <EventCalendar value={value} view="week" items={[night]} onItemClick={vi.fn()} />,
    )
    expect(html.match(/data-calendar-timed="true"/g)).toHaveLength(7)
    expect(html.match(/data-calendar-event="test"/g)).toHaveLength(2)
    expect(html).not.toContain('Cambiar duración')
  })
  it('compacts empty early and late hours in the weekly schedule', () => {
    const html = renderToStaticMarkup(
      <EventCalendar
        value={value}
        view="week"
        items={[item]}
        onItemClick={vi.fn()}
        compactEmptyHours
      />,
    )
    expect(html).toContain('Mostrar horas sin actividad · 00:00–06:00')
    expect(html).toContain('Mostrar horas sin actividad · 22:00–24:00')
    expect(html).toContain('height:960px')
    expect(html).toContain('translateY(-360px)')
  })

  it('keeps hours visible when a shift crosses midnight', () => {
    const night = { ...item, start: new Date(2026, 10, 13, 23), end: new Date(2026, 10, 14, 1) }
    const html = renderToStaticMarkup(
      <EventCalendar
        value={value}
        view="week"
        items={[night]}
        onItemClick={vi.fn()}
        compactEmptyHours
      />,
    )
    expect(html).not.toContain('Mostrar horas sin actividad')
    expect(html).toContain('height:1440px')
    expect(html.match(/data-calendar-event="test"/g)).toHaveLength(2)
  })

  it('does not collapse hours touched by a shift, but ignores all-day events', () => {
    const early = {
      ...item,
      start: new Date(2026, 10, 13, 5, 30),
      end: new Date(2026, 10, 13, 6, 30),
    }
    const allDay = {
      ...item,
      id: 'absence',
      start: new Date(2026, 10, 13),
      end: new Date(2026, 10, 14),
      allDay: true,
    }
    const html = renderToStaticMarkup(
      <EventCalendar
        value={value}
        view="week"
        items={[early, allDay]}
        onItemClick={vi.fn()}
        compactEmptyHours
      />,
    )
    expect(html).not.toContain('Mostrar horas sin actividad · 00:00–06:00')
    expect(html).toContain('Mostrar horas sin actividad · 22:00–24:00')
    expect(html).toContain('height:1320px')
  })
  it('renders multi-day all-day events without invented hours or resize controls for non-duration records', () => {
    const absence = {
      ...item,
      start: new Date(2026, 10, 12),
      end: new Date(2026, 10, 14),
      allDay: true,
      resizable: false,
    }
    const html = renderToStaticMarkup(
      <EventCalendar
        value={value}
        view="week"
        items={[absence]}
        allDayOnly
        onItemClick={vi.fn()}
        onItemChange={vi.fn()}
      />,
    )
    expect(html.match(/data-calendar-event="test"/g)).toHaveLength(2)
    expect(html).toContain('Todo el día')
    expect(html).not.toContain('data-calendar-timed="true"')
    expect(html).not.toContain('Cambiar duración')
  })
  it('renders the 42-day month grid with clickable event buttons and full duration labels', () => {
    const html = renderToStaticMarkup(
      <EventCalendar
        value={value}
        view="month"
        items={[item]}
        onItemClick={vi.fn()}
        onItemChange={vi.fn()}
      />,
    )
    expect(html.match(/data-calendar-day=/g)).toHaveLength(42)
    expect(html).toContain('aria-label="Limpieza, 09:00 – 10:30"')
    expect(html).toContain('data-outside="true"')
  })
  it('keeps the day-selection control separate from its event buttons', () => {
    const html = renderToStaticMarkup(
      <EventCalendar
        value={value}
        view="month"
        items={[item]}
        onItemClick={vi.fn()}
        onDayClick={vi.fn()}
      />,
    )
    expect(html).toContain('data-calendar-day-select="2026-11-13"')
    expect(html).toContain('aria-label="Abrir día vie, 13 nov"')
    expect(html).toContain('data-calendar-event="test"')
  })
  it('renders every event when a month day has many jobs', () => {
    const items = Array.from({ length: 8 }, (_, index) => ({
      ...item,
      id: `job-${index}`,
      title: `Trabajo ${index}`,
    }))
    const html = renderToStaticMarkup(
      <EventCalendar value={value} view="month" items={items} onItemClick={vi.fn()} />,
    )
    for (const event of items) {
      expect(html).toContain(`data-calendar-event="${event.id}"`)
      expect(html).toContain(`aria-label="${event.title}, 09:00 – 10:30"`)
    }
  })
  it('can visually hide instructions while retaining them for assistive technology', () => {
    const html = renderToStaticMarkup(
      <EventCalendar
        value={value}
        view="month"
        items={[item]}
        onItemClick={vi.fn()}
        showInstructions={false}
      />,
    )
    expect(html).toMatch(/aria-describedby="[^"]+"/)
    expect(html).toMatch(/<p id="[^"]+" class="sr-only">Pulsa un evento/)
    expect(html).toContain('data-calendar-event="test"')
  })

  it.each(['day', 'week'] as const)('shows the current time only in today’s %s column', (view) => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 10, 13, 9, 30))
    const html = renderToStaticMarkup(
      <EventCalendar value={value} view={view} items={[]} onItemClick={vi.fn()} />,
    )
    expect(html.match(/class="event-calendar__now"/g)).toHaveLength(1)
    expect(html).toMatch(
      /data-calendar-day="2026-11-13" data-calendar-timed="true"[^>]*><span class="event-calendar__now" style="top:39.58333333333333%" aria-hidden="true"/,
    )
    expect(html).toContain('Hora actual: 09:30')
    const other = renderToStaticMarkup(
      <EventCalendar value={new Date(2026, 10, 20)} view={view} items={[]} onItemClick={vi.fn()} />,
    )
    expect(other).not.toContain('event-calendar__now')
  })

  it('highlights the local date in the month grid, including adjacent-month days', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 10, 1, 0, 30))
    const html = renderToStaticMarkup(
      <EventCalendar value={new Date(2026, 9, 15)} view="month" items={[]} onItemClick={vi.fn()} />,
    )
    expect(html).toContain('data-calendar-day="2026-11-01" data-outside="true" data-today="true"')
    expect(html).toContain('data-calendar-day="2026-10-31" data-outside="false" data-today="false"')
    expect(html).toContain('aria-current="date"')
    expect(html).not.toContain('event-calendar__now')
  })

  it('can disable today markers for an abstract template week', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 10, 13, 9, 30))
    const html = renderToStaticMarkup(
      <EventCalendar
        value={value}
        view="week"
        items={[]}
        showToday={false}
        onItemClick={vi.fn()}
      />,
    )
    expect(html).not.toContain('event-calendar__now')
    expect(html).not.toContain('aria-current="date"')
  })
})

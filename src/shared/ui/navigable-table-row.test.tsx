import { activateTableRow } from '@doscientos/ui'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

import { NavigableTableRow } from './navigable-table-row'

describe('navigable table row', () => {
  function setup() {
    const open = vi.fn()
    const html = renderToStaticMarkup(
      <NavigableTableRow onOpen={open}>
        <td>
          <a href="/detail">Detalle</a>
        </td>
      </NavigableTableRow>,
    )
    expect(html).toContain('href="/detail"')
    expect(html).toContain('cursor-pointer')
    const contains = vi.fn().mockReturnValue(true)
    const closest = vi.fn().mockReturnValue(null)
    const target = { nodeType: 1, closest }
    const event = {
      button: 0,
      defaultPrevented: false,
      altKey: false,
      ctrlKey: false,
      metaKey: false,
      shiftKey: false,
      target,
      currentTarget: { contains, ownerDocument: { getSelection: () => null } },
    }
    closest.mockImplementation((selector: string) =>
      selector === 'tr' ? event.currentTarget : null,
    )
    function click(input: unknown) {
      activateTableRow(input as Parameters<typeof activateTableRow>[0], open)
    }
    return { open, event, contains, closest, click }
  }

  it('opens from a normal cell without replacing the accessible link', () => {
    const { click, open, event } = setup()
    click(event)
    expect(open).toHaveBeenCalledOnce()
  })

  it('ignores links and controls including their nested icons', () => {
    const { click, open, event, closest } = setup()
    closest.mockReturnValueOnce(event.currentTarget).mockReturnValueOnce({})
    click(event)
    expect(open).not.toHaveBeenCalled()
    expect(closest.mock.calls[1]?.[0]).toContain('button')
    expect(closest.mock.calls[1]?.[0]).toContain('a,')
  })

  it('ignores events from a table nested inside the cell', () => {
    const { click, open, event, closest } = setup()
    closest.mockReturnValueOnce({})
    click(event)
    expect(open).not.toHaveBeenCalled()
  })

  it('does not navigate after selection, modified clicks, prevented events, or portal clicks', () => {
    const { click, open, event, contains } = setup()
    const selected = { contains, ownerDocument: { getSelection: () => 'texto' } }
    event.target.closest.mockReturnValueOnce(selected)
    click({ ...event, currentTarget: selected })
    click({ ...event, ctrlKey: true })
    click({ ...event, defaultPrevented: true })
    contains.mockReturnValue(false)
    click(event)
    expect(open).not.toHaveBeenCalled()
  })
})

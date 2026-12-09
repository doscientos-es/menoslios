import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

import { TableTotalsFooter, TableTotalsLine } from './table-totals-footer'

vi.mock('@doscientos/ui', () => ({
  TableCell: ({
    children,
    colSpan,
    className,
  }: {
    children: React.ReactNode
    colSpan?: number
    className?: string
  }) => (
    <td colSpan={colSpan} className={className}>
      {children}
    </td>
  ),
  TableFooter: ({ children }: { children: React.ReactNode }) => <tfoot>{children}</tfoot>,
  TableRow: ({ children }: { children: React.ReactNode }) => <tr>{children}</tr>,
}))

function html(element: React.ReactElement) {
  return renderToStaticMarkup(element)
}

describe('TableTotalsFooter', () => {
  it('aligns the total under its column and spans the label over the rest', () => {
    const markup = html(
      <table>
        <TableTotalsFooter
          columnIds={['number', 'concept', 'client', 'total']}
          label="Total filtrado"
          totals={[{ columnId: 'total', value: '12.345,67 €' }]}
        />
      </table>,
    )
    expect(markup).toContain('<tfoot>')
    expect(markup).toContain('Total filtrado')
    expect(markup).toContain('12.345,67 €')
    // Label spans the 3 columns before the total, the total lands in the
    // 4th, and one empty cell covers the actions column.
    expect(markup).toContain('colSpan="3"')
    expect(markup).toContain('colSpan="1"')
  })

  it('aligns two totals under their own columns', () => {
    const markup = html(
      <table>
        <TableTotalsFooter
          columnIds={['date', 'concept', 'kind', 'net', 'total']}
          label="Total"
          totals={[
            { columnId: 'net', value: '1.000,00 €' },
            { columnId: 'total', value: '1.210,00 €' },
          ]}
        />
      </table>,
    )
    expect(markup).toContain('1.000,00 €')
    expect(markup).toContain('1.210,00 €')
    // Label spans 3 columns, then net, then total, then the actions cell.
    expect(markup.match(/colSpan="3"/g)).toHaveLength(1)
  })

  it('falls back to a full-width row when the total column is hidden', () => {
    const markup = html(
      <table>
        <TableTotalsFooter
          columnIds={['number', 'concept', 'client']}
          label="Total filtrado"
          totals={[{ columnId: 'total', value: '12.345,67 €' }]}
        />
      </table>,
    )
    expect(markup).toContain('Total filtrado')
    expect(markup).toContain('12.345,67 €')
    // 3 visible columns + actions column.
    expect(markup).toContain('colSpan="4"')
  })

  it('falls back to a full-width row when the total column is first', () => {
    const markup = html(
      <table>
        <TableTotalsFooter
          columnIds={['total', 'concept', 'client']}
          label="Total"
          totals={[{ columnId: 'total', value: '9,99 €' }]}
        />
      </table>,
    )
    expect(markup).toContain('colSpan="4"')
    expect(markup).toContain('9,99 €')
  })

  it('covers every column when there is no actions column', () => {
    const markup = html(
      <table>
        <TableTotalsFooter
          columnIds={['quarter', 'collected', 'paid', 'toPay', 'export']}
          label="Total"
          hasActionsColumn={false}
          totals={[
            { columnId: 'collected', value: '1 €' },
            { columnId: 'paid', value: '2 €' },
            { columnId: 'toPay', value: '3 €' },
          ]}
        />
      </table>,
    )
    // Label spans 1 column, three totals, one trailing cell (export).
    expect(markup).toContain('colSpan="1"')
    expect(markup).toContain('1 €')
    expect(markup).toContain('2 €')
    expect(markup).toContain('3 €')
  })

  it('renders nothing without totals', () => {
    expect(
      html(
        <table>
          <TableTotalsFooter columnIds={['a', 'b']} label="Total" totals={[]} />
        </table>,
      ),
    ).toBe('<table></table>')
  })
})

describe('TableTotalsLine', () => {
  it('renders the label and the totals on one line', () => {
    const markup = html(
      <TableTotalsLine
        label="Total"
        totals={[
          { columnId: 'net', value: '1.000,00 €' },
          { columnId: 'total', value: '1.210,00 €' },
        ]}
      />,
    )
    expect(markup).toContain('Total:')
    expect(markup).toContain('1.000,00 €')
    expect(markup).toContain('1.210,00 €')
  })
})

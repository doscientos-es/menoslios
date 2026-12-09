import { TableCell, TableFooter, TableRow } from '@doscientos/ui'
import type { ReactNode } from 'react'

export type TableTotalsFooterTotal = {
  /** Id of the visible data column the total belongs under. */
  columnId: string
  value: ReactNode
}

/**
 * Totals row at the foot of a table, aligned under the amount columns
 * (§4c: totals at the foot, right-aligned, tabular numbers).
 *
 * `columnIds` are the visible data-column ids in order, without the
 * actions column (pass `hasActionsColumn={false}` for tables without one).
 * The label spans the columns before the first total. When a total column
 * is hidden or first, the totals fall back to a single full-width row so
 * they never land under the wrong column.
 */
export function TableTotalsFooter({
  columnIds,
  label,
  totals,
  hasActionsColumn = true,
}: {
  columnIds: readonly string[]
  label: string
  totals: readonly TableTotalsFooterTotal[]
  hasActionsColumn?: boolean
}) {
  if (totals.length === 0) return null
  const totalColumns = columnIds.length + (hasActionsColumn ? 1 : 0)
  const positions = totals
    .map((total) => ({ ...total, index: columnIds.indexOf(total.columnId) }))
    .filter((total) => total.index > 0)
    .sort((a, b) => a.index - b.index)

  if (positions.length === 0) {
    return (
      <TableFooter>
        <TableRow>
          <TableCell colSpan={totalColumns} className="text-right">
            <span className="font-medium">{label}</span>
            {totals.map((total) => (
              <span key={total.columnId} className="tabular-nums">
                {' '}
                · {total.value}
              </span>
            ))}
          </TableCell>
        </TableRow>
      </TableFooter>
    )
  }

  const cells: ReactNode[] = []
  cells.push(
    <TableCell key="label" colSpan={positions[0]?.index ?? 0} className="text-right font-medium">
      {label}
    </TableCell>,
  )
  positions.forEach((total, positionIndex) => {
    cells.push(
      <TableCell key={total.columnId} className="text-right font-semibold tabular-nums">
        {total.value}
      </TableCell>,
    )
    const nextIndex = positions[positionIndex + 1]?.index ?? totalColumns
    const span = nextIndex - total.index - 1
    if (span > 0) {
      cells.push(<TableCell key={`gap-${total.columnId}`} colSpan={span} />)
    }
  })

  return (
    <TableFooter>
      <TableRow>{cells}</TableRow>
    </TableFooter>
  )
}

/**
 * Totals line for the mobile card list that replaces the table below the
 * desktop breakpoint. Same label and values as the footer, one line.
 */
export function TableTotalsLine({
  label,
  totals,
  className,
}: {
  label: string
  totals: readonly TableTotalsFooterTotal[]
  className?: string
}) {
  if (totals.length === 0) return null
  return (
    <p className={className ? `text-right text-sm ${className}` : 'text-right text-sm'}>
      <span className="text-muted-foreground">{label}: </span>
      {totals.map((total, index) => (
        <span key={total.columnId} className="font-semibold tabular-nums">
          {index > 0 ? ' · ' : null}
          {total.value}
        </span>
      ))}
    </p>
  )
}

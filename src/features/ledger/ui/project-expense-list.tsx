import { ledgerNetCents, ledgerVatCents } from '@/shared/domain/estimate'
import { formatEuros } from '@/shared/domain/money'
import { TablePagination, usePagination } from '@/shared/ui/use-pagination'

import type { ProjectExpense } from '../domain/accounting-project'

export function ProjectExpenseList({
  expenses,
  projectId,
}: {
  expenses: ProjectExpense[]
  projectId: string
}) {
  const pager = usePagination(expenses, projectId)
  if (!expenses.length)
    return (
      <p className="text-muted-foreground text-sm">Todavía no hay costes ni gastos asociados.</p>
    )

  return (
    <>
      <ul className="divide-border bg-card divide-y rounded-lg border">
        {pager.pageItems.map((expense) => (
          <li key={expense.id} className="space-y-1 p-3 text-sm">
            <p className="font-medium break-words">{expense.concept}</p>
            <p className="text-muted-foreground">
              {expense.date} · {expense.source}
              {expense.ledgerEntry?.category ? ` · ${expense.ledgerEntry.category}` : ''}
            </p>
            <p className="font-medium tabular-nums">
              {formatEuros(expense.netCents)} sin IVA en el proyecto
            </p>
            {expense.ledgerEntry ? (
              <p className="text-muted-foreground text-xs tabular-nums">
                Apunte contable · Base {formatEuros(ledgerNetCents(expense.ledgerEntry))} · IVA{' '}
                {formatEuros(ledgerVatCents(expense.ledgerEntry))} · Total{' '}
                {formatEuros(expense.ledgerEntry.amountCents)}
              </p>
            ) : null}
          </li>
        ))}
      </ul>
      <TablePagination controller={pager} noun="gastos" />
    </>
  )
}

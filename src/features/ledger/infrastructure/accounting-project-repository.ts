import { z } from 'zod'

import { createBrowserSupabaseClient } from '@/shared/lib/supabase/client'
import { fetchAllPages } from '@/shared/lib/supabase/fetch-all-pages'
import { ledgerFromRow } from '@/shared/store/supabase-mappers'

import {
  activeProjectEvents,
  type AccountingProject,
  type ProjectExpense,
  type ProjectFinancials,
  type ProjectIncome,
} from '../domain/accounting-project'
import {
  loadUnallocatedProjectExpenses,
  projectExpenseLedgerColumns,
} from './project-expenses-repository'

const id = z.string().uuid()
const cents = z.number().int().safe()
const targetSchema = z.object({ id, origin_estimate_id: id.nullable(), status: z.string() })
const estimateSchema = z.object({ id, title: z.string(), number: z.string(), client_id: id })
const clientSchema = z.object({ id, name: z.string() })
const invoiceSchema = z.object({
  id,
  number: z.string(),
  concept: z.string(),
  issued_at: z.string(),
  total_cents: cents,
  vat_rate: z.number(),
  paid_cents: cents,
})
const costSchema = z.object({
  id,
  reversal_of: id.nullable(),
  description: z.string(),
  incurred_on: z.string(),
  signed_total_cost_cents: cents,
})
const allocationSchema = z.object({
  id,
  reversal_of: id.nullable(),
  ledger_entry_id: id,
  net_cents: cents,
  work_cost_entry_id: id.nullable(),
  contract_cost_entry_id: id.nullable(),
})
const ledgerSchema = z.object({ id, concept: z.string(), entry_date: z.string() }).passthrough()

async function readRows<T>(
  schema: z.ZodType<T>,
  query: {
    order: (column: string) => {
      range: (
        from: number,
        to: number,
      ) => PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>
    }
  },
) {
  const rows = await fetchAllPages<unknown>(
    (from, to) => query.order('id').range(from, to),
    undefined,
    { continueUntilEmpty: true },
  )
  return z.array(schema).parse(rows)
}

async function readTargetRows(
  tenantId: string,
  db: ReturnType<typeof createBrowserSupabaseClient>,
  estimateId?: string,
) {
  const sources = [
    { kind: 'work', table: 'work_orders' },
    { kind: 'contract', table: 'service_contracts' },
  ] as const
  return Promise.all(
    sources.map(async ({ kind, table }) => {
      const query = db.from(table).select('id,origin_estimate_id,status').eq('tenant_id', tenantId)
      const rows = await readRows(
        targetSchema,
        estimateId
          ? query.eq('origin_estimate_id', estimateId)
          : query.not('origin_estimate_id', 'is', null),
      )
      return { kind, rows }
    }),
  )
}

export async function loadAccountingProjectTargets(
  tenantId: string,
  estimateId: string,
  db = createBrowserSupabaseClient(),
): Promise<AccountingProject['targets']> {
  id.parse(estimateId)
  const groups = await readTargetRows(tenantId, db, estimateId)
  return groups.flatMap(({ kind, rows }) => rows.map(({ id, status }) => ({ id, kind, status })))
}

export async function listAccountingProjects(
  tenantId: string,
  db = createBrowserSupabaseClient(),
): Promise<AccountingProject[]> {
  const [estimates, targetGroups, clients] = await Promise.all([
    readRows(
      estimateSchema,
      db
        .from('estimates')
        .select('id,title,number,client_id')
        .eq('tenant_id', tenantId)
        .eq('status', 'accepted'),
    ),
    readTargetRows(tenantId, db),
    readRows(clientSchema, db.from('clients').select('id,name').eq('tenant_id', tenantId)),
  ])
  const names = new Map(clients.map((client) => [client.id, client.name]))
  const targets = new Map<string, AccountingProject['targets']>()
  for (const { kind, rows } of targetGroups) {
    for (const row of rows) {
      if (!row.origin_estimate_id) continue
      const items = targets.get(row.origin_estimate_id) ?? []
      items.push({ id: row.id, kind, status: row.status })
      targets.set(row.origin_estimate_id, items)
    }
  }
  return estimates
    .map((estimate) => ({
      id: estimate.id,
      title: estimate.title,
      number: estimate.number,
      clientName: names.get(estimate.client_id) ?? 'Cliente no disponible',
      targets: targets.get(estimate.id) ?? [],
    }))
    .sort((a, b) => a.title.localeCompare(b.title, 'es') || a.id.localeCompare(b.id))
}

/** Read only the selected project's records, under existing tenant RLS. */
export async function loadProjectFinancials(
  tenantId: string,
  project: Pick<AccountingProject, 'id' | 'targets'>,
  db = createBrowserSupabaseClient(),
): Promise<ProjectFinancials> {
  id.parse(project.id)
  const invoices = new Map<string, ProjectIncome>()
  const expenses: ProjectExpense[] = []
  const ledgerExpenses = new Map<string, ProjectExpense>()
  function addLedgerExpense(expense: ProjectExpense) {
    const previous = ledgerExpenses.get(expense.id)
    ledgerExpenses.set(expense.id, {
      ...(previous?.source === 'Gasto del proyecto' ? previous : expense),
      netCents: (previous?.netCents ?? 0) + expense.netCents,
    })
  }
  async function addInvoices(
    column: 'estimate_id' | 'work_extra_id' | 'contract_period_id',
    values: string[],
  ) {
    for (let offset = 0; offset < values.length; offset += 100) {
      const rows = await readRows(
        invoiceSchema,
        db
          .from('invoices')
          .select('id,number,concept,issued_at,total_cents,vat_rate,paid_cents')
          .eq('tenant_id', tenantId)
          .in(column, values.slice(offset, offset + 100)),
      )
      for (const row of rows)
        invoices.set(row.id, {
          id: row.id,
          number: row.number,
          concept: row.concept,
          date: row.issued_at.slice(0, 10),
          netCents: Math.round((row.total_cents * 100) / (100 + row.vat_rate)),
          grossCents: row.total_cents,
          collectedCents: row.paid_cents,
        })
    }
  }
  const reviews = await Promise.all([
    Promise.all([
      addInvoices('estimate_id', [project.id]),
      loadUnallocatedProjectExpenses(tenantId, project.id, db).then((entries) => {
        for (const { entry, netCents } of entries)
          addLedgerExpense({
            id: entry.id,
            ledgerEntry: entry,
            concept: entry.concept,
            date: entry.date,
            netCents,
            source: 'Gasto del proyecto',
          })
      }),
    ]),
    ...project.targets.map(async (target) => {
      const work = target.kind === 'work'
      const key = work ? 'work_order_id' : 'contract_id'
      const [costs, allocations, origins, review] = await Promise.all([
        readRows(
          costSchema,
          db
            .from(work ? 'work_cost_entries' : 'contract_cost_entries')
            .select('id,reversal_of,description,incurred_on,signed_total_cost_cents')
            .eq('tenant_id', tenantId)
            .eq(key, target.id),
        ),
        readRows(
          allocationSchema,
          db
            .from('ledger_expense_allocations')
            .select(
              'id,reversal_of,ledger_entry_id,net_cents,work_cost_entry_id,contract_cost_entry_id',
            )
            .eq('tenant_id', tenantId)
            .eq(key, target.id),
        ),
        readRows(
          z.object({ id }),
          db
            .from(work ? 'work_order_extras' : 'contract_billing_periods')
            .select('id')
            .eq('tenant_id', tenantId)
            .eq(key, target.id),
        ),
        work
          ? db.rpc('work_profitability_summary', {
              p_tenant_id: tenantId,
              p_work_order_id: target.id,
            })
          : Promise.resolve(null),
      ])
      if (review?.error) throw new Error(review.error.message)
      const activeCosts = activeProjectEvents(costs)
      const activeCostIds = new Set(activeCosts.map((cost) => cost.id))
      expenses.push(
        ...activeCosts.map((cost) => ({
          id: cost.id,
          concept: cost.description,
          date: cost.incurred_on,
          netCents: cost.signed_total_cost_cents,
          source: 'Coste registrado' as const,
        })),
      )
      const additional = activeProjectEvents(allocations).filter((allocation) => {
        const linked = work ? allocation.work_cost_entry_id : allocation.contract_cost_entry_id
        return !linked || !activeCostIds.has(linked)
      })
      await Promise.all([
        addInvoices(
          work ? 'work_extra_id' : 'contract_period_id',
          origins.map((origin) => origin.id),
        ),
        (async () => {
          for (let offset = 0; offset < additional.length; offset += 100) {
            const batch = additional.slice(offset, offset + 100)
            const rows = await readRows(
              ledgerSchema,
              db
                .from('ledger_entries')
                .select(projectExpenseLedgerColumns)
                .eq('tenant_id', tenantId)
                .in('id', [...new Set(batch.map((allocation) => allocation.ledger_entry_id))]),
            )
            const entries = new Map(rows.map((row) => [row.id, row]))
            for (const allocation of batch) {
              const entry = entries.get(allocation.ledger_entry_id)
              if (!entry) throw new Error('No se pudo consultar un gasto imputado del proyecto.')
              addLedgerExpense({
                id: allocation.ledger_entry_id,
                ledgerEntry: ledgerFromRow(entry),
                concept: entry.concept,
                date: entry.entry_date,
                netCents: allocation.net_cents,
                source: 'Gasto imputado',
              })
            }
          }
        })(),
      ])
      return work
        ? z.object({ costsReviewed: z.boolean() }).parse(review?.data).costsReviewed
        : true
    }),
  ])
  return {
    incomes: [...invoices.values()].sort(
      (a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id),
    ),
    expenses: [...expenses, ...ledgerExpenses.values()].sort(
      (a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id),
    ),
    costsReviewed:
      project.targets.length > 0 && reviews.slice(1).every((reviewed) => reviewed === true),
    hasContracts: project.targets.some((target) => target.kind === 'contract'),
  }
}

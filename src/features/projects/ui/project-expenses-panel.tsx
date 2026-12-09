import { Button, Card, CardContent, CardHeader, CardTitle, toast } from '@doscientos/ui'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'

import { can, useSession } from '@/features/auth'
import {
  ProjectExpenseList,
  ProjectFinancialSummary,
  ProjectLoadError,
  projectFinancialsQuery,
  projectSummaryQuery,
  saveLedgerEntry,
} from '@/features/ledger/project-accounting'
import { formLimits } from '@/shared/domain/form-limits'
import { formatEuros, parseEuros } from '@/shared/domain/money'
import type { LedgerEntry } from '@/shared/domain/types'
import { todayInMadrid } from '@/shared/lib/date-range'
import { newId, updateTenantData, useTenantData } from '@/shared/store/store'
import { TextField } from '@/shared/ui/form'

import { projectHistoryKey } from '../application/project-history-actions'

export function ProjectExpensesPanel({ estimateId }: { estimateId: string }) {
  const session = useSession()
  const { tenant } = useTenantData()
  const queryClient = useQueryClient()
  const financials = useQuery(projectFinancialsQuery(tenant.id, estimateId))
  const summary = useQuery(projectSummaryQuery(tenant.id, estimateId))
  const canWrite = can(session?.role, 'ledger:write')
  const [open, setOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [date, setDate] = useState(todayInMadrid())
  const [concept, setConcept] = useState('')
  const [category, setCategory] = useState('Materiales')
  const [baseAmount, setBaseAmount] = useState('')
  const [vatRate, setVatRate] = useState(String(tenant.defaultVatRate))
  const enteredBaseCents = parseEuros(baseAmount)
  const enteredVatRate = Number(vatRate.replace(',', '.'))
  const normalizedVatRate = Number.isFinite(enteredVatRate)
    ? Math.round(enteredVatRate * 100) / 100
    : 0
  const previewVatCents = Math.round((enteredBaseCents * normalizedVatRate) / 100)
  const previewTotalCents = enteredBaseCents + previewVatCents

  async function addExpense() {
    const netCents = parseEuros(baseAmount)
    const vat = Number(vatRate.replace(',', '.'))
    const rate = Math.round(vat * 100) / 100
    const vatCents = Math.round((netCents * rate) / 100)
    const totalCents = netCents + vatCents
    if (
      saving ||
      !concept.trim() ||
      !category.trim() ||
      concept.trim().length > formLimits.ledgerConcept ||
      category.trim().length > formLimits.ledgerCategory ||
      !Number.isSafeInteger(netCents) ||
      netCents <= 0 ||
      netCents > formLimits.monetaryAmount * 100 ||
      !Number.isSafeInteger(totalCents) ||
      totalCents > formLimits.monetaryAmount * 100 ||
      !Number.isFinite(vat) ||
      vat < 0 ||
      vat > 100 ||
      !/^\d{4}-\d{2}-\d{2}$/.test(date)
    )
      return

    const entry: LedgerEntry = {
      id: newId(),
      tenantId: tenant.id,
      kind: 'expense',
      date,
      concept: concept.trim(),
      category: category.trim(),
      amountCents: totalCents,
      vatRate: rate,
      vatBreakdown: [{ rate, baseCents: netCents, vatCents }],
      estimateId,
      milestoneId: null,
    }
    setSaving(true)
    try {
      await saveLedgerEntry(entry, queryClient)
      await queryClient.invalidateQueries({ queryKey: projectHistoryKey(tenant.id, estimateId) })
      toast.success('Gasto asociado al proyecto')
      setConcept('')
      setCategory('Materiales')
      setBaseAmount('')
      setDate(todayInMadrid())
      setOpen(false)
    } catch (error) {
      updateTenantData((data) => ({
        ...data,
        ledger: data.ledger.filter((item) => item.id !== entry.id),
      }))
      toast.error('No se pudo guardar el gasto', {
        description: error instanceof Error ? error.message : 'Inténtalo de nuevo.',
      })
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>Rentabilidad del proyecto</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {summary.isPending ? <output>Cargando rentabilidad…</output> : null}
          {summary.isError ? <ProjectLoadError retry={() => void summary.refetch()} /> : null}
          {summary.data ? (
            <>
              <ProjectFinancialSummary amounts={summary.data} />
              {!summary.data.costsReviewed ? (
                <p className="text-muted-foreground text-sm">Revisión de costes pendiente.</p>
              ) : summary.data.hasContracts ? (
                <p className="text-muted-foreground text-sm">
                  Margen provisional según facturación y costes registrados.
                </p>
              ) : null}
            </>
          ) : null}
        </CardContent>
      </Card>
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
          <CardTitle>Gastos asociados al proyecto</CardTitle>
          {canWrite ? (
            <Button
              size="sm"
              variant={open ? 'outline' : 'default'}
              onPress={() => setOpen((value) => !value)}
            >
              {open ? 'Cerrar' : 'Añadir gasto'}
            </Button>
          ) : null}
        </CardHeader>
        <CardContent className="space-y-4">
          {open ? (
            <div className="space-y-3 rounded-lg border p-3">
              <p className="text-muted-foreground text-sm">
                El gasto se guardará en contabilidad vinculado a este proyecto.
              </p>
              <div className="grid gap-3 sm:grid-cols-2">
                <TextField
                  label="Fecha"
                  type="date"
                  placeholder="dd/mm/aaaa"
                  value={date}
                  onChange={setDate}
                />
                <TextField
                  label="Base imponible sin IVA (€)"
                  placeholder="0,00"
                  value={baseAmount}
                  onChange={setBaseAmount}
                />
                <TextField
                  label="Concepto"
                  placeholder="Ej. Material para la instalación"
                  value={concept}
                  onChange={setConcept}
                />
                <TextField
                  label="Categoría"
                  placeholder="Materiales"
                  value={category}
                  onChange={setCategory}
                />
                <TextField
                  label="IVA %"
                  type="number"
                  min={0}
                  max={100}
                  step="0.01"
                  placeholder="21"
                  value={vatRate}
                  onChange={setVatRate}
                />
              </div>
              <dl className="bg-muted/50 grid gap-2 rounded-lg p-3 text-sm sm:grid-cols-3">
                <div>
                  <dt className="text-muted-foreground">Base</dt>
                  <dd className="font-medium tabular-nums">{formatEuros(enteredBaseCents)}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">IVA ({normalizedVatRate} %)</dt>
                  <dd className="font-medium tabular-nums">{formatEuros(previewVatCents)}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Total</dt>
                  <dd className="font-semibold tabular-nums">{formatEuros(previewTotalCents)}</dd>
                </div>
              </dl>
              <div className="flex justify-end">
                <Button isDisabled={saving} onPress={() => void addExpense()}>
                  {saving ? 'Guardando…' : 'Guardar gasto'}
                </Button>
              </div>
            </div>
          ) : null}
          {financials.isPending ? <output>Cargando gastos…</output> : null}
          {financials.isError ? <ProjectLoadError retry={() => void financials.refetch()} /> : null}
          {financials.data ? (
            <ProjectExpenseList expenses={financials.data.expenses} projectId={estimateId} />
          ) : null}
        </CardContent>
      </Card>
    </>
  )
}

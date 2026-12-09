import { Button, Card, CardContent, CardHeader, CardTitle, toast } from '@doscientos/ui'
import { useState } from 'react'

import { can, useSession } from '@/features/auth'
import { formatEuros, parseEuros } from '@/shared/domain/money'
import type { LedgerEntry } from '@/shared/domain/types'
import { todayInMadrid } from '@/shared/lib/date-range'
import { newId, synchronizeStoreSaves, updateTenantData, useTenantData } from '@/shared/store/store'
import { TextField } from '@/shared/ui/form'

export function ProjectExpensesPanel({ estimateId }: { estimateId: string }) {
  const session = useSession()
  const { tenant, ledger } = useTenantData()
  const canWrite = can(session?.role, 'ledger:write')
  const [open, setOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [date, setDate] = useState(todayInMadrid())
  const [concept, setConcept] = useState('')
  const [category, setCategory] = useState('Materiales')
  const [amount, setAmount] = useState('')
  const [vatRate, setVatRate] = useState(String(tenant.defaultVatRate))
  const projectExpenses = ledger
    .filter((entry) => entry.kind === 'expense' && entry.estimateId === estimateId)
    .sort((a, b) => b.date.localeCompare(a.date))

  async function addExpense() {
    const cents = parseEuros(amount)
    const vat = Number(vatRate.replace(',', '.'))
    if (
      saving ||
      !concept.trim() ||
      !category.trim() ||
      !Number.isSafeInteger(cents) ||
      cents <= 0 ||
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
      amountCents: cents,
      vatRate: Math.round(vat * 100) / 100,
      estimateId,
      milestoneId: null,
    }
    setSaving(true)
    updateTenantData((data) => ({ ...data, ledger: [entry, ...data.ledger] }))
    try {
      await synchronizeStoreSaves()
      toast.success('Gasto asociado al proyecto')
      setConcept('')
      setCategory('Materiales')
      setAmount('')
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
                label="Importe con IVA (€)"
                placeholder="0,00"
                value={amount}
                onChange={setAmount}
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
            <div className="flex justify-end">
              <Button isDisabled={saving} onPress={() => void addExpense()}>
                {saving ? 'Guardando…' : 'Guardar gasto'}
              </Button>
            </div>
          </div>
        ) : null}
        {projectExpenses.length === 0 ? (
          <p className="text-muted-foreground text-sm">Todavía no hay gastos asociados.</p>
        ) : (
          <ul className="divide-border divide-y rounded-lg border">
            {projectExpenses.map((expense) => (
              <li
                key={expense.id}
                className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm"
              >
                <div>
                  <p className="font-medium">{expense.concept}</p>
                  <p className="text-muted-foreground">
                    {expense.date} · {expense.category}
                  </p>
                </div>
                <span className="font-medium tabular-nums">{formatEuros(expense.amountCents)}</span>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}

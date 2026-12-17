import {
  Badge,
  Button,
  ConfirmDialog,
  IconButton,
  Input,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Tabs,
  TabsList,
  TabsTrigger,
  toast,
} from '@doscientos/ui'
import { ArrowsSplit, Paperclip, PencilSimple, Plus, Trash } from '@phosphor-icons/react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useSearch } from '@tanstack/react-router'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import {
  applyReceiptSuggestion,
  type ReceiptSuggestion,
  ReceiptAiReview,
  resetReceiptAutofill,
  useAiAccess,
  type ReceiptMaterialSuggestion,
  type ReceiptFields,
} from '@/features/ai'
import { consumePurchaseHandoff } from '@/features/ai/application/purchase-handoff'
import { useSession } from '@/features/auth'
import { saveCatalogItems } from '@/features/catalog/application/catalog-actions'
import { prepareCatalogImports } from '@/features/catalog/application/catalog-import'
import { listInventory, receiveInventory } from '@/features/catalog/application/inventory-actions'
import { useModuleEnabled } from '@/features/product-modules'
import { SupplierInvoicesPage } from '@/features/supplier-invoices'
import { quarterlyVat } from '@/shared/domain/csv'
import { ledgerNetCents, ledgerVatCents } from '@/shared/domain/estimate'
import { formLimits } from '@/shared/domain/form-limits'
import { parseLedgerVatBreakdown } from '@/shared/domain/ledger-vat'
import { formatEuros, parseEuros } from '@/shared/domain/money'
import type { CatalogItem, LedgerEntry, LedgerKind, TenantData } from '@/shared/domain/types'
import { todayInMadrid } from '@/shared/lib/date-range'
import {
  currentTenantData,
  newId,
  synchronizeStoreSaves,
  updateTenantData,
  useSaveStatus,
  useTenantData,
} from '@/shared/store/store'
import { ContentError, ContentLoading } from '@/shared/ui/content-states'
import { DashboardPageHeading } from '@/shared/ui/dashboard-layout-editor'
import { fieldIcons } from '@/shared/ui/field-icons'
import { FilterDisclosure } from '@/shared/ui/filter-disclosure'
import { FormField, SelectField, TextField } from '@/shared/ui/form'
import { FormDrawer } from '@/shared/ui/form-drawer'
import { ImportDialog } from '@/shared/ui/import-dialog'
import { EmptyPanel } from '@/shared/ui/page-states'
import { TableColumnsCells, TableColumnsHeader, useTableColumns } from '@/shared/ui/table-columns'
import { TableTotalsFooter, TableTotalsLine } from '@/shared/ui/table-totals-footer'
import { TablePagination, useServerPagination } from '@/shared/ui/use-pagination'
import { WorkspacePageTabs } from '@/shared/ui/workspace-page-chrome'

import { accountingProjectsQuery } from '../application/accounting-project-queries'
import {
  hasProtectedLedgerHistory,
  listProtectedIncomeLedgerEntryIds,
} from '../application/expense-allocation-actions'
import {
  listLedgerAttachments,
  uploadLedgerAttachment,
  type PendingLedgerAttachment,
} from '../application/ledger-attachment-actions'
import { saveLedgerEntry } from '../application/ledger-entry-actions'
import { ledgerImportSchema, ledgerKeys } from '../application/ledger-import'
import { listLedgerEntries, listLedgerEntriesForExport } from '../application/ledger-list-actions'
import { ledgerSummaryStorageKey } from '../application/ledger-summary-preferences'
import { validLedgerPaidOn } from '../domain/ledger-payment-date'
import { ledgerEntriesInQuarter, ledgerQuarterOptions } from '../domain/ledger-quarter'
import { ExpenseAllocationDialog } from './expense-allocation-dialog'
import { LedgerAttachmentsDialog } from './ledger-attachments-dialog'
import { LedgerEntryDates } from './ledger-entry-dates'
import { LedgerSummary, useLedgerSummaryEditor } from './ledger-summary'
import { ledgerTabs, type LedgerTab } from './ledger-tabs'
import { LedgerVatFields } from './ledger-vat-fields'
import { PaymentCalendar } from './payment-calendar'
import { useLedgerExports } from './use-ledger-exports'

const today = () => new Date().toISOString().slice(0, 10)
const receiptDefaults = (kind: LedgerKind, defaultVatRate: number): ReceiptFields => ({
  kind,
  date: today(),
  concept: '',
  category: kind === 'expense' ? 'Materiales' : 'Ingresos',
  amount: '',
  vatRate: String(defaultVatRate),
  counterpartyName: '',
  counterpartyTaxId: '',
  documentNumber: '',
  vatLines: [],
})
const ledgerTabLabels: Record<LedgerTab, string> = {
  resumen: 'Resumen',
  apuntes: 'Apuntes',
  ingresos: 'Ingresos',
  gastos: 'Gastos',
  iva: 'IVA trimestral',
  calendario: 'Calendario contable',
  recibidas: 'Facturas recibidas',
}

const ledgerColumns = [
  { id: 'date', label: 'Fecha' },
  { id: 'document', label: 'Nº factura' },
  { id: 'concept', label: 'Concepto', required: true },
  { id: 'kind', label: 'Tipo' },
  { id: 'net', label: 'Base', headClassName: 'text-right' },
  { id: 'vat', label: 'IVA', headClassName: 'text-right' },
  { id: 'total', label: 'Total', headClassName: 'text-right' },
] as const

function FiscalDetails({ entry }: { entry: LedgerEntry }) {
  if (
    !entry.counterpartyName &&
    !entry.counterpartyTaxId &&
    !entry.documentNumber &&
    !entry.vatBreakdown?.length
  )
    return null
  return (
    <details className="text-muted-foreground mt-1 text-xs">
      <summary className="cursor-pointer">Datos fiscales</summary>
      {entry.counterpartyName ? (
        <p>
          {entry.kind === 'expense' ? 'Proveedor' : 'Cliente'}: {entry.counterpartyName}
        </p>
      ) : null}
      {entry.counterpartyTaxId ? <p>NIF: {entry.counterpartyTaxId}</p> : null}
      {entry.documentNumber ? <p>Documento: {entry.documentNumber}</p> : null}
      {entry.vatBreakdown?.map((line, index) => (
        <p key={index}>
          IVA {line.rate} % · Base {formatEuros(line.baseCents)} · Cuota{' '}
          {formatEuros(line.vatCents)}
        </p>
      ))}
    </details>
  )
}

export function LedgerPage() {
  const { ledger, tenant } = useTenantData()
  const session = useSession()
  const isAdmin = session?.tenantId === tenant.id && session?.role === 'admin'
  const storageKey = ledgerSummaryStorageKey(tenant.id, session?.userId ?? 'anonymous')
  return (
    <LedgerContent
      key={`${storageKey}:${isAdmin}`}
      ledger={ledger}
      tenant={tenant}
      isAdmin={isAdmin}
      storageKey={storageKey}
    />
  )
}

function LedgerContent({
  ledger,
  tenant,
  isAdmin,
  storageKey,
}: Pick<TenantData, 'ledger' | 'tenant'> & { isAdmin: boolean; storageKey: string }) {
  const session = useSession()
  const aiAccess = useAiAccess(tenant.id, isAdmin ? session?.userId : undefined)
  const procurement = useModuleEnabled(tenant.id, 'procurement')
  const columns = useTableColumns('apuntes', ledgerColumns)
  const navigate = useNavigate()
  const search = useSearch({ from: '/contabilidad' })
  const requestedTab = search.tab
  const tab = requestedTab ?? 'apuntes'
  const isList = tab === 'apuntes' || tab === 'ingresos' || tab === 'gastos'
  const saveStatus = useSaveStatus()
  const queryClient = useQueryClient()
  const [fromDate, setFromDate] = useState('')
  const [toDate, setToDate] = useState('')
  const [category, setCategory] = useState('')
  const [counterparty, setCounterparty] = useState('')
  const [projectFilter, setProjectFilter] = useState(search.project ?? '')
  useEffect(() => setProjectFilter(search.project ?? ''), [search.project])
  const projectsQuery = useQuery({
    ...accountingProjectsQuery(tenant.id),
    enabled: isList,
  })
  const [quarterKey, setQuarterKey] = useState('')
  const query = search.q ?? ''
  const setQuery = (q: string) =>
    void navigate({
      to: '/contabilidad',
      search: { ...(requestedTab ? { tab: requestedTab } : {}), ...(q ? { q } : {}) },
      replace: true,
    })
  // Both kinds active = 'all'. Turning one off leaves the other; at least one stays on.
  const [kindFilter, setKindFilter] = useState<'all' | LedgerKind>('all')
  const otherKind = (kind: LedgerKind): LedgerKind => (kind === 'income' ? 'expense' : 'income')
  const effectiveKindFilter =
    tab === 'ingresos' ? 'income' : tab === 'gastos' ? 'expense' : kindFilter
  const relevantEntries = ledger.filter(
    (entry) => effectiveKindFilter === 'all' || entry.kind === effectiveKindFilter,
  )
  const categories = [
    ...new Set(relevantEntries.map((entry) => entry.category).filter(Boolean)),
  ].sort()
  const counterparties = [
    ...new Set(
      relevantEntries
        .map((entry) => entry.counterpartyName)
        .filter((name): name is string => Boolean(name)),
    ),
  ].sort()
  const periodOptions = ledgerQuarterOptions(
    relevantEntries
      .filter((entry) => /^\d{4}-\d{2}-\d{2}$/.test(entry.date))
      .map((entry) => Number(entry.date.slice(0, 4)))
      .filter((year) => year >= 1000),
  )
  const selectedQuarter = periodOptions.find(({ year, quarter }) => {
    const start = `${year}-${String((quarter - 1) * 3 + 1).padStart(2, '0')}-01`
    const end = new Date(Date.UTC(year, quarter * 3, 0)).toISOString().slice(0, 10)
    return start === fromDate && end === toDate
  })?.value
  const [dialogOpen, setDialogOpen] = useState(false)
  const [paidOn, setPaidOn] = useState('')
  const paymentDateLimit = todayInMadrid()
  const [editing, setEditing] = useState<LedgerEntry | null>(null)
  const [importOpen, setImportOpen] = useState(false)
  const [toDelete, setToDelete] = useState<LedgerEntry | null>(null)
  const [toAllocate, setToAllocate] = useState<LedgerEntry | null>(null)
  const [receipt, setReceipt] = useState<File | null>(null)
  const [receiptMaterials, setReceiptMaterials] = useState<ReceiptMaterialSuggestion[]>([])
  const [receiptSelections, setReceiptSelections] = useState<Record<number, string>>({})
  const [receiptCreateChoices, setReceiptCreateChoices] = useState<Set<number>>(() => new Set())
  const [addMaterialsToStock, setAddMaterialsToStock] = useState(true)
  const inventoryQuery = useQuery({
    queryKey: ['inventory', tenant.id],
    queryFn: () => listInventory(tenant.id),
    enabled: dialogOpen && procurement && isAdmin,
  })
  const { catalog } = useTenantData()
  const [analyzingReceipt, setAnalyzingReceipt] = useState(false)
  const editedReceiptFields = useRef(new Set<keyof ReceiptFields>())
  const [adding, setAdding] = useState(false)
  const [receiptProgress, setReceiptProgress] = useState<number | null>(null)
  const receiptUploadController = useRef<AbortController | null>(null)
  useEffect(() => () => receiptUploadController.current?.abort(), [])
  const [attachments, setAttachments] = useState<{
    entry: LedgerEntry
    pending: PendingLedgerAttachment | null
  } | null>(null)
  const [stockRetry, setStockRetry] = useState<{
    operationId: string
    items: CatalogItem[]
    rows: { catalogItemId: string; quantity: number; lineKey: string }[]
  } | null>(null)
  const [form, setForm] = useState<ReceiptFields>(() =>
    receiptDefaults('expense', tenant.defaultVatRate),
  )
  const purchaseHandoffHandled = useRef(false)

  // Consume the one-shot handoff written by Lía before opening the existing review form.
  useEffect(() => {
    if (!search.purchase) {
      purchaseHandoffHandled.current = false
      return
    }
    if (purchaseHandoffHandled.current) return
    purchaseHandoffHandled.current = true
    const handoff = consumePurchaseHandoff()
    void navigate({ to: '/contabilidad', search: { tab: 'gastos' }, replace: true })
    if (!isAdmin) {
      toast.error('Tu usuario no puede registrar gastos.')
      return
    }
    if (!handoff) {
      toast.error('No se pudo recuperar la compra preparada por Lía. Vuelve a adjuntar el ticket.')
      return
    }
    const suggestion: ReceiptSuggestion = handoff.suggestion
    setPaidOn('')
    setForm(applyReceiptSuggestion(receiptDefaults('expense', tenant.defaultVatRate), suggestion))
    setReceipt(handoff.file)
    setReceiptMaterials(suggestion.materials ?? [])
    setReceiptSelections({})
    setReceiptCreateChoices(new Set())
    setAddMaterialsToStock(true)
    setDialogOpen(true)
  }, [isAdmin, navigate, search.purchase, tenant.defaultVatRate])

  const reversedDates = Boolean(fromDate && toDate && fromDate > toDate)
  const filterKey = JSON.stringify([
    fromDate,
    toDate,
    category,
    counterparty,
    projectFilter,
    effectiveKindFilter,
    query.trim(),
  ])
  const pager = useServerPagination(filterKey)
  const entriesQuery = useQuery({
    queryKey: ['ledger-list', tenant.id, filterKey, pager.page, pager.pageSize],
    enabled: isList && !reversedDates,
    queryFn: () =>
      listLedgerEntries(tenant.id, {
        page: pager.page - 1,
        pageSize: pager.pageSize,
        month: '',
        fromDate,
        toDate,
        category,
        counterparty,
        ...(projectFilter ? { projectId: projectFilter } : {}),
        kind: effectiveKindFilter,
        query,
      }),
  })
  const setPageTotal = pager.setTotal
  useEffect(() => {
    if (entriesQuery.data) setPageTotal(entriesQuery.data.count)
  }, [entriesQuery.data, setPageTotal])
  const visible = entriesQuery.data?.items ?? []
  const protectedIncomeIdsQuery = useQuery({
    queryKey: ['protected-income-ledger', tenant.id, visible.map((entry) => entry.id)],
    enabled: isList && isAdmin && visible.some((entry) => entry.kind === 'income'),
    queryFn: () =>
      listProtectedIncomeLedgerEntryIds(
        tenant.id,
        visible.filter((entry) => entry.kind === 'income').map((entry) => entry.id),
      ),
  })
  const protectedIncomeIds = protectedIncomeIdsQuery.data ?? new Set<string>()
  const allEntriesQuery = useQuery({
    queryKey: ['ledger-list', tenant.id, 'filtered-total', filterKey],
    enabled: isList && !reversedDates && (entriesQuery.data?.count ?? 0) > 0,
    queryFn: () =>
      listLedgerEntriesForExport(tenant.id, {
        month: '',
        fromDate,
        toDate,
        category,
        counterparty,
        ...(projectFilter ? { projectId: projectFilter } : {}),
        kind: effectiveKindFilter,
        query,
      }),
  })
  const ledgerTotals = useMemo(() => {
    const entries = allEntriesQuery.data ?? []
    return {
      net: entries.reduce((sum, entry) => sum + ledgerNetCents(entry), 0),
      vat: entries.reduce((sum, entry) => sum + ledgerVatCents(entry), 0),
      total: entries.reduce((sum, entry) => sum + entry.amountCents, 0),
    }
  }, [allEntriesQuery.data])
  const ledgerTotalValues =
    allEntriesQuery.isError || allEntriesQuery.data === undefined
      ? (() => {
          const message = allEntriesQuery.isError
            ? 'No se pudo calcular el total'
            : 'Calculando total…'
          return { net: message, vat: message, total: message }
        })()
      : {
          net: formatEuros(ledgerTotals.net),
          vat: formatEuros(ledgerTotals.vat),
          total: formatEuros(ledgerTotals.total),
        }
  const orderedEntries = useMemo(
    () => [...ledger].sort((a, b) => b.date.localeCompare(a.date)),
    [ledger],
  )
  const quarters = useMemo(() => quarterlyVat(ledger), [ledger])
  const vatTotals = useMemo(
    () => ({
      collected: quarters.reduce((sum, q) => sum + q.collected, 0),
      paid: quarters.reduce((sum, q) => sum + q.paid, 0),
      toPay: quarters.reduce((sum, q) => sum + q.toPay, 0),
    }),
    [quarters],
  )
  const quarterOptions = useMemo(
    () => ledgerQuarterOptions(quarters.map(({ year }) => year)),
    [quarters],
  )
  const quarter = quarterOptions.find(({ value }) => value === quarterKey) ?? null
  const summaryEntries = useMemo(
    () => (quarter ? ledgerEntriesInQuarter(orderedEntries, quarter) : orderedEntries),
    [orderedEntries, quarter],
  )
  const summary = useLedgerSummaryEditor(storageKey, isAdmin)
  const { exportAction, downloadBook } = useLedgerExports({
    tenant,
    canExportDatasets: isAdmin,
    period: quarter?.value ?? '',
    entries: summaryEntries,
    quarters,
  })
  const vatExport = exportAction('vat')
  const breakdown = form.vatLines.length
    ? parseLedgerVatBreakdown(form.vatLines, parseEuros(form.amount))
    : null
  const validVat =
    form.vatLines.length > 0
      ? breakdown !== null
      : !!form.vatRate.trim() &&
        Number.isFinite(Number(form.vatRate.replace(',', '.'))) &&
        Number(form.vatRate.replace(',', '.')) >= 0 &&
        Number(form.vatRate.replace(',', '.')) <= 100

  const openAdd = useCallback(
    (kind: LedgerKind) => {
      setEditing(null)
      setPaidOn('')
      editedReceiptFields.current.clear()
      setReceipt(null)
      setReceiptMaterials([])
      setReceiptSelections({})
      setReceiptCreateChoices(new Set())
      setAddMaterialsToStock(true)
      setForm(receiptDefaults(kind, tenant.defaultVatRate))
      setDialogOpen(true)
    },
    [tenant.defaultVatRate],
  )

  const newEntry = search.nuevo === 'supplier' ? undefined : search.nuevo
  const handledNewEntry = useRef<LedgerKind | null>(null)
  useEffect(() => {
    if (!newEntry) {
      handledNewEntry.current = null
      return
    }
    if (handledNewEntry.current === newEntry) return
    handledNewEntry.current = newEntry
    // A deep link opens the form, never creates a record or replaces an open form.
    if (isAdmin && !dialogOpen) openAdd(newEntry)
    void navigate({
      to: '/contabilidad',
      search: { tab: 'apuntes', ...(query ? { q: query } : {}) },
      replace: true,
    })
  }, [dialogOpen, isAdmin, navigate, newEntry, openAdd, query])

  async function openEdit(entry: LedgerEntry) {
    try {
      if (
        entry.amountCents <= 0 ||
        entry.milestoneId ||
        (await hasProtectedLedgerHistory(tenant.id, entry.id, entry.kind))
      ) {
        toast.error(
          entry.kind === 'income'
            ? 'No se puede modificar un ingreso ya facturado.'
            : 'Este gasto está vinculado a un historial financiero y no se puede modificar.',
        )
        return
      }
    } catch (error) {
      toast.error('No se pudo comprobar el historial del movimiento', {
        description: error instanceof Error ? error.message : 'Inténtalo de nuevo.',
      })
      return
    }
    setEditing(entry)
    setPaidOn(entry.paidOn ?? '')
    setReceipt(null)
    setReceiptMaterials([])
    setForm({
      kind: entry.kind,
      date: entry.date,
      concept: entry.concept,
      category: entry.category,
      amount: (entry.amountCents / 100).toFixed(2),
      vatRate: String(entry.vatRate),
      counterpartyName: entry.counterpartyName ?? '',
      counterpartyTaxId: entry.counterpartyTaxId ?? '',
      documentNumber: entry.documentNumber ?? '',
      vatLines: (entry.vatBreakdown ?? []).map((line) => ({
        rate: String(line.rate),
        base: (line.baseCents / 100).toFixed(2),
        vat: (line.vatCents / 100).toFixed(2),
      })),
    })
    setDialogOpen(true)
  }

  function resetAutofill() {
    const edited = new Set(editedReceiptFields.current)
    setForm((current) =>
      resetReceiptAutofill(current, receiptDefaults(current.kind, tenant.defaultVatRate), edited),
    )
  }

  async function add() {
    const amountCents = parseEuros(form.amount)
    const vatRate = Number(form.vatRate.replace(',', '.'))
    if (
      adding ||
      analyzingReceipt ||
      !form.concept.trim() ||
      form.concept.trim().length > formLimits.ledgerConcept ||
      form.category.trim().length > formLimits.ledgerCategory ||
      amountCents <= 0 ||
      amountCents > formLimits.monetaryAmount * 100 ||
      !validVat ||
      (form.kind === 'expense' && !validLedgerPaidOn(paidOn, todayInMadrid())) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(form.date)
    )
      return
    const entry: LedgerEntry = {
      id: editing?.id ?? newId(),
      tenantId: tenant.id,
      kind: form.kind,
      date: form.date,
      ...(form.kind === 'expense' && (paidOn || editing?.paidOn) ? { paidOn: paidOn || null } : {}),
      concept: form.concept.trim(),
      category: form.category.trim(),
      amountCents,
      vatRate: breakdown?.[0]?.rate ?? Math.round(vatRate * 100) / 100,
      ...(breakdown ? { vatBreakdown: breakdown } : {}),
      ...(form.counterpartyName.trim() ? { counterpartyName: form.counterpartyName.trim() } : {}),
      ...(form.counterpartyTaxId.trim()
        ? { counterpartyTaxId: form.counterpartyTaxId.trim() }
        : {}),
      ...(form.documentNumber.trim() ? { documentNumber: form.documentNumber.trim() } : {}),
      estimateId: editing?.estimateId ?? null,
      milestoneId: editing?.milestoneId ?? null,
    }
    if (editing) {
      setAdding(true)
      try {
        if (await hasProtectedLedgerHistory(tenant.id, editing.id, editing.kind)) {
          toast.error('Este movimiento tiene historial financiero y ya no se puede modificar aquí.')
          return
        }
        await saveLedgerEntry(entry, queryClient)
        setDialogOpen(false)
        setEditing(null)
        toast.success('Movimiento actualizado')
      } catch (error) {
        toast.error('No se pudo guardar el movimiento', {
          description: error instanceof Error ? error.message : 'Inténtalo de nuevo.',
        })
      } finally {
        setAdding(false)
      }
      return
    }
    const save = saveLedgerEntry(entry, queryClient)
    const pending = receipt && isAdmin ? { id: newId(), file: receipt } : null
    const receive =
      form.kind === 'expense' && procurement && isAdmin && addMaterialsToStock
        ? receiptMaterials
            .map((material, index) => ({ material, index }))
            .filter(({ material }) => material.quantity !== null)
        : []
    let retrySnapshot: typeof stockRetry = null
    let expenseSaved = false
    let stockStarted = false
    let stockComplete = false
    let unitSkipped = 0
    if (pending || receive.length) {
      const upload = new AbortController()
      receiptUploadController.current = upload
      setAdding(true)
      try {
        await save
        expenseSaved = true
        if (currentTenantData()?.tenant.id === entry.tenantId) {
          if (receive.length) {
            const candidates = receive.map(({ material, index }) => {
              const selectedId = receiptSelections[index]
              const match = receiptCreateChoices.has(index)
                ? undefined
                : selectedId
                  ? catalog.find((item) => item.id === selectedId)
                  : catalog.find(
                      (item) =>
                        (material.reference &&
                          item.sku.trim().toLocaleLowerCase('es') ===
                            material.reference.toLocaleLowerCase('es')) ||
                        item.name.trim().toLocaleLowerCase('es') ===
                          material.name.toLocaleLowerCase('es'),
                    )
              return { material, match }
            })
            const materialKey = (material: ReceiptMaterialSuggestion) =>
              material.reference
                ? `ref:${material.reference.trim().toLocaleLowerCase('es')}`
                : `name:${material.name.trim().toLocaleLowerCase('es')}`
            const uniqueToCreate = new Map<string, ReceiptMaterialSuggestion>()
            for (const { material, match } of candidates) {
              if (!match && !uniqueToCreate.has(materialKey(material)))
                uniqueToCreate.set(materialKey(material), material)
            }
            const creationRows = [...uniqueToCreate.entries()]
            const toCreate = creationRows.map(([, material]) => ({
              name: material.name,
              sku: material.reference ?? '',
              kind: 'material' as const,
              category: 'Materiales',
              unit: material.unit ?? 'ud',
              unitPriceCents: null,
            }))
            const newItems = prepareCatalogImports(toCreate, catalog, tenant.id, newId)
            if (newItems.length) await saveCatalogItems(tenant.id, newItems, true)
            const newByName = new Map<string, CatalogItem>()
            creationRows.forEach(([key], index) => {
              const item = newItems[index]
              if (item) newByName.set(key, item)
            })
            const operationId = entry.id
            const groupedRows = new Map<string, NonNullable<typeof stockRetry>['rows'][number]>()
            for (const { material, match } of candidates) {
              const item = match ?? newByName.get(materialKey(material))
              if (!item || material.quantity === null) continue
              if (
                material.unit === null ||
                item.unit.trim().toLocaleLowerCase('es') !==
                  material.unit.trim().toLocaleLowerCase('es')
              ) {
                unitSkipped += 1
                continue
              }
              const prior = groupedRows.get(item.id)
              groupedRows.set(item.id, {
                catalogItemId: item.id,
                quantity: (prior?.quantity ?? 0) + material.quantity,
                lineKey: item.id,
              })
            }
            const retryRows = [...groupedRows.values()]
            retrySnapshot = { operationId, items: newItems, rows: retryRows }
            stockStarted = retryRows.length > 0
            for (const row of retryRows) {
              await receiveInventory({
                tenantId: tenant.id,
                catalogItemId: row.catalogItemId,
                quantity: row.quantity,
                supplierId: null,
                operationId,
                lineKey: row.lineKey,
              })
            }
            stockComplete = true
            await queryClient.invalidateQueries({ queryKey: ['inventory', tenant.id] })
          }
          if (pending && session?.userId && !upload.signal.aborted) {
            await uploadLedgerAttachment(entry, pending, {
              userId: session.userId,
              signal: upload.signal,
              onProgress: (sent, total) =>
                setReceiptProgress(Math.min(99, Math.floor((100 * sent) / total))),
            })
          }
          if (unitSkipped) {
            toast.success('Gasto guardado y stock compatible actualizado', {
              description: `${unitSkipped} línea${unitSkipped === 1 ? '' : 's'} sin sumar: la unidad no se reconoció o no coincide con el catálogo.`,
            })
          } else {
            toast.success(
              receive.length
                ? 'Gasto guardado y stock actualizado'
                : pending
                  ? 'Apunte y factura guardados'
                  : 'Gasto guardado',
            )
          }
        }
      } catch (error) {
        if (stockStarted && !stockComplete && retrySnapshot) {
          setStockRetry(retrySnapshot)
          toast.error('El gasto se guardó, pero no se completó el stock', {
            description: error instanceof Error ? error.message : 'Vuelve a revisar la compra.',
          })
        }
        if (!expenseSaved) {
          toast.error('No se pudo guardar el gasto', {
            description: error instanceof Error ? error.message : 'Inténtalo de nuevo.',
          })
        }
        if (expenseSaved && pending && currentTenantData()?.tenant.id === entry.tenantId) {
          setAttachments({ entry, pending })
          if (stockComplete || !stockStarted)
            toast.error('El gasto se guardó, pero no se adjuntó la factura')
        }
      } finally {
        receiptUploadController.current = null
        setReceiptProgress(null)
        setAdding(false)
      }
    } else {
      setAdding(true)
      try {
        await save
      } catch (error) {
        toast.error('No se pudo guardar el apunte', {
          description: error instanceof Error ? error.message : 'Inténtalo de nuevo.',
        })
        return
      } finally {
        setAdding(false)
      }
    }
    editedReceiptFields.current.clear()
    setReceiptMaterials([])
    setReceiptSelections({})
    setReceiptCreateChoices(new Set())
    setForm(receiptDefaults(form.kind, tenant.defaultVatRate))
    setPaidOn('')
    setReceipt(null)
    setDialogOpen(false)
  }

  async function retryStockUpdate() {
    if (!stockRetry || adding) return
    setAdding(true)
    try {
      if (stockRetry.items.length) await saveCatalogItems(tenant.id, stockRetry.items, true)
      for (const row of stockRetry.rows) {
        await receiveInventory({
          tenantId: tenant.id,
          catalogItemId: row.catalogItemId,
          quantity: row.quantity,
          supplierId: null,
          operationId: stockRetry.operationId,
          lineKey: row.lineKey,
        })
      }
      await queryClient.invalidateQueries({ queryKey: ['inventory', tenant.id] })
      setStockRetry(null)
      toast.success('Stock actualizado')
    } catch (error) {
      toast.error('No se pudo completar el stock', {
        description: error instanceof Error ? error.message : 'Puedes volver a intentarlo.',
      })
    } finally {
      setAdding(false)
    }
  }

  async function confirmDeletion(entry: LedgerEntry) {
    try {
      const hasHistory = await hasProtectedLedgerHistory(tenant.id, entry.id, entry.kind)
      if (hasHistory) {
        toast.error('Este asiento tiene historial financiero y no se puede eliminar')
        return
      }
      if (isAdmin && (await listLedgerAttachments(entry)).length > 0) {
        toast.error('Quita las facturas antes de eliminar el apunte')
        setAttachments({ entry, pending: null })
        return
      }
    } catch (error) {
      toast.error('No se pudo comprobar el historial del asiento', {
        description: error instanceof Error ? error.message : 'Inténtalo de nuevo.',
      })
      return
    }
    setToDelete(entry)
  }

  function attachmentButton(entry: LedgerEntry) {
    if (!isAdmin) return null
    return (
      <IconButton
        label="Justificantes"
        variant="outline"
        onPress={() => setAttachments({ entry, pending: null })}
      >
        <Paperclip aria-hidden="true" className="size-4" />
      </IconButton>
    )
  }

  function allocateButton(entry: LedgerEntry) {
    if (entry.kind !== 'expense' || !isAdmin) return null
    return (
      <IconButton
        label="Imputar"
        variant="outline"
        isDisabled={saveStatus.state !== 'saved'}
        onPress={() => setToAllocate(entry)}
      >
        <ArrowsSplit aria-hidden="true" className="size-4" />
      </IconButton>
    )
  }

  function editButton(entry: LedgerEntry) {
    const editable =
      entry.kind !== 'income' ||
      (protectedIncomeIdsQuery.isSuccess && !protectedIncomeIds.has(entry.id))
    if (!isAdmin || !editable) return null
    return (
      <IconButton label="Modificar" variant="outline" onPress={() => void openEdit(entry)}>
        <PencilSimple aria-hidden="true" className="size-4" />
      </IconButton>
    )
  }

  function deleteButton(entry: LedgerEntry) {
    return (
      <IconButton
        label="Eliminar"
        variant="ghost"
        className="text-destructive"
        onPress={() => void confirmDeletion(entry)}
      >
        <Trash aria-hidden="true" className="size-4" />
      </IconButton>
    )
  }

  return (
    <div className="space-y-6">
      {stockRetry ? (
        <div className="border-warning/30 bg-warning/10 flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3">
          <p className="text-sm">
            El gasto está guardado. Falta completar la entrada de materiales en el inventario.
          </p>
          <Button
            type="button"
            variant="outline"
            isDisabled={adding}
            onPress={() => void retryStockUpdate()}
          >
            {adding ? 'Actualizando…' : 'Completar stock'}
          </Button>
        </div>
      ) : null}
      <DashboardPageHeading
        title="Contabilidad"
        editor={tab === 'resumen' ? summary.editor : undefined}
        actions={
          tab === 'recibidas' ? undefined : (
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onPress={() => openAdd('income')}>
                <Plus aria-hidden="true" className="size-4" /> Añadir ingreso
              </Button>
              <Button onPress={() => openAdd('expense')}>
                <Plus aria-hidden="true" className="size-4" /> Añadir gasto
              </Button>
            </div>
          )
        }
      />

      <WorkspacePageTabs>
        <Tabs
          selectedKey={tab}
          onSelectionChange={(key) => {
            setCategory('')
            setCounterparty('')
            void navigate({
              to: '/contabilidad',
              search: { ...(search.q ? { q: search.q } : {}), tab: key as LedgerTab },
            })
          }}
        >
          <TabsList aria-label="Secciones de contabilidad">
            {ledgerTabs.map((id) => (
              <TabsTrigger key={id} id={id}>
                {ledgerTabLabels[id]}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      </WorkspacePageTabs>

      {tab === 'recibidas' && isAdmin ? (
        <SupplierInvoicesPage
          key={tenant.id}
          tenantId={tenant.id}
          newInvoice={search.nuevo === 'supplier'}
          projectId={search.project ?? ''}
          onClearCreation={() =>
            void navigate({ to: '/contabilidad', search: { tab: 'recibidas' } })
          }
        />
      ) : null}

      {tab === 'calendario' ? (
        <PaymentCalendar
          key={tenant.id}
          tenantId={tenant.id}
          defaultVatRate={tenant.defaultVatRate}
        />
      ) : null}

      {tab === 'resumen' ? (
        <LedgerSummary
          layout={summary}
          entries={summaryEntries}
          quarter={quarter}
          exportAction={exportAction}
          onImport={() => setImportOpen(true)}
          periodFilter={
            <div className="border-border/70 bg-card flex flex-wrap items-center gap-3 rounded-xl border px-4 py-3">
              <div className="min-w-0 flex-1 basis-56">
                <p className="text-sm font-medium">Periodo del resumen</p>
                <p className="text-muted-foreground text-xs">
                  Limita el resumen y el CSV al trimestre elegido. Sin trimestre, cada gráfico puede
                  tener su propio periodo.
                </p>
              </div>
              <SelectField
                label="Trimestre del resumen"
                hideLabel
                searchable={false}
                value={quarter?.value ?? ''}
                options={[{ value: '', label: 'Todos los trimestres' }, ...quarterOptions]}
                onChange={setQuarterKey}
              />
            </div>
          }
        />
      ) : null}

      {tab === 'iva' ? (
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold">IVA por trimestre (modelo 303)</h2>
              <p className="text-muted-foreground text-sm">
                Cálculo con todos los apuntes, independiente del periodo seleccionado en el libro.
                Un resultado negativo es IVA a compensar.
              </p>
            </div>
            {quarters.length ? (
              <Button variant="outline" onPress={vatExport.run}>
                Exportar IVA trimestral
              </Button>
            ) : null}
          </div>
          {quarters.length ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Trimestre</TableHead>
                  <TableHead className="text-right">Repercutido</TableHead>
                  <TableHead className="text-right">Soportado</TableHead>
                  <TableHead className="text-right">A ingresar</TableHead>
                  <TableHead className="text-right">Para la gestoría</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {quarters.map((q) => (
                  <TableRow key={q.key}>
                    <TableCell>{q.key}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatEuros(q.collected)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{formatEuros(q.paid)}</TableCell>
                    <TableCell className="text-right font-medium tabular-nums">
                      {formatEuros(q.toPay)}
                    </TableCell>
                    <TableCell className="text-right">
                      <Button
                        variant="ghost"
                        onPress={() => downloadBook(ledgerEntriesInQuarter(ledger, q), q.key)}
                      >
                        Libro del trimestre
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
              <TableTotalsFooter
                columnIds={['trimestre', 'repercutido', 'soportado', 'aIngresar', 'gestoria']}
                label="Total"
                totals={[
                  { columnId: 'repercutido', value: formatEuros(vatTotals.collected) },
                  { columnId: 'soportado', value: formatEuros(vatTotals.paid) },
                  { columnId: 'aIngresar', value: formatEuros(vatTotals.toPay) },
                ]}
                hasActionsColumn={false}
              />
            </Table>
          ) : (
            <div className="border-border bg-card rounded-xl border p-6 text-center">
              <p className="font-medium">Aún no hay datos de IVA trimestral</p>
              <p className="text-muted-foreground mt-1 text-sm">
                Cuando registres ingresos o gastos con IVA aparecerán aquí los trimestres y el CSV
                para tu gestoría.
              </p>
            </div>
          )}
        </section>
      ) : null}

      {isList ? (
        <section className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold">
                {tab === 'ingresos' ? 'Ingresos' : tab === 'gastos' ? 'Gastos' : 'Movimientos'}
              </h2>
              <p className="text-muted-foreground text-sm">
                Consulta ingresos y gastos en el mismo libro y filtra por tipo.
              </p>
            </div>
            <p className="text-muted-foreground text-sm tabular-nums">
              {pager.total} {pager.total === 1 ? 'apunte' : 'apuntes'}
            </p>
          </div>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <Input
              type="search"
              aria-label="Buscar apuntes"
              maxLength={formLimits.searchQuery}
              placeholder="Buscar concepto, categoría o fecha…"
              className="sm:max-w-sm sm:flex-1"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
            {tab === 'apuntes' ? (
              <div role="group" aria-label="Filtrar por tipo" className="flex gap-1">
                {(
                  [
                    ['income', 'Ingresos'],
                    ['expense', 'Gastos'],
                  ] as const
                ).map(([kind, label]) => {
                  const active = kindFilter === 'all' || kindFilter === kind
                  return (
                    <Button
                      key={kind}
                      aria-pressed={active}
                      variant={active ? 'secondary' : 'outline'}
                      onPress={() => setKindFilter(kindFilter === 'all' ? otherKind(kind) : 'all')}
                    >
                      {label}
                    </Button>
                  )
                })}
              </div>
            ) : null}
            <SelectField
              label="Filtrar por proyecto"
              hideLabel
              className="sm:w-64"
              value={projectFilter}
              options={[
                { value: '', label: 'Todos los proyectos' },
                ...(projectsQuery.data ?? []).map((project) => ({
                  value: project.id,
                  label: `${project.number} · ${project.title}`,
                })),
              ]}
              onChange={(value) => {
                setProjectFilter(value)
                void navigate({
                  to: '/contabilidad',
                  search: {
                    tab: 'apuntes',
                    ...(search.q ? { q: search.q } : {}),
                    ...(value ? { project: value } : {}),
                  },
                  replace: true,
                })
              }}
            />
            <FilterDisclosure
              context={
                tab === 'gastos' ? 'gastos' : tab === 'ingresos' ? 'ingresos' : 'movimientos'
              }
              activeCount={
                Number(Boolean(fromDate || toDate)) +
                Number(Boolean(category)) +
                Number(Boolean(counterparty)) +
                Number(Boolean(projectFilter))
              }
            >
              <SelectField
                label={
                  tab === 'gastos'
                    ? 'Proveedor'
                    : tab === 'ingresos'
                      ? 'Cliente'
                      : 'Cliente o proveedor'
                }
                value={counterparty}
                onChange={setCounterparty}
                options={[
                  { value: '', label: 'Todos' },
                  ...counterparties.map((name) => ({ value: name, label: name })),
                ]}
              />
              <SelectField
                label="Categoría"
                value={category}
                onChange={setCategory}
                options={[
                  { value: '', label: 'Todas las categorías' },
                  ...categories.map((name) => ({ value: name, label: name })),
                ]}
              />
              <SelectField
                label="Trimestre"
                value={selectedQuarter ?? (fromDate || toDate ? 'custom' : 'all')}
                options={[
                  { value: 'all', label: 'Todos los periodos' },
                  ...periodOptions,
                  ...(!selectedQuarter && (fromDate || toDate)
                    ? [{ value: 'custom', label: 'Fechas personalizadas' }]
                    : []),
                ]}
                onChange={(value) => {
                  if (value === 'custom') return
                  const quarter = periodOptions.find((option) => option.value === value)
                  setFromDate(
                    quarter
                      ? `${quarter.year}-${String((quarter.quarter - 1) * 3 + 1).padStart(2, '0')}-01`
                      : '',
                  )
                  setToDate(
                    quarter
                      ? new Date(Date.UTC(quarter.year, quarter.quarter * 3, 0))
                          .toISOString()
                          .slice(0, 10)
                      : '',
                  )
                }}
              />
              <FormField label="Fecha desde">
                <Input
                  type="date"
                  value={fromDate}
                  onChange={(event) => setFromDate(event.target.value)}
                />
              </FormField>
              <FormField label="Fecha hasta">
                <Input
                  type="date"
                  value={toDate}
                  onChange={(event) => setToDate(event.target.value)}
                />
              </FormField>
            </FilterDisclosure>
            {query ||
            fromDate ||
            toDate ||
            category ||
            counterparty ||
            projectFilter ||
            (tab === 'apuntes' && kindFilter !== 'all') ? (
              <Button
                variant="ghost"
                size="sm"
                onPress={() => {
                  setQuery('')
                  setKindFilter('all')
                  setFromDate('')
                  setToDate('')
                  setCategory('')
                  setCounterparty('')
                  setProjectFilter('')
                }}
              >
                Limpiar filtros
              </Button>
            ) : null}
          </div>
          {reversedDates ? (
            <p role="alert" className="text-destructive text-sm">
              La fecha desde no puede ser posterior a la fecha hasta.
            </p>
          ) : null}
        </section>
      ) : null}

      <ImportDialog
        open={importOpen}
        onClose={() => setImportOpen(false)}
        schema={ledgerImportSchema}
        existingKeys={ledgerKeys(ledger)}
        onImport={(values) => {
          updateTenantData((data) => ({
            ...data,
            ledger: [
              ...values.map((v) => ({ id: newId(), tenantId: data.tenant.id, ...v })),
              ...data.ledger,
            ],
          }))
          void synchronizeStoreSaves().then(
            () =>
              Promise.all([
                queryClient.invalidateQueries({ queryKey: ['ledger-list', tenant.id] }),
                queryClient.invalidateQueries({ queryKey: ['accounting-projects', tenant.id] }),
              ]),
            () => undefined,
          )
        }}
      />

      <FormDrawer
        open={dialogOpen}
        onOpenChange={(open) => {
          setDialogOpen(open)
          if (!open) {
            setPaidOn('')
            setReceipt(null)
            setAnalyzingReceipt(false)
            resetAutofill()
          }
        }}
        title={`${editing ? 'Modificar' : 'Añadir'} ${form.kind === 'expense' ? 'gasto' : 'ingreso'}`}
        description="Registra la operación y revisa los datos de la factura."
        submitLabel={
          receiptProgress !== null
            ? `Subiendo factura… ${receiptProgress} %`
            : adding
              ? 'Guardando…'
              : editing
                ? 'Guardar cambios'
                : form.kind === 'expense'
                  ? 'Añadir gasto'
                  : 'Añadir ingreso'
        }
        isSubmitting={adding}
        isDirty={!!receipt || (form.kind === 'expense' && paidOn !== (editing?.paidOn ?? ''))}
        submitDisabled={
          analyzingReceipt ||
          !form.concept.trim() ||
          form.concept.trim().length > formLimits.ledgerConcept ||
          form.category.trim().length > formLimits.ledgerCategory ||
          parseEuros(form.amount) <= 0 ||
          parseEuros(form.amount) > formLimits.monetaryAmount * 100 ||
          !validVat ||
          (form.kind === 'expense' && !validLedgerPaidOn(paidOn, paymentDateLimit))
        }
        onSubmit={() => void add()}
      >
        {isAdmin && dialogOpen && !editing ? (
          <ReceiptAiReview
            tenantId={tenant.id}
            file={receipt}
            canAnalyze={aiAccess.data === true}
            checkingAccess={aiAccess.isPending && aiAccess.fetchStatus === 'fetching'}
            onBusyChange={setAnalyzingReceipt}
            onAnalysisStart={resetAutofill}
            onFileChange={(file) => {
              setReceipt(file)
              resetAutofill()
            }}
            onApply={(suggestion) => {
              const edited = new Set(editedReceiptFields.current)
              setReceiptMaterials(suggestion.materials ?? [])
              setReceiptSelections({})
              setReceiptCreateChoices(new Set())
              setForm((current) => applyReceiptSuggestion(current, suggestion, edited))
            }}
          />
        ) : null}
        <LedgerEntryDates
          date={form.date}
          onDateChange={(date) => {
            editedReceiptFields.current.add('date')
            setForm((current) => ({ ...current, date }))
          }}
          payment={
            form.kind === 'expense'
              ? {
                  value: paidOn,
                  onChange: setPaidOn,
                  max: paymentDateLimit,
                  invalid: !validLedgerPaidOn(paidOn, paymentDateLimit),
                }
              : undefined
          }
        />
        <TextField
          label="Importe con IVA (€)"
          maxLength={18}
          placeholder="0,00"
          icon={fieldIcons.euro}
          value={form.amount}
          onChange={(amount) => {
            editedReceiptFields.current.add('amount')
            setForm((current) => ({ ...current, amount }))
          }}
        />
        <TextField
          label="Concepto"
          minLength={2}
          maxLength={formLimits.ledgerConcept}
          placeholder="Ej. Compra de material en Leroy Merlin"
          value={form.concept}
          onChange={(concept) => {
            editedReceiptFields.current.add('concept')
            setForm((current) => ({ ...current, concept }))
          }}
        />
        <TextField
          label="Categoría"
          maxLength={formLimits.ledgerCategory}
          placeholder="Ej. Materiales"
          icon={fieldIcons.tag}
          value={form.category}
          onChange={(category) => {
            editedReceiptFields.current.add('category')
            setForm((current) => ({ ...current, category }))
          }}
        />
        <TextField
          label={form.kind === 'expense' ? 'Proveedor' : 'Cliente'}
          placeholder="Nombre o razón social"
          maxLength={200}
          value={form.counterpartyName}
          onChange={(counterpartyName) => {
            editedReceiptFields.current.add('counterpartyName')
            setForm((current) => ({ ...current, counterpartyName }))
          }}
        />
        <TextField
          label={form.kind === 'expense' ? 'NIF del proveedor' : 'NIF del cliente'}
          placeholder="NIF"
          maxLength={40}
          value={form.counterpartyTaxId}
          onChange={(counterpartyTaxId) => {
            editedReceiptFields.current.add('counterpartyTaxId')
            setForm((current) => ({ ...current, counterpartyTaxId }))
          }}
        />
        <TextField
          label="Número de factura"
          placeholder="Número del documento"
          maxLength={100}
          value={form.documentNumber}
          onChange={(documentNumber) => {
            editedReceiptFields.current.add('documentNumber')
            setForm((current) => ({ ...current, documentNumber }))
          }}
        />
        {!form.vatLines.length ? (
          <TextField
            label="IVA %"
            type="number"
            min={0}
            max={100}
            step="0.01"
            placeholder="21"
            icon={fieldIcons.percent}
            helper="Entre 0 y 100. El importe ya incluye este IVA."
            value={form.vatRate}
            onChange={(vatRate) => {
              editedReceiptFields.current.add('vatRate')
              setForm((current) => ({ ...current, vatRate }))
            }}
          />
        ) : null}
        <p className="text-muted-foreground text-xs">
          Este formulario no desglosa retenciones ni otros cargos. Si la factura los incluye, el
          cálculo del IVA puede ser incorrecto.
        </p>
        {form.vatLines.length ? (
          <>
            <LedgerVatFields
              lines={form.vatLines}
              onChange={(vatLines) => {
                editedReceiptFields.current.add('vatLines')
                setForm((current) => ({ ...current, vatLines }))
              }}
            />
            {!validVat ? (
              <p role="alert" className="text-destructive text-sm">
                Completa el desglose: la suma de bases y cuotas debe coincidir con el importe total.
              </p>
            ) : null}
          </>
        ) : (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onPress={() => {
              editedReceiptFields.current.add('vatLines')
              setForm((current) => ({
                ...current,
                vatLines: [{ rate: current.vatRate, base: '', vat: '' }],
              }))
            }}
          >
            Desglosar varios tipos de IVA
          </Button>
        )}
        {receiptMaterials.length > 0 && procurement && form.kind === 'expense' ? (
          <section
            className="border-border bg-muted/30 space-y-3 rounded-xl border p-3"
            aria-label="Materiales de la compra"
          >
            <label className="flex min-h-11 items-center gap-3 text-sm font-medium">
              <input
                type="checkbox"
                checked={addMaterialsToStock}
                onChange={(event) => setAddMaterialsToStock(event.target.checked)}
              />
              Añadir materiales de esta compra al inventario
            </label>
            {addMaterialsToStock
              ? receiptMaterials.map((material, index) => {
                  const referenceMatch = material.reference
                    ? catalog.find(
                        (item) =>
                          item.sku.trim().toLocaleLowerCase('es') ===
                          material.reference?.toLocaleLowerCase('es'),
                      )
                    : undefined
                  const nameMatch = catalog.find(
                    (item) =>
                      item.name.trim().toLocaleLowerCase('es') ===
                      material.name.toLocaleLowerCase('es'),
                  )
                  const match = referenceMatch ?? nameMatch
                  const choices = catalog.filter((item) => item.kind === 'material')
                  return (
                    <div
                      key={`${material.reference ?? material.name}-${index}`}
                      className="grid gap-2 rounded-lg border p-3"
                    >
                      <p className="text-sm font-medium">
                        {material.name}
                        {material.reference ? ` · Ref. ${material.reference}` : ''}
                      </p>
                      <SelectField
                        label="Material de catálogo"
                        value={receiptSelections[index] ?? match?.id ?? '__new__'}
                        onChange={(id) => {
                          setReceiptSelections((current) => ({
                            ...current,
                            [index]: id === '__new__' ? '' : id,
                          }))
                          setReceiptCreateChoices((current) => {
                            const next = new Set(current)
                            if (id === '__new__') next.add(index)
                            else next.delete(index)
                            return next
                          })
                        }}
                        options={[
                          { value: '__new__', label: `Crear «${material.name}»` },
                          ...choices.map((item) => ({
                            value: item.id,
                            label: `${item.name}${item.sku ? ` · ${item.sku}` : ''}`,
                          })),
                        ]}
                      />
                      <TextField
                        label={`Cantidad recibida (${material.unit ?? 'ud'})`}
                        placeholder="No reconocida"
                        value={material.quantity === null ? '' : String(material.quantity)}
                        onChange={(value) =>
                          setReceiptMaterials((current) =>
                            current.map((item, row) =>
                              row === index
                                ? {
                                    ...item,
                                    quantity:
                                      /^\d+(?:[.,]\d{1,3})?$/.test(value) &&
                                      Number(value.replace(',', '.')) > 0
                                        ? Number(value.replace(',', '.'))
                                        : null,
                                  }
                                : item,
                            ),
                          )
                        }
                      />
                      <p className="text-muted-foreground text-xs">
                        {material.netUnitCostCents === null
                          ? 'Coste de compra no identificado.'
                          : `Coste detectado: ${formatEuros(material.netUnitCostCents)} por unidad sin IVA.`}{' '}
                        El precio de venta del catálogo no se modificará.
                        {match
                          ? ' Se sumará a su stock actual.'
                          : ' Se creará sin precio de venta.'}
                      </p>
                    </div>
                  )
                })
              : null}
            {inventoryQuery.isError ? (
              <p role="alert" className="text-destructive text-sm">
                No se pudo consultar el inventario; vuelve a intentarlo.
              </p>
            ) : null}
          </section>
        ) : null}
      </FormDrawer>

      {isList && !reversedDates ? (
        visible.length === 0 ? (
          entriesQuery.isPending ? (
            <ContentLoading label="Cargando apuntes…" layout="rows" />
          ) : entriesQuery.isError ? (
            <ContentError
              title="No se pudieron cargar los apuntes"
              onRetry={() => entriesQuery.refetch()}
            />
          ) : (
            <EmptyPanel
              icon={ledger.length === 0 ? fieldIcons.euro : fieldIcons.search}
              title={
                ledger.length === 0
                  ? 'Aún no hay movimientos'
                  : 'No hay movimientos para estos filtros'
              }
              description={
                ledger.length === 0
                  ? 'Añade un ingreso o gasto para empezar.'
                  : 'Prueba con otro periodo o limpia los filtros.'
              }
            >
              {ledger.length === 0 ? (
                <Button onPress={() => openAdd(tab === 'ingresos' ? 'income' : 'expense')}>
                  {tab === 'ingresos' ? 'Añadir ingreso' : 'Añadir gasto'}
                </Button>
              ) : (
                <Button
                  variant="outline"
                  onPress={() => {
                    setFromDate('')
                    setToDate('')
                    setCategory('')
                    setCounterparty('')
                    setKindFilter('all')
                    setQuery('')
                  }}
                >
                  Limpiar filtros
                </Button>
              )}
            </EmptyPanel>
          )
        ) : (
          <>
            <ul className="space-y-3 md:hidden">
              {visible.map((entry) => (
                <li
                  key={entry.id}
                  className="border-border bg-card space-y-3 rounded-lg border p-4 shadow-(--ui-shadow-hairline)"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-medium">{entry.concept}</p>
                      <p className="text-muted-foreground text-xs">
                        {entry.date} · {entry.category}
                      </p>
                      <FiscalDetails entry={entry} />
                    </div>
                    <p className="shrink-0 text-right font-semibold tabular-nums">
                      {(entry.kind === 'income' ? entry.amountCents > 0 : entry.amountCents < 0)
                        ? '+'
                        : '−'}
                      {formatEuros(Math.abs(entry.amountCents))}
                      <span className="text-muted-foreground block text-xs font-normal">
                        Base {formatEuros(ledgerNetCents(entry))}
                      </span>
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Badge
                      variant={
                        entry.kind === 'income' && entry.amountCents > 0 ? 'success' : 'danger'
                      }
                    >
                      {entry.kind === 'income'
                        ? entry.amountCents < 0
                          ? 'Reembolso'
                          : 'Ingreso'
                        : entry.amountCents < 0
                          ? 'Abono de proveedor'
                          : 'Gasto'}
                    </Badge>
                    {attachmentButton(entry)}
                    {allocateButton(entry)}
                    {editButton(entry)}
                    {deleteButton(entry)}
                  </div>
                </li>
              ))}
            </ul>
            <TableTotalsLine
              label="Total"
              totals={[
                { columnId: 'net', value: ledgerTotalValues.net },
                { columnId: 'total', value: ledgerTotalValues.total },
              ]}
              className="md:hidden"
            />

            <Table containerClassName="max-md:hidden">
              <TableHeader>
                <TableRow>
                  <TableColumnsHeader columns={columns} tableName="apuntes" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {visible.map((entry) => (
                  <TableRow key={entry.id}>
                    <TableColumnsCells
                      columns={columns}
                      cells={{
                        date: <TableCell className="tabular-nums">{entry.date}</TableCell>,
                        document: (
                          <TableCell className="tabular-nums">
                            {entry.documentNumber ?? '—'}
                          </TableCell>
                        ),
                        concept: (
                          <TableCell>
                            {entry.concept}
                            <div className="text-muted-foreground text-xs">{entry.category}</div>
                            <FiscalDetails entry={entry} />
                          </TableCell>
                        ),
                        kind: (
                          <TableCell>
                            <Badge
                              variant={
                                entry.kind === 'income' && entry.amountCents > 0
                                  ? 'success'
                                  : 'danger'
                              }
                            >
                              {entry.kind === 'income'
                                ? entry.amountCents < 0
                                  ? 'Reembolso'
                                  : 'Ingreso'
                                : entry.amountCents < 0
                                  ? 'Abono de proveedor'
                                  : 'Gasto'}
                            </Badge>
                          </TableCell>
                        ),
                        net: (
                          <TableCell className="text-right tabular-nums">
                            {formatEuros(ledgerNetCents(entry))}
                          </TableCell>
                        ),
                        vat: (
                          <TableCell className="text-right tabular-nums">
                            {formatEuros(ledgerVatCents(entry))}
                          </TableCell>
                        ),
                        total: (
                          <TableCell className="text-right font-medium tabular-nums">
                            {formatEuros(entry.amountCents)}
                          </TableCell>
                        ),
                      }}
                    />
                    <TableCell className="text-right">
                      <div className="inline-flex items-center gap-1">
                        {attachmentButton(entry)}
                        {allocateButton(entry)}
                        {editButton(entry)}
                        {deleteButton(entry)}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
              <TableTotalsFooter
                columnIds={columns.visible.map((column) => column.id)}
                label="Total"
                totals={[
                  { columnId: 'net', value: ledgerTotalValues.net },
                  { columnId: 'vat', value: ledgerTotalValues.vat },
                  { columnId: 'total', value: ledgerTotalValues.total },
                ]}
              />
            </Table>
            <TablePagination controller={pager} noun="apuntes" />
          </>
        )
      ) : null}

      <ExpenseAllocationDialog entry={toAllocate} onClose={() => setToAllocate(null)} />
      {isAdmin && session?.userId && attachments?.entry.tenantId === tenant.id ? (
        <LedgerAttachmentsDialog
          key={attachments.entry.id}
          entry={attachments.entry}
          userId={session.userId}
          initialFile={attachments.pending}
          onClose={() => setAttachments(null)}
        />
      ) : null}

      <ConfirmDialog
        open={toDelete !== null}
        onOpenChange={(open) => {
          if (!open) setToDelete(null)
        }}
        title="¿Eliminar apunte?"
        description={toDelete ? `«${toDelete.concept}» se borrará del libro.` : null}
        confirmLabel="Eliminar"
        destructive
        onConfirm={() => {
          if (!toDelete) return
          const id = toDelete.id
          updateTenantData((d) => ({ ...d, ledger: d.ledger.filter((l) => l.id !== id) }))
          void synchronizeStoreSaves().then(
            () =>
              Promise.all([
                queryClient.invalidateQueries({ queryKey: ['ledger-list', tenant.id] }),
                queryClient.invalidateQueries({ queryKey: ['accounting-projects', tenant.id] }),
              ]),
            (error: unknown) =>
              toast.error('No se pudo eliminar el movimiento', {
                description: error instanceof Error ? error.message : 'Inténtalo de nuevo.',
              }),
          )
          setToDelete(null)
        }}
      />
    </div>
  )
}

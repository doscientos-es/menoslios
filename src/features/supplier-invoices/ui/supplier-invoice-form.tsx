import { Button, Card, CardContent, CardHeader, CardTitle } from '@doscientos/ui'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useRef, useState } from 'react'

import { useAiAccess } from '@/features/ai'
import { useSession } from '@/features/auth'
import { listSuppliers } from '@/features/catalog'
import { formatEuros } from '@/shared/domain/money'
import { receiptUpload } from '@/shared/domain/upload-file'
import { moveDays } from '@/shared/lib/date-range'
import { useTenantData } from '@/shared/store/store'
import { SelectField, TextField } from '@/shared/ui/form'
import { UploadFileField } from '@/shared/ui/upload-file-field'

import {
  invalidateSupplierInvoices,
  type SupplierInvoice,
  enqueueSupplierInvoiceOcr,
  listRectificationOriginals,
  listSupplierProfiles,
  loadSupplierOcr,
  registerSupplierInvoice,
  saveSupplierDraft,
  supplierPreviewUrl,
  uploadSupplierOriginal,
} from '../application/supplier-invoice-actions'
import {
  draftSchema,
  emptyDraft,
  registrationFromDraft,
  type InvoiceDraft,
} from '../domain/supplier-invoice'
import { SupplierFiscalFields, SupplierInvoiceLines } from './supplier-fiscal-fields'
import { SupplierOcrReview } from './supplier-ocr-review'

const originals = { ...receiptUpload, maxMiB: 6 }
const types = [
  { value: 'ordinary', label: 'Ordinaria' },
  { value: 'simplified', label: 'Simplificada' },
  { value: 'difference', label: 'Rectificativa por diferencias' },
  { value: 'replacement', label: 'Rectificativa por sustitución' },
] as const
const documentFields = [
  ['taxCountry', 'País fiscal (ISO)', 'ES', 2],
  ['taxId', 'NIF del proveedor', 'Identificación fiscal', 40],
  ['number', 'Número de factura', 'Serie y número', 100],
  ['concept', 'Concepto', 'Descripción de la compra', 200],
  ['category', 'Categoría', 'Categoría del gasto', 120],
] as const
const dateFields = [
  ['issueDate', 'Fecha de emisión'],
  ['accountingDate', 'Fecha contable'],
  ['operationDate', 'Fecha de operación'],
  ['receivedDate', 'Fecha de recepción'],
] as const

export function SupplierInvoiceForm({
  tenantId,
  invoice,
  projectId,
  onClose,
}: {
  tenantId: string
  invoice: SupplierInvoice | null
  projectId: string
  onClose: () => void
}) {
  const { estimates, ledger, catalog, tenant } = useTenantData()
  const session = useSession()
  const ai = useAiAccess(tenantId, session?.userId)
  const client = useQueryClient()
  const [id] = useState(() => invoice?.id ?? crypto.randomUUID())
  const version = useRef(invoice?.version ?? 0)
  const [stored, setStored] = useState(Boolean(invoice))
  const [draft, setDraft] = useState<InvoiceDraft>(() =>
    draftSchema.catch(emptyDraft(projectId)).parse(invoice?.draft),
  )
  const [file, setFile] = useState<File | null>(null)
  const [preview, setPreview] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [originalQuery, setOriginalQuery] = useState('')
  const [discardPrompt, setDiscardPrompt] = useState(false)
  const locked = useRef(false)
  const suppliers = useQuery({
    queryKey: ['suppliers', tenantId],
    queryFn: () => listSuppliers(tenantId),
  })
  const profiles = useQuery({
    queryKey: ['supplier-invoices', tenantId, 'profiles'],
    queryFn: () => listSupplierProfiles(tenantId),
  })
  const rectifying = draft.documentType === 'difference' || draft.documentType === 'replacement'
  const originalOptions = useQuery({
    queryKey: ['supplier-invoices', tenantId, 'originals', draft.supplierId, originalQuery],
    queryFn: () => listRectificationOriginals(tenantId, draft.supplierId, originalQuery),
    enabled: rectifying && !!draft.supplierId,
  })
  const ocr = useQuery({
    queryKey: ['supplier-invoices', tenantId, 'ocr', id],
    queryFn: () => loadSupplierOcr(tenantId, id),
    enabled: !!draft.original,
    refetchInterval: (query) =>
      query.state.data?.some((job) => job.status === 'queued' || job.status === 'processing')
        ? 3000
        : false,
  })
  const job = ocr.data?.find(
    (item) => item.supplier_invoice_documents?.storage_path === draft.original?.path,
  )
  const profile = profiles.data?.find((row) => row.supplier_id === draft.supplierId)

  function patch(change: Partial<InvoiceDraft>) {
    setDraft((current) => ({ ...current, confirmed: false, ...change }))
  }
  async function perform(action: () => Promise<void>) {
    if (locked.current) return
    locked.current = true
    setPending(true)
    setError('')
    try {
      await action()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Inténtalo de nuevo.')
    } finally {
      locked.current = false
      setPending(false)
    }
  }
  async function persistOriginal() {
    if (version.current === 0) {
      version.current = await saveSupplierDraft(tenantId, id, 0, draft)
      setStored(true)
      invalidateSupplierInvoices(client, tenantId)
    }
    if (!file) return draft
    const original = await uploadSupplierOriginal(tenantId, id, file)
    const next = { ...draft, original }
    version.current = await saveSupplierDraft(tenantId, id, version.current, next)
    setDraft(next)
    setFile(null)
    return next
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{invoice ? 'Revisar borrador' : 'Nueva factura recibida'}</CardTitle>
      </CardHeader>
      <CardContent>
        <fieldset disabled={pending} className="@container min-w-0 space-y-6">
          <div className="grid gap-4 @min-[34rem]:grid-cols-2">
            <SelectField
              label="Proveedor"
              value={draft.supplierId}
              isDisabled={pending}
              placeholder={
                suppliers.isPending ? 'Cargando proveedores…' : 'Selecciona un proveedor'
              }
              options={(suppliers.data ?? [])
                .filter(
                  (supplier) =>
                    supplier.id === draft.supplierId ||
                    !profiles.data?.some(
                      (row) => row.supplier_id === supplier.id && row.archived_at,
                    ),
                )
                .map((supplier) => ({ value: supplier.id, label: supplier.name }))}
              onChange={(supplierId) => {
                const selected = profiles.data?.find(
                  (candidate) => candidate.supplier_id === supplierId,
                )
                patch({
                  supplierId,
                  originalIds: [],
                  taxId: selected?.tax_id ?? '',
                  taxCountry: selected?.tax_country ?? 'ES',
                  category: selected?.expense_category ?? draft.category,
                  terms:
                    selected && draft.terms.length === 1 && !draft.terms[0]?.amount
                      ? [{ date: moveDays(draft.issueDate, selected.payment_days), amount: '' }]
                      : draft.terms,
                })
              }}
            />
            <SelectField
              label="Tipo de documento"
              value={draft.documentType}
              isDisabled={pending}
              options={[...types]}
              onChange={(value) => {
                const type = types.find((candidate) => candidate.value === value)
                if (type) patch({ documentType: type.value, originalIds: [], existingEntryId: '' })
              }}
            />
            {documentFields.map(([key, label, placeholder, maxLength]) => (
              <TextField
                key={key}
                label={label}
                value={draft[key]}
                placeholder={placeholder}
                maxLength={maxLength}
                onChange={(value) => patch({ [key]: value })}
              />
            ))}
            {dateFields.map(([key, label]) => (
              <TextField
                key={key}
                label={label}
                value={draft[key]}
                type="date"
                placeholder="dd/mm/aaaa"
                onChange={(value) => patch({ [key]: value })}
              />
            ))}
            <TextField
              label="Periodo fiscal"
              type="month"
              value={draft.taxPeriod || draft.accountingDate.slice(0, 7)}
              placeholder="aaaa-mm"
              onChange={(taxPeriod) => patch({ taxPeriod })}
            />
            <SelectField
              label="Proyecto del gasto directo"
              value={draft.projectId || 'none'}
              isDisabled={pending}
              placeholder="Gasto general"
              options={[
                { value: 'none', label: 'Gasto general' },
                ...estimates.map((project) => ({ value: project.id, label: project.title })),
              ]}
              onChange={(value) => patch({ projectId: value === 'none' ? '' : value })}
            />
            {!rectifying ? (
              <SelectField
                label="Apunte histórico de la fecha contable"
                value={draft.existingEntryId || 'none'}
                isDisabled={pending}
                options={[
                  { value: 'none', label: 'Crear un apunte' },
                  ...ledger
                    .filter(
                      (entry) =>
                        entry.kind === 'expense' &&
                        !entry.supplierFiscal &&
                        (entry.date === draft.accountingDate || entry.id === draft.existingEntryId),
                    )
                    .map((entry) => ({
                      value: entry.id,
                      label: entry.concept + ' · ' + formatEuros(entry.amountCents),
                    })),
                ]}
                onChange={(value) => {
                  const entry = ledger.find((candidate) => candidate.id === value)
                  patch({
                    existingEntryId: entry?.id ?? '',
                    reviewedHistoricExport: false,
                    projectId: entry ? (entry.estimateId ?? '') : draft.projectId,
                  })
                }}
              />
            ) : null}
          </div>
          {draft.existingEntryId ? (
            <label className="flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                checked={draft.reviewedHistoricExport}
                onChange={(event) => patch({ reviewedHistoricExport: event.target.checked })}
              />
              He revisado la conciliación si el gasto ya se envió en un lote anterior.
            </label>
          ) : null}
          {suppliers.isError || profiles.isError ? (
            <p role="alert">No se pudieron cargar las fichas de proveedor.</p>
          ) : null}
          <Link
            to="/proveedores"
            target="_blank"
            rel="noopener"
            className="text-primary inline-flex min-h-10 items-center text-sm font-medium underline-offset-4 hover:underline"
          >
            Gestionar contactos de proveedores
          </Link>
          {profile?.archived_at ? (
            <p role="alert" className="text-sm">
              El proveedor está archivado.
            </p>
          ) : null}
          {rectifying ? (
            <section className="space-y-3 rounded-lg border p-3">
              <TextField
                label="Motivo de rectificación"
                value={draft.reason}
                maxLength={500}
                placeholder="Motivo indicado en la rectificativa"
                onChange={(reason) => patch({ reason })}
              />
              <TextField
                label="Buscar número de original"
                value={originalQuery}
                placeholder="Número"
                maxLength={100}
                onChange={setOriginalQuery}
              />
              <SelectField
                label="Añadir original"
                value=""
                isDisabled={pending || !draft.supplierId || draft.originalIds.length >= 30}
                options={(originalOptions.data ?? [])
                  .filter((item) => !draft.originalIds.includes(item.id))
                  .map((item) => ({
                    value: item.id,
                    label: item.number + ' · ' + item.issue_date,
                  }))}
                onChange={(value) => patch({ originalIds: [...draft.originalIds, value] })}
              />
              {originalOptions.isError ? (
                <p role="alert">No se pudieron consultar las facturas originales.</p>
              ) : null}
              {draft.originalIds.map((key) => (
                <Button
                  key={key}
                  type="button"
                  variant="outline"
                  size="sm"
                  isDisabled={pending}
                  onPress={() =>
                    patch({ originalIds: draft.originalIds.filter((current) => current !== key) })
                  }
                >
                  Quitar{' '}
                  {originalOptions.data?.find((row) => row.id === key)?.number ?? key.slice(0, 8)}
                </Button>
              ))}
              <p className="text-muted-foreground text-sm">
                {draft.documentType === 'replacement'
                  ? 'Introduce los importes correctos del documento. Los vencimientos corresponden al ajuste calculado respecto a los originales.'
                  : 'Introduce los importes incrementales con signo. Los abonos quedan disponibles como crédito.'}
              </p>
            </section>
          ) : null}
          <section className="space-y-3 border-t pt-4" aria-label="Documento original">
            <UploadFileField
              label="Original de la factura"
              rules={originals}
              file={file}
              disabled={pending}
              onChange={(selected) => {
                setFile(selected)
                setPreview('')
                patch({})
              }}
            />
            {draft.original ? (
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-sm break-all">{draft.original.name}</p>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  isDisabled={pending}
                  onPress={() =>
                    void perform(async () => {
                      if (draft.original) setPreview(await supplierPreviewUrl(draft.original.path))
                    })
                  }
                >
                  Preparar vista del original
                </Button>
                {preview ? (
                  <a
                    href={preview}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-primary inline-flex min-h-10 items-center text-sm font-medium underline-offset-4 hover:underline"
                  >
                    Abrir original
                  </a>
                ) : null}
              </div>
            ) : null}
            {preview && draft.original?.path.endsWith('.pdf') ? (
              <iframe
                title="Documento original de la factura"
                src={preview}
                sandbox=""
                loading="lazy"
                className="h-80 w-full rounded-md border"
              />
            ) : null}
            {preview && !draft.original?.path.endsWith('.pdf') ? (
              <img
                alt="Documento original de la factura"
                src={preview}
                className="max-h-80 max-w-full object-contain"
              />
            ) : null}
            {(file || draft.original) && ai.data ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                isDisabled={
                  pending || (!file && (job?.status === 'processing' || job?.status === 'queued'))
                }
                onPress={() =>
                  void perform(async () => {
                    const replace = !!file
                    const next = await persistOriginal()
                    if (!next.original) return
                    await enqueueSupplierInvoiceOcr(
                      tenantId,
                      id,
                      next.original,
                      !replace && job?.status === 'failed',
                    )
                    await ocr.refetch()
                  })
                }
              >
                {job?.status === 'failed' && !file
                  ? 'Reintentar lectura'
                  : 'Solicitar lectura con IA'}
              </Button>
            ) : null}
            {job && !file ? (
              <output className="block text-sm" aria-live="polite">
                {job.status === 'queued'
                  ? 'Documento en cola.'
                  : job.status === 'processing'
                    ? 'Leyendo documento…'
                    : job.status === 'failed'
                      ? 'Lectura fallida. Puedes continuar el alta manual.'
                      : 'Lectura disponible.'}
              </output>
            ) : null}
            {job?.result && !file ? (
              <SupplierOcrReview
                result={job.result}
                draft={draft}
                recipientTaxId={tenant.taxId}
                apply={setDraft}
              />
            ) : null}
          </section>

          <SupplierFiscalFields
            rows={draft.taxes}
            disabled={pending}
            onChange={(taxes) => patch({ taxes })}
          />
          <SupplierInvoiceLines
            rows={draft.lines}
            disabled={pending}
            onChange={(lines) => patch({ lines })}
            materials={catalog
              .filter((item) => item.kind === 'material')
              .map((item) => ({ id: item.id, name: item.name, unit: item.unit }))}
          />
          <div className="space-y-2 border-t pt-4">
            <TextField
              label="Total del documento (€)"
              value={draft.total}
              placeholder="0,00"
              inputMode="decimal"
              onChange={(total) => patch({ total })}
            />
            <label className="flex gap-2 text-sm">
              <input
                type="checkbox"
                checked={draft.cashBasis}
                onChange={(event) => patch({ cashBasis: event.target.checked })}
              />{' '}
              Criterio de caja · requiere revisión fiscal
            </label>
            <label className="flex gap-2 text-sm">
              <input
                type="checkbox"
                checked={draft.capitalGood}
                onChange={(event) => patch({ capitalGood: event.target.checked })}
              />{' '}
              Bien de inversión · requiere revisión fiscal
            </label>
          </div>
          <section className="space-y-3 border-t pt-4" aria-label="Vencimientos">
            <h3 className="font-medium">Vencimientos</h3>
            {draft.terms.map((term, index) => (
              <div
                key={index}
                className="grid items-end gap-3 border-b py-3 @min-[32rem]:grid-cols-[1fr_1fr_auto]"
              >
                <TextField
                  label="Fecha de vencimiento"
                  type="date"
                  value={term.date}
                  placeholder="dd/mm/aaaa"
                  onChange={(date) =>
                    patch({
                      terms: draft.terms.map((row, i) => (i === index ? { ...row, date } : row)),
                    })
                  }
                />
                <TextField
                  label="Importe exigible (€)"
                  value={term.amount}
                  placeholder="0,00"
                  inputMode="decimal"
                  onChange={(amount) =>
                    patch({
                      terms: draft.terms.map((row, i) => (i === index ? { ...row, amount } : row)),
                    })
                  }
                />
                <Button
                  type="button"
                  variant="outline"
                  isDisabled={pending}
                  onPress={() => patch({ terms: draft.terms.filter((_, i) => i !== index) })}
                >
                  Quitar plazo {index + 1}
                </Button>
              </div>
            ))}
            {draft.terms.length < 36 ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                isDisabled={pending}
                onPress={() =>
                  patch({
                    terms: [
                      ...draft.terms,
                      { date: moveDays(draft.issueDate, profile?.payment_days ?? 0), amount: '' },
                    ],
                  })
                }
              >
                Añadir plazo
              </Button>
            ) : null}
          </section>
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              checked={draft.confirmed}
              onChange={(event) => patch({ confirmed: event.target.checked })}
            />{' '}
            He comprobado el destinatario, los importes y el tratamiento fiscal contra el original.
          </label>
          {error ? (
            <p className="text-destructive text-sm" role="alert">
              {error}
            </p>
          ) : null}
          {pending ? <output className="block text-sm">Procesando…</output> : null}
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              isDisabled={pending || !draft.confirmed}
              onPress={() =>
                void perform(async () => {
                  registrationFromDraft(draft)
                  const next = await persistOriginal()
                  await registerSupplierInvoice(
                    tenantId,
                    id,
                    version.current,
                    registrationFromDraft(next),
                  )
                  invalidateSupplierInvoices(client, tenantId, true)
                  onClose()
                })
              }
            >
              Registrar factura
            </Button>
            <Button
              type="button"
              variant="outline"
              isDisabled={pending}
              onPress={() =>
                void perform(async () => {
                  const hasDraft = version.current > 0
                  const next = await persistOriginal()
                  if (hasDraft && !file)
                    version.current = await saveSupplierDraft(tenantId, id, version.current, next)
                  invalidateSupplierInvoices(client, tenantId)
                  onClose()
                })
              }
            >
              Guardar borrador
            </Button>
            <Button type="button" variant="ghost" isDisabled={pending} onPress={onClose}>
              Cerrar
            </Button>
            {stored ? (
              <Button
                type="button"
                variant="ghost"
                isDisabled={pending}
                onPress={() => setDiscardPrompt(!discardPrompt)}
              >
                Descartar borrador
              </Button>
            ) : null}
          </div>
          {discardPrompt ? (
            <Button
              type="button"
              variant="destructive"
              isDisabled={pending}
              onPress={() =>
                void perform(async () => {
                  await saveSupplierDraft(tenantId, id, version.current, draft, true)
                  invalidateSupplierInvoices(client, tenantId)
                  onClose()
                })
              }
            >
              Confirmar descarte
            </Button>
          ) : null}
        </fieldset>
      </CardContent>
    </Card>
  )
}

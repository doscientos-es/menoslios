import { Button, Card, CardContent, CardHeader, CardTitle } from '@doscientos/ui'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useEffect, useMemo, useRef, useState } from 'react'

import { createReceiptAnalysis, useAiAccess } from '@/features/ai'
import { useSession } from '@/features/auth'
import { listSuppliers } from '@/features/catalog'
import { centsToInput, formatEuros } from '@/shared/domain/money'
import { receiptUpload } from '@/shared/domain/upload-file'
import { useTenantData } from '@/shared/store/store'
import { SelectField, TextField } from '@/shared/ui/form'
import { UploadFileField } from '@/shared/ui/upload-file-field'

import {
  invalidateSupplierInvoices,
  registerSupplierInvoice,
  saveSupplierDraft,
  uploadSupplierOriginal,
  type SupplierInvoice,
} from '../application/supplier-invoice-actions'
import {
  type InvoiceDraft,
  draftSchema,
  emptyDraft,
  registrationFromDraft,
} from '../domain/supplier-invoice'

const blankTax = { rate: '', base: '', vat: '' }
const originals = { ...receiptUpload, maxMiB: 6 }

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
  const { estimates, ledger } = useTenantData()
  const session = useSession()
  const ai = useAiAccess(tenantId, session?.userId)
  const analyzer = useMemo(() => createReceiptAnalysis(tenantId), [tenantId])
  useEffect(() => () => analyzer.cancel(), [analyzer])
  const client = useQueryClient()
  const suppliers = useQuery({
    queryKey: ['suppliers', tenantId],
    queryFn: () => listSuppliers(tenantId),
  })
  const [id] = useState(() => invoice?.id ?? crypto.randomUUID())
  const version = useRef(invoice?.version ?? 0)
  const [draft, setDraft] = useState<InvoiceDraft>(() =>
    draftSchema.catch(emptyDraft(projectId)).parse(invoice?.draft),
  )
  const [file, setFile] = useState<File | null>(null)
  const [ocrMessage, setOcrMessage] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [discardPrompt, setDiscardPrompt] = useState(false)
  const busy = useRef(false)
  function edit<Key extends keyof InvoiceDraft>(key: Key, value: InvoiceDraft[Key]) {
    setDraft((current) => ({ ...current, confirmed: false, [key]: value }))
  }

  async function perform(action: () => Promise<void>) {
    if (busy.current) return
    busy.current = true
    setPending(true)
    setError('')
    try {
      await action()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Inténtalo de nuevo.')
    } finally {
      busy.current = false
      setPending(false)
    }
  }

  function runOcr() {
    if (!file || !ai.data) return
    void perform(async () => {
      const result = await analyzer.analyze(file)
      void client.invalidateQueries({ queryKey: ['ai-credits', tenantId] })
      if (result.status === 'obsolete') return
      if (result.status === 'error') throw new Error(result.message)
      const suggested = result.suggestion
      const matches = suggested.issuerName
        ? (suppliers.data ?? []).filter(
            (supplier) =>
              supplier.name.toLocaleLowerCase('es') ===
              suggested.issuerName?.toLocaleLowerCase('es'),
          )
        : []
      setDraft((current) => ({
        ...current,
        confirmed: false,
        supplierId: current.supplierId || (matches.length === 1 ? (matches[0]?.id ?? '') : ''),
        taxId: suggested.issuerTaxId ?? current.taxId,
        number: suggested.documentNumber ?? current.number,
        concept: suggested.concept ?? current.concept,
        issueDate: suggested.date ?? current.issueDate,
        accountingDate:
          suggested.date && suggested.date > current.accountingDate
            ? suggested.date
            : current.accountingDate,
        total: suggested.grossCents === null ? current.total : centsToInput(suggested.grossCents),
        taxes:
          suggested.vatLines?.map((tax) => ({
            rate: String(tax.rate),
            base: centsToInput(tax.baseCents),
            vat: centsToInput(tax.vatCents),
          })) ?? current.taxes,
      }))
      setOcrMessage(
        'Revisa los datos sugeridos con el original, incluido el destinatario. ' +
          (suggested.recipientName ?? '') +
          (suggested.recipientTaxId ? ' · ' + suggested.recipientTaxId : ''),
      )
    })
  }

  function persist(mode: 'save' | 'register' | 'discard') {
    void perform(async () => {
      let next = draft
      if (mode === 'register') registrationFromDraft(next)
      if (version.current === 0) {
        version.current = await saveSupplierDraft(tenantId, id, 0, next)
        invalidateSupplierInvoices(client, tenantId)
      }
      if (file && mode !== 'discard') {
        const original = await uploadSupplierOriginal(tenantId, id, file)
        next = { ...next, original }
        // Persist the reference before registration so a failed registration can be resumed.
        version.current = await saveSupplierDraft(tenantId, id, version.current, next)
        setDraft(next)
        setFile(null)
      } else if (mode === 'save' || mode === 'discard') {
        version.current = await saveSupplierDraft(
          tenantId,
          id,
          version.current,
          next,
          mode === 'discard',
        )
      }
      if (mode === 'register') {
        await registerSupplierInvoice(tenantId, id, version.current, registrationFromDraft(next))
      }
      invalidateSupplierInvoices(client, tenantId, mode === 'register')
      onClose()
    })
  }

  const selectableEntries = ledger.filter(
    (entry) =>
      entry.kind === 'expense' &&
      (entry.date === draft.accountingDate || entry.id === draft.existingEntryId),
  )
  return (
    <Card>
      <CardHeader>
        <CardTitle>{invoice ? 'Revisar borrador' : 'Nueva factura recibida'}</CardTitle>
      </CardHeader>
      <CardContent>
        <fieldset disabled={pending} className="space-y-5">
          <div className="grid gap-3 sm:grid-cols-2">
            <SelectField
              label="Proveedor"
              value={draft.supplierId}
              placeholder={
                suppliers.isPending ? 'Cargando proveedores…' : 'Selecciona un proveedor'
              }
              onChange={(value) => edit('supplierId', value)}
              options={(suppliers.data ?? []).map((supplier) => ({
                value: supplier.id,
                label: supplier.name,
              }))}
            />
            <TextField
              label="NIF del proveedor"
              value={draft.taxId}
              maxLength={40}
              placeholder="B12345678"
              onChange={(value) => edit('taxId', value)}
            />
            <TextField
              label="Número de factura"
              value={draft.number}
              maxLength={100}
              placeholder="Serie y número"
              onChange={(value) => edit('number', value)}
            />
            <TextField
              label="Concepto"
              value={draft.concept}
              maxLength={200}
              placeholder="Descripción del gasto"
              onChange={(value) => edit('concept', value)}
            />
            <TextField
              label="Fecha de emisión"
              type="date"
              value={draft.issueDate}
              placeholder="dd/mm/aaaa"
              onChange={(value) => edit('issueDate', value)}
            />
            <TextField
              label="Fecha contable"
              type="date"
              value={draft.accountingDate}
              placeholder="dd/mm/aaaa"
              onChange={(value) => edit('accountingDate', value)}
            />
            <SelectField
              label="Proyecto"
              value={draft.projectId || 'none'}
              placeholder="Gasto general"
              onChange={(value) => edit('projectId', value === 'none' ? '' : value)}
              options={[
                { value: 'none', label: 'Gasto general' },
                ...estimates.map((project) => ({ value: project.id, label: project.title })),
              ]}
            />
            <SelectField
              label="Apunte histórico de la fecha contable"
              value={draft.existingEntryId || 'none'}
              placeholder="Crear un apunte"
              onChange={(value) => {
                const entry = selectableEntries.find((item) => item.id === value)
                setDraft((current) => ({
                  ...current,
                  confirmed: false,
                  existingEntryId: entry?.id ?? '',
                  projectId: entry ? (entry.estimateId ?? '') : current.projectId,
                }))
              }}
              options={[
                { value: 'none', label: 'Crear un apunte' },
                ...selectableEntries.map((entry) => ({
                  value: entry.id,
                  label: entry.concept + ' · ' + formatEuros(entry.amountCents),
                })),
              ]}
            />
          </div>
          {suppliers.isError ? (
            <p role="alert">
              No se pudieron cargar los proveedores.{' '}
              <Button type="button" variant="outline" onPress={() => void suppliers.refetch()}>
                Reintentar
              </Button>
            </p>
          ) : null}
          <Link to="/proveedores" target="_blank" rel="noopener" className="text-sm underline">
            Gestionar proveedores
          </Link>

          <section aria-label="Documento original" className="space-y-2 border-t pt-4">
            <UploadFileField
              label="Original de la factura"
              rules={originals}
              file={file}
              disabled={pending}
              onChange={(selected) => {
                setFile(selected)
                setOcrMessage('')
                edit('confirmed', false)
              }}
            />
            {draft.original && !file ? (
              <p className="text-muted-foreground text-sm">
                Original guardado · {draft.original.name}
              </p>
            ) : null}
            {file && ai.data ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                isDisabled={pending}
                onPress={runOcr}
              >
                Analizar con IA (consume una solicitud)
              </Button>
            ) : null}
            {ocrMessage ? (
              <output className="block text-sm" aria-live="polite">
                {ocrMessage}
              </output>
            ) : null}
          </section>

          <section aria-label="Desglose de IVA" className="space-y-3 border-t pt-4">
            <h3 className="font-medium">Desglose de IVA</h3>
            {draft.taxes.map((tax, index) => (
              <div key={index} className="grid items-end gap-3 sm:grid-cols-[1fr_1fr_1fr_auto]">
                <SelectField
                  label="Tipo de IVA"
                  options={[4, 10, 21].map((rate) => ({ value: String(rate), label: rate + ' %' }))}
                  value={tax.rate}
                  placeholder="Selecciona"
                  onChange={(rate) =>
                    edit(
                      'taxes',
                      draft.taxes.map((row, i) => (i === index ? { ...row, rate } : row)),
                    )
                  }
                />
                <TextField
                  label="Base (€)"
                  value={tax.base}
                  placeholder="0,00"
                  inputMode="decimal"
                  onChange={(base) =>
                    edit(
                      'taxes',
                      draft.taxes.map((row, i) => (i === index ? { ...row, base } : row)),
                    )
                  }
                />
                <TextField
                  label="Cuota (€)"
                  value={tax.vat}
                  placeholder="0,00"
                  inputMode="decimal"
                  onChange={(vat) =>
                    edit(
                      'taxes',
                      draft.taxes.map((row, i) => (i === index ? { ...row, vat } : row)),
                    )
                  }
                />
                <Button
                  type="button"
                  variant="outline"
                  isDisabled={draft.taxes.length === 1}
                  onPress={() =>
                    edit(
                      'taxes',
                      draft.taxes.filter((_, i) => i !== index),
                    )
                  }
                >
                  Quitar tipo {index + 1}
                </Button>
              </div>
            ))}
            {draft.taxes.length < 3 ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onPress={() => edit('taxes', [...draft.taxes, blankTax])}
              >
                Añadir tipo de IVA
              </Button>
            ) : null}
            <TextField
              label="Total de factura (€)"
              value={draft.total}
              placeholder="0,00"
              inputMode="decimal"
              onChange={(value) => edit('total', value)}
            />
          </section>

          <section aria-label="Vencimientos" className="space-y-3 border-t pt-4">
            <h3 className="font-medium">Vencimientos</h3>
            {draft.terms.map((term, index) => (
              <div key={index} className="grid items-end gap-3 sm:grid-cols-[1fr_1fr_auto]">
                <TextField
                  label="Fecha de vencimiento"
                  type="date"
                  value={term.date}
                  placeholder="dd/mm/aaaa"
                  onChange={(date) =>
                    edit(
                      'terms',
                      draft.terms.map((row, i) => (i === index ? { ...row, date } : row)),
                    )
                  }
                />
                <TextField
                  label="Importe (€)"
                  value={term.amount}
                  placeholder={
                    draft.terms.length === 1 ? draft.total || 'Total de factura' : '0,00'
                  }
                  inputMode="decimal"
                  onChange={(amount) =>
                    edit(
                      'terms',
                      draft.terms.map((row, i) => (i === index ? { ...row, amount } : row)),
                    )
                  }
                />
                <Button
                  type="button"
                  variant="outline"
                  isDisabled={draft.terms.length === 1}
                  onPress={() =>
                    edit(
                      'terms',
                      draft.terms.filter((_, i) => i !== index),
                    )
                  }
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
                onPress={() =>
                  edit('terms', [...draft.terms, { date: draft.issueDate, amount: '' }])
                }
              >
                Añadir plazo
              </Button>
            ) : null}
          </section>

          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              className="accent-primary mt-1"
              checked={draft.confirmed}
              onChange={(event) => edit('confirmed', event.target.checked)}
            />
            He revisado la factura. Es una factura ordinaria en EUR con IVA español totalmente
            deducible, sin retenciones, recargos ni rectificaciones.
          </label>
          {error ? (
            <p role="alert" className="text-destructive text-sm">
              {error}
            </p>
          ) : null}
          {pending ? (
            <output aria-live="polite" className="block text-sm">
              Procesando…
            </output>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              isDisabled={pending || !draft.confirmed}
              onPress={() => persist('register')}
            >
              Registrar factura
            </Button>
            <Button
              type="button"
              variant="outline"
              isDisabled={pending}
              onPress={() => persist('save')}
            >
              Guardar borrador
            </Button>
            <Button type="button" variant="ghost" isDisabled={pending} onPress={onClose}>
              Cerrar
            </Button>
            {invoice && !discardPrompt ? (
              <Button
                type="button"
                variant="ghost"
                isDisabled={pending}
                onPress={() => setDiscardPrompt(true)}
              >
                Descartar borrador
              </Button>
            ) : null}
          </div>
          {discardPrompt ? (
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm">El borrador dejará de aparecer en facturas recibidas.</p>
              <Button
                type="button"
                variant="destructive"
                isDisabled={pending}
                onPress={() => persist('discard')}
              >
                Confirmar descarte
              </Button>
              <Button
                type="button"
                variant="outline"
                isDisabled={pending}
                onPress={() => setDiscardPrompt(false)}
              >
                Cancelar descarte
              </Button>
            </div>
          ) : null}
        </fieldset>
      </CardContent>
    </Card>
  )
}

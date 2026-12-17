import { Button, Card, CardContent, CardHeader, CardTitle } from '@doscientos/ui'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useState } from 'react'

import { listSuppliers } from '@/features/catalog'
import { formatEuros } from '@/shared/domain/money'
import { SelectField, TextField } from '@/shared/ui/form'

import {
  listSupplierProfiles,
  saveSupplierProfile,
  supplierPaymentOptions,
} from '../application/supplier-invoice-actions'
import { SupplierTreasury } from './supplier-treasury'

const fields = [
  ['legalName', 'Razón social', 200],
  ['taxCountry', 'País fiscal (ISO)', 2],
  ['taxId', 'NIF', 40],
  ['billingAddress', 'Dirección fiscal', 500],
  ['expenseCategory', 'Categoría habitual', 120],
  ['accountingCode', 'Código contable', 40],
  ['iban', 'IBAN verificado', 34],
  ['notes', 'Notas internas', 2000],
] as const

export function SupplierFiscalDirectory({
  tenantId,
  onClose,
  onInvoices,
}: {
  tenantId: string
  onClose: () => void
  onInvoices: (supplierId: string) => void
}) {
  const suppliers = useQuery({
    queryKey: ['suppliers', tenantId],
    queryFn: () => listSuppliers(tenantId),
  })
  const profiles = useQuery({
    queryKey: ['supplier-invoices', tenantId, 'profiles'],
    queryFn: () => listSupplierProfiles(tenantId),
  })
  const client = useQueryClient()
  const [selected, setSelected] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [expected, setExpected] = useState<string | null>(null)
  const [profile, setProfile] = useState({
    legalName: '',
    taxCountry: 'ES',
    taxId: '',
    billingAddress: '',
    expenseCategory: '',
    accountingCode: '',
    iban: '',
    notes: '',
    paymentDays: '30',
    paymentMethod: 'transfer',
    archived: false,
    ibanVerified: false,
  })
  const dues = useQuery({
    queryKey: ['supplier-invoices', tenantId, 'directory-dues', selected],
    queryFn: () =>
      supplierPaymentOptions(tenantId, selected, '00000000-0000-4000-8000-000000000000'),
    enabled: !!selected,
  })
  function choose(id: string) {
    setSelected(id)
    setMessage('')
    const saved = profiles.data?.find((item) => item.supplier_id === id)
    setExpected(saved?.updated_at ?? null)
    setProfile({
      legalName: saved?.legal_name ?? suppliers.data?.find((item) => item.id === id)?.name ?? '',
      taxCountry: saved?.tax_country ?? 'ES',
      taxId: saved?.tax_id ?? '',
      billingAddress: saved?.billing_address ?? '',
      expenseCategory: saved?.expense_category ?? '',
      accountingCode: saved?.accounting_code ?? '',
      iban: saved?.iban ?? '',
      notes: saved?.notes ?? '',
      paymentDays: String(saved?.payment_days ?? 30),
      paymentMethod: saved?.payment_method ?? 'transfer',
      archived: !!saved?.archived_at,
      ibanVerified: false,
    })
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle>Fichas fiscales de proveedores</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="outline" size="sm" onPress={onClose}>
            Volver al listado
          </Button>
          <Link to="/proveedores" className="text-sm underline">
            Nombre comercial y contacto
          </Link>
        </div>
        {suppliers.isError || profiles.isError ? (
          <p role="alert">No se pudieron cargar las fichas.</p>
        ) : null}
        <SelectField
          label="Proveedor"
          value={selected}
          onChange={choose}
          isDisabled={profiles.isPending || busy}
          options={(suppliers.data ?? []).map((supplier) => ({
            value: supplier.id,
            label: supplier.name,
          }))}
        />
        {selected ? (
          <>
            <fieldset disabled={busy} className="grid gap-3 sm:grid-cols-2">
              {fields.map(([key, label, maxLength]) => (
                <TextField
                  key={key}
                  label={label}
                  value={profile[key]}
                  maxLength={maxLength}
                  placeholder={label}
                  onChange={(value) => setProfile({ ...profile, [key]: value })}
                />
              ))}
              <TextField
                label="Plazo habitual en días"
                type="number"
                min={0}
                max={365}
                value={profile.paymentDays}
                placeholder="30"
                onChange={(paymentDays) => setProfile({ ...profile, paymentDays })}
              />
              <SelectField
                label="Medio habitual"
                value={profile.paymentMethod}
                isDisabled={busy}
                onChange={(paymentMethod) => setProfile({ ...profile, paymentMethod })}
                options={[
                  { value: 'transfer', label: 'Transferencia' },
                  { value: 'cash', label: 'Efectivo' },
                  { value: 'card', label: 'Tarjeta' },
                  { value: 'other', label: 'Otro' },
                ]}
              />
              <label className="flex gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={profile.ibanVerified}
                  onChange={(event) =>
                    setProfile({ ...profile, ibanVerified: event.target.checked })
                  }
                />{' '}
                He comprobado el nuevo IBAN por otro canal.
              </label>
              <label className="flex gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={profile.archived}
                  onChange={(event) => setProfile({ ...profile, archived: event.target.checked })}
                />{' '}
                Archivar para nuevas compras
              </label>
            </fieldset>
            <div className="flex gap-2">
              <Button
                isDisabled={busy}
                onPress={() => {
                  setBusy(true)
                  setMessage('')
                  void saveSupplierProfile(tenantId, selected, expected, profile)
                    .then(async () => {
                      const next = await profiles.refetch()
                      setExpected(
                        next.data?.find((item) => item.supplier_id === selected)?.updated_at ??
                          null,
                      )
                      setMessage('Ficha guardada.')
                      void client.invalidateQueries({ queryKey: ['supplier-invoices', tenantId] })
                    })
                    .catch((error: unknown) => {
                      setMessage(
                        error instanceof Error ? error.message : 'No se pudo guardar la ficha.',
                      )
                    })
                    .finally(() => setBusy(false))
                }}
              >
                Guardar ficha
              </Button>
              <Button variant="outline" isDisabled={busy} onPress={() => onInvoices(selected)}>
                Ver facturas del proveedor
              </Button>
            </div>
            {message ? (
              <output className="block text-sm" aria-live="polite">
                {message}
              </output>
            ) : null}
            {dues.data?.length ? (
              <ul className="space-y-1 text-sm" aria-label="Vencimientos pendientes">
                {dues.data.map((due) => (
                  <li key={due.id}>
                    {due.number} · {due.due_date} · {formatEuros(due.pending_cents)}
                  </li>
                ))}
              </ul>
            ) : null}
            <SupplierTreasury key={selected} tenantId={tenantId} supplierId={selected} />
          </>
        ) : null}
      </CardContent>
    </Card>
  )
}

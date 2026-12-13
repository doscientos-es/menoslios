import { Button } from '@doscientos/ui'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { z } from 'zod'

import { receiptUpload } from '@/shared/domain/upload-file'
import { SelectField } from '@/shared/ui/form'
import { UploadFileField } from '@/shared/ui/upload-file-field'

import {
  addSupplierDocument,
  downloadSupplierOriginal,
  listSupplierDocuments,
  receiveSupplierStock,
  type SupplierInvoice,
  uploadSupplierOriginal,
} from '../application/supplier-invoice-actions'
import { downloadInvoiceFile } from '../application/supplier-invoice-export'
import { SupplierStockConsumption } from './supplier-stock-consumption'

const roles = [
  { value: 'attachment', label: 'Adjunto' },
  { value: 'delivery', label: 'Albarán' },
  { value: 'customs', label: 'Aduanas' },
]
const linesSchema = z
  .object({ description: z.string(), catalogId: z.string().uuid().nullable() })
  .array()

export function SupplierInvoiceDocuments({
  tenantId,
  invoice,
}: {
  tenantId: string
  invoice: SupplierInvoice
}) {
  const client = useQueryClient()
  const key = ['supplier-invoices', tenantId, 'documents', invoice.id]
  const documents = useQuery({
    queryKey: key,
    queryFn: () => listSupplierDocuments(tenantId, invoice.id),
  })
  const lines = linesSchema.catch([]).parse(invoice.details?.lines)
  const [file, setFile] = useState<File | null>(null)
  const [role, setRole] = useState('attachment')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [receive, setReceive] = useState<number[]>([])
  async function act(run: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    setNotice('')
    try {
      await run()
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Inténtalo de nuevo.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="space-y-3 border-t pt-4">
      <h3 className="font-medium">Documentos e inventario</h3>
      {documents.isError ? (
        <Button variant="outline" type="button" onPress={() => void documents.refetch()}>
          Reintentar documentos
        </Button>
      ) : null}
      <ul className="space-y-2 text-sm">
        {documents.data
          ?.filter((item) => item.storage_path !== invoice.original_path)
          .map((item) => (
            <li key={item.id} className="flex flex-wrap items-center justify-between gap-2">
              <span className="break-all">
                {roles.find((candidate) => candidate.value === item.role)?.label ??
                  (item.role === 'payment' ? 'Justificante de pago' : item.role)}{' '}
                · {item.name}
              </span>
              <Button
                size="sm"
                variant="outline"
                isDisabled={busy}
                onPress={() =>
                  void act(async () => {
                    downloadInvoiceFile(
                      await downloadSupplierOriginal(item.storage_path),
                      item.name,
                    )
                  })
                }
              >
                Descargar adjunto
              </Button>
            </li>
          ))}
      </ul>
      <UploadFileField
        label="Añadir documento"
        rules={{ ...receiptUpload, maxMiB: 6 }}
        file={file}
        disabled={busy}
        onChange={setFile}
      />
      {file ? (
        <div className="flex flex-wrap items-end gap-3">
          <SelectField
            label="Tipo de documento"
            options={roles}
            value={role}
            isDisabled={busy}
            onChange={setRole}
          />
          <Button
            size="sm"
            variant="outline"
            isDisabled={busy}
            onPress={() =>
              void act(async () => {
                const original = await uploadSupplierOriginal(tenantId, invoice.id, file)
                await addSupplierDocument(tenantId, invoice.id, original, role)
                setFile(null)
                void client.invalidateQueries({ queryKey: key })
                setNotice('Documento guardado.')
              })
            }
          >
            Guardar adjunto
          </Button>
        </div>
      ) : null}
      {lines.some((line) => line.catalogId) &&
      ['ordinary', 'simplified'].includes(invoice.document_type ?? 'ordinary') ? (
        <fieldset disabled={busy} className="space-y-2 rounded-md border p-3">
          <legend className="px-1 text-sm">Entrada de material en almacén</legend>
          {lines.map((line, position) =>
            line.catalogId ? (
              <label key={position} className="flex gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={receive.includes(position)}
                  onChange={(event) =>
                    setReceive(
                      event.target.checked
                        ? [...receive, position]
                        : receive.filter((value) => value !== position),
                    )
                  }
                />
                {line.description}
              </label>
            ) : null,
          )}
          <Button
            size="sm"
            variant="outline"
            isDisabled={!receive.length || busy}
            onPress={() =>
              void act(async () => {
                await receiveSupplierStock(tenantId, invoice.id, receive)
                void client.invalidateQueries({ queryKey: ['inventory', tenantId] })
                setReceive([])
                setNotice('Entrada de almacén registrada.')
              })
            }
          >
            Recibir material seleccionado
          </Button>
        </fieldset>
      ) : null}
      {lines.some((line) => line.catalogId) ? (
        <SupplierStockConsumption
          tenantId={tenantId}
          invoiceId={invoice.id}
          lines={lines.flatMap((line, index) =>
            line.catalogId ? [{ label: line.description, value: String(index) }] : [],
          )}
        />
      ) : null}
      {notice ? (
        <output className="block text-sm" aria-live="polite">
          {notice}
        </output>
      ) : null}
    </section>
  )
}

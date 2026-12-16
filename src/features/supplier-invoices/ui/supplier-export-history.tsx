import { Button, Card, CardContent, CardHeader, CardTitle } from '@doscientos/ui'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import {
  downloadSupplierExport,
  listSupplierExports,
} from '../application/supplier-invoice-actions'
import { downloadInvoiceFile } from '../application/supplier-invoice-export'

export function SupplierExportHistory({
  tenantId,
  onClose,
}: {
  tenantId: string
  onClose: () => void
}) {
  const [page, setPage] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const exports = useQuery({
    queryKey: ['supplier-invoices', tenantId, 'exports', page],
    queryFn: () => listSupplierExports(tenantId, page),
  })
  return (
    <Card>
      <CardHeader>
        <CardTitle>Historial de exportaciones</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <Button variant="outline" onPress={onClose}>
          Volver al listado
        </Button>
        {exports.isPending ? <output>Cargando lotes…</output> : null}
        {exports.isError ? (
          <Button variant="outline" onPress={() => void exports.refetch()}>
            Reintentar historial
          </Button>
        ) : null}
        {exports.data?.items.length === 0 ? (
          <p className="text-sm">Todavía no hay lotes cerrados.</p>
        ) : null}
        <ul className="divide-y">
          {exports.data?.items.map((item) => (
            <li key={item.id} className="flex flex-wrap justify-between gap-2 py-2 text-sm">
              <span>
                {item.start_on} a {item.end_before} (excluido) · Exportado{' '}
                {item.created_at.slice(0, 10)}
              </span>
              <Button
                size="sm"
                variant="outline"
                isDisabled={busy}
                onPress={() => {
                  setBusy(true)
                  setError('')
                  void downloadSupplierExport(item.storage_path)
                    .then((blob) =>
                      downloadInvoiceFile(blob, 'contabilidad-' + item.start_on + '.zip'),
                    )
                    .catch((cause: unknown) => {
                      setError(
                        cause instanceof Error ? cause.message : 'No se pudo descargar el lote.',
                      )
                    })
                    .finally(() => setBusy(false))
                }}
              >
                Descargar ZIP
              </Button>
            </li>
          ))}
        </ul>
        {error ? (
          <p role="alert" className="text-destructive text-sm">
            {error}
          </p>
        ) : null}
        {page > 0 || exports.data?.more ? (
          <div className="flex gap-2">
            <Button
              size="sm"
              variant="outline"
              isDisabled={page === 0}
              onPress={() => setPage(page - 1)}
            >
              Anterior
            </Button>
            <Button
              size="sm"
              variant="outline"
              isDisabled={!exports.data?.more}
              onPress={() => setPage(page + 1)}
            >
              Siguiente
            </Button>
          </div>
        ) : null}
      </CardContent>
    </Card>
  )
}

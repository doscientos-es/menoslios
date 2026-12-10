import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Button,
  toast,
} from '@doscientos/ui'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'

import { useActionLock } from '@/shared/lib/use-action-lock'
import { SelectField } from '@/shared/ui/form'

import type { ServiceContract } from '../application/contract-actions'
import {
  applyLibraryTemplate,
  loadContractTemplateLibrary,
} from '../application/contract-template-library-actions'

export function ApplyContractTemplateButton({ contract }: { contract: ServiceContract }) {
  const cache = useQueryClient()
  const [busy, setBusy] = useState(false)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const actionLock = useActionLock()
  const [selectedId, setSelectedId] = useState(contract.document_template_id ?? '')
  const library = useQuery({
    queryKey: ['contract-template-library', contract.tenant_id],
    queryFn: () => loadContractTemplateLibrary(contract.tenant_id),
  })
  const template = library.data?.templates.find((item) => item.id === selectedId)
  const operations = useRef(new Map<string, string>())
  async function apply() {
    if (!template || !actionLock.acquire()) return
    const version = contract.updated_at
    const operationKey = `${version}:${template.id}:${template.revision}`
    const operationId = operations.current.get(operationKey) ?? crypto.randomUUID()
    operations.current.set(operationKey, operationId)
    setBusy(true)
    try {
      await applyLibraryTemplate({
        tenantId: contract.tenant_id,
        contractId: contract.id,
        templateId: template.id,
        templateRevision: template.revision,
        expectedUpdatedAt: version,
        operationId,
      })
      operations.current.delete(operationKey)
      await cache.invalidateQueries({
        queryKey: ['service-contract', contract.tenant_id, contract.id],
      })
      toast.success('Plantilla aplicada al borrador')
    } catch (error) {
      toast.error('No se pudo aplicar la plantilla', {
        description: error instanceof Error ? error.message : 'Inténtalo de nuevo.',
      })
      await cache.invalidateQueries({
        queryKey: ['service-contract', contract.tenant_id, contract.id],
      })
      await cache.invalidateQueries({ queryKey: ['contract-template-library', contract.tenant_id] })
    } finally {
      actionLock.release()
      setBusy(false)
    }
  }
  return (
    <div className="bg-muted/30 space-y-3 rounded-lg border p-4">
      <div>
        <h3 className="text-sm font-semibold">Plantilla del contrato</h3>
        <p className="text-muted-foreground text-xs">
          {contract.document_template_name
            ? `Aplicada: ${contract.document_template_name}`
            : 'Sin plantilla seleccionada en la biblioteca; se conserva el contenido anterior.'}
        </p>
      </div>
      {library.isPending ? <output>Cargando plantillas…</output> : null}
      {library.isError ? <p role="alert">No se pudieron cargar las plantillas.</p> : null}
      {library.data?.templates.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          Crea una plantilla en Contratos → Plantillas.
        </p>
      ) : null}
      {library.data?.templates.length ? (
        <SelectField
          label="Seleccionar plantilla"
          value={selectedId}
          onChange={setSelectedId}
          isDisabled={busy}
          placeholder="Selecciona una plantilla"
          options={library.data.templates.map((item) => ({ value: item.id, label: item.name }))}
        />
      ) : null}
      <Button variant="outline" isDisabled={busy || !template} onPress={() => setConfirmOpen(true)}>
        {busy ? 'Aplicando…' : 'Aplicar plantilla'}
      </Button>
      {confirmOpen && template ? (
        <AlertDialog
          open
          onOpenChange={(open) => {
            if (!open) setConfirmOpen(false)
          }}
        >
          <AlertDialogContent size="sm" className="app-dialog--alert">
            <AlertDialogHeader>
              <AlertDialogTitle>¿Aplicar esta plantilla?</AlertDialogTitle>
              <AlertDialogDescription>
                Se sustituirán las secciones actuales de este borrador por las de «{template.name}».
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <Button variant="outline" onPress={() => setConfirmOpen(false)}>
                Cancelar
              </Button>
              <Button
                variant="destructive"
                onPress={() => {
                  setConfirmOpen(false)
                  void apply()
                }}
              >
                Aplicar plantilla
              </Button>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      ) : null}
      <p className="text-muted-foreground text-xs">
        El contrato guarda una copia; los cambios posteriores en la biblioteca no lo modifican.
      </p>
    </div>
  )
}

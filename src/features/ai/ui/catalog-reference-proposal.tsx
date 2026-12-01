import { Button } from '@doscientos/ui'
import { useRef, useState } from 'react'
import type { z } from 'zod'

import { can, useSession } from '@/features/auth'
import { formLimits } from '@/shared/domain/form-limits'
import { createBrowserSupabaseClient } from '@/shared/lib/supabase/client'
import { currentTenantData, refreshStore, synchronizeStoreSaves } from '@/shared/store/store'
import { TextField } from '@/shared/ui/form'
import { FormDialog } from '@/shared/ui/form-dialog'

import {
  loadCatalogReferenceRecord,
  saveCatalogReference,
  type CatalogReferenceRecord,
} from '../application/catalog-reference'
import type { catalogReferenceProposalSchema } from '../domain/chat-tools'
import { ChatProposal } from './chat-presentation'

export function CatalogReferenceProposal({
  proposal,
  tenantId,
  enabled,
  onSaved,
}: {
  proposal: z.infer<typeof catalogReferenceProposalSchema>
  tenantId: string
  enabled: boolean
  onSaved: () => void
}) {
  const session = useSession()
  const [record, setRecord] = useState<CatalogReferenceRecord | null>(null)
  const [sku, setSku] = useState(proposal.sku)
  const [busy, setBusy] = useState(false)
  const running = useRef(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState('')
  const permitted = enabled && session?.tenantId === tenantId && can(session.role, 'catalog:write')
  const valid = Boolean(sku.trim()) && sku.trim().length <= formLimits.sku

  async function run(operation: () => Promise<void>) {
    if (!permitted || running.current) return
    running.current = true
    setBusy(true)
    setError('')
    try {
      await synchronizeStoreSaves()
      if (currentTenantData()?.tenant.id !== tenantId)
        throw new Error('La empresa activa ha cambiado.')
      await operation()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo editar la referencia.')
    } finally {
      running.current = false
      setBusy(false)
    }
  }

  return (
    <ChatProposal title="Cambiar referencia de un artículo">
      <p className="text-muted-foreground">Referencia propuesta: {proposal.sku}</p>
      <Button
        type="button"
        variant="outline"
        isDisabled={!permitted || busy}
        onPress={() =>
          void run(async () => {
            const current = await loadCatalogReferenceRecord(
              createBrowserSupabaseClient(),
              tenantId,
              proposal.catalogItemId,
            )
            if (currentTenantData()?.tenant.id !== tenantId)
              throw new Error('La empresa activa ha cambiado.')
            setRecord(current)
          })
        }
      >
        Revisar cambio
      </Button>
      {error && !record ? <p role="alert">{error}</p> : null}
      {saved ? <output className="block">Referencia guardada: {saved}</output> : null}
      <FormDialog
        open={!!record}
        onOpenChange={(open) => {
          if (!open && !busy) setRecord(null)
        }}
        title="Cambiar referencia"
        description={record ? `${record.name} · Actual: ${record.sku || 'sin referencia'}` : ''}
        submitLabel="Guardar referencia"
        submitDisabled={!permitted || !valid || sku.trim() === record?.sku}
        isSubmitting={busy}
        onSubmit={() => {
          if (!record || !valid || sku.trim() === record.sku) return
          void run(async () => {
            await saveCatalogReference(createBrowserSupabaseClient(), tenantId, record, sku)
            setSaved(sku.trim())
            setRecord(null)
            onSaved()
            await refreshStore()
          })
        }}
      >
        <TextField
          label="Nueva referencia"
          name="sku"
          maxLength={formLimits.sku}
          placeholder="MAT-001"
          required
          value={sku}
          onChange={setSku}
        />
        {error ? <p role="alert">{error}</p> : null}
      </FormDialog>
    </ChatProposal>
  )
}

import { Button } from '@doscientos/ui'
import { useRef, useState } from 'react'
import type { z } from 'zod'

import { can, useSession } from '@/features/auth'
import { catalogReferenceTaken } from '@/features/catalog'
import { formLimits } from '@/shared/domain/form-limits'
import { centsToInput, formatEuros } from '@/shared/domain/money'
import { createBrowserSupabaseClient } from '@/shared/lib/supabase/client'
import { currentTenantData, refreshStore, synchronizeStoreSaves } from '@/shared/store/store'
import { TextField } from '@/shared/ui/form'
import { FormDialog } from '@/shared/ui/form-dialog'

import {
  applyPriceChanges,
  createMaterials,
  duplicateMaterials,
  loadCatalog,
  parseMaterialPrice,
  planPriceChanges,
  type PriceChange,
} from '../application/catalog-batch'
import { catalogCreateProposalSchema, type catalogPriceProposalSchema } from '../domain/chat-tools'
import { ChatProposal } from './chat-presentation'

type Proposal =
  | { type: 'create'; value: z.infer<typeof catalogCreateProposalSchema> }
  | { type: 'prices'; value: z.infer<typeof catalogPriceProposalSchema> }

const kindLabels = {
  all: 'todos los tipos',
  material: 'materiales',
  labor: 'mano de obra',
  other: 'otros',
}

export function CatalogBatchProposal({
  proposal,
  tenantId,
  enabled,
  onAttempt,
}: {
  proposal: Proposal
  tenantId: string
  enabled: boolean
  onAttempt: () => void
}) {
  const session = useSession()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const running = useRef(false)
  const [message, setMessage] = useState('')
  const [changes, setChanges] = useState<PriceChange[]>([])
  const [prices, setPrices] = useState(() =>
    proposal.type === 'create'
      ? proposal.value.items.map((item) =>
          item.unitPriceCents === null ? '' : centsToInput(item.unitPriceCents),
        )
      : [],
  )
  const [references, setReferences] = useState(() =>
    proposal.type === 'create' ? proposal.value.items.map((item) => item.sku ?? '') : [],
  )
  const permitted = enabled && can(session?.role, 'catalog:write')

  async function review() {
    if (!permitted || running.current) return
    running.current = true
    setBusy(true)
    setMessage('')
    try {
      await synchronizeStoreSaves()
      if (currentTenantData()?.tenant.id !== tenantId)
        throw new Error('La empresa activa ha cambiado.')
      if (proposal.type === 'prices')
        setChanges(
          planPriceChanges(
            await loadCatalog(createBrowserSupabaseClient(), tenantId),
            proposal.value,
          ),
        )
      setOpen(true)
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'No se pudo preparar la revisión.')
    } finally {
      running.current = false
      setBusy(false)
    }
  }

  const parsedPrices = prices.map(parseMaterialPrice)
  const validPrices = prices.every((raw, index) => !raw.trim() || parsedPrices[index] !== null)
  async function save() {
    if (!permitted || running.current || (proposal.type === 'create' && !validPrices)) return
    running.current = true
    setBusy(true)
    setMessage('')
    let attempted = false
    try {
      await synchronizeStoreSaves()
      if (currentTenantData()?.tenant.id !== tenantId)
        throw new Error('La empresa activa ha cambiado.')
      const db = createBrowserSupabaseClient()
      if (proposal.type === 'create') {
        const parsed = catalogCreateProposalSchema.safeParse({
          items: proposal.value.items.map((item, index) => ({
            ...item,
            sku: references[index]?.trim() || null,
            unitPriceCents: parsedPrices[index] ?? null,
          })),
        })
        if (!parsed.success) throw new Error('Revisa los precios y las referencias.')
        const catalog = await loadCatalog(db, tenantId)
        const duplicates = duplicateMaterials(parsed.data.items, catalog)
        if (duplicates.length)
          throw new Error(
            `Posibles duplicados: ${duplicates.join(', ')}. No se ha creado ningún material.`,
          )
        if (currentTenantData()?.tenant.id !== tenantId)
          throw new Error('La empresa activa ha cambiado.')
        attempted = true
        const created = await createMaterials(db, tenantId, parsed.data.items, catalog)
        const shown = created
          .slice(0, 5)
          .map(({ name, sku }) => `${name}: ${sku}`)
          .join(' · ')
        setMessage(
          `Se han creado ${created.length} materiales. ${shown}${created.length > 5 ? ' · Consulta el resto de referencias en el catálogo.' : ''}`,
        )
      } else {
        if (!changes.length) throw new Error('No hay artículos con precio en el alcance elegido.')
        attempted = true
        const result = await applyPriceChanges(db, tenantId, changes)
        setMessage(
          result.complete
            ? `Precios actualizados: ${result.applied}.`
            : `Operación interrumpida. Confirmados: ${result.applied}. ${result.failed}: ${result.uncertain ? 'no se pudo confirmar el resultado' : 'ha cambiado o no se pudo editar'}. Comprueba el catálogo antes de continuar.`,
        )
      }
      setOpen(false)
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : 'No se pudo completar la operación. Comprueba el catálogo.',
      )
      if (error instanceof Error && error.message === catalogReferenceTaken) attempted = false
      if (attempted) setOpen(false)
    } finally {
      if (attempted) {
        onAttempt()
        await refreshStore()
      }
      running.current = false
      setBusy(false)
    }
  }

  return (
    <ChatProposal title={proposal.type === 'create' ? 'Crear materiales' : 'Actualizar precios'}>
      <p className="text-muted-foreground">
        {proposal.type === 'create'
          ? `Propuesta: ${proposal.value.items.length} materiales nuevos`
          : `Propuesta: variación de precios del ${proposal.value.basisPoints / 100}%`}
      </p>
      <Button
        type="button"
        variant="outline"
        isDisabled={!permitted || busy}
        onPress={() => void review()}
      >
        {busy ? 'Cargando…' : 'Revisar cambios'}
      </Button>
      {message ? <output className="block">{message}</output> : null}
      <FormDialog
        open={open}
        onOpenChange={setOpen}
        title={proposal.type === 'create' ? 'Revisar materiales' : 'Revisar precios'}
        description={
          proposal.type === 'create'
            ? 'Puedes dejar el precio vacío. Si falta la referencia, se asignará al guardar.'
            : 'Solo se actualizarán los artículos con precio. Si alguno ha cambiado, la operación se detendrá; los anteriores ya estarán guardados.'
        }
        submitLabel={proposal.type === 'create' ? 'Crear materiales' : 'Actualizar precios'}
        submitDisabled={
          !permitted || (proposal.type === 'create' ? !validPrices : changes.length === 0)
        }
        isSubmitting={busy}
        wide
        onSubmit={() => void save()}
      >
        <div className="space-y-3 sm:col-span-2">
          {proposal.type === 'create' ? (
            proposal.value.items.map((item, index) => (
              <div key={index} className="rounded border p-3">
                <p>
                  <strong>{item.name}</strong> · {item.category || 'Sin categoría'} ·{' '}
                  {item.unit || 'ud'}
                </p>
                <TextField
                  label="Referencia"
                  placeholder="Se asignará al guardar"
                  maxLength={formLimits.sku}
                  value={references[index] ?? ''}
                  onChange={(value) =>
                    setReferences((previous) =>
                      previous.map((reference, i) => (i === index ? value : reference)),
                    )
                  }
                />
                <TextField
                  label="Precio unitario (€ sin IVA, opcional)"
                  placeholder="Sin precio"
                  value={prices[index] ?? ''}
                  onChange={(value) =>
                    setPrices((previous) =>
                      previous.map((price, i) => (i === index ? value : price)),
                    )
                  }
                />
              </div>
            ))
          ) : (
            <>
              <p>
                {changes.length} artículos · {kindLabels[proposal.value.kind]} ·{' '}
                {proposal.value.category ?? 'todas las categorías'}
              </p>
              {changes.map(({ item, newPrice }) => (
                <p key={item.id}>
                  {item.name} {item.sku ? `(${item.sku})` : ''}:{' '}
                  {item.unitPriceCents === null ? 'Sin precio' : formatEuros(item.unitPriceCents)} →{' '}
                  {formatEuros(newPrice)}
                </p>
              ))}
            </>
          )}
        </div>
        {message ? (
          <p role="alert" className="sm:col-span-2">
            {message}
          </p>
        ) : null}
      </FormDialog>
    </ChatProposal>
  )
}

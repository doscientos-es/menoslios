import type { EstimateDraftProposal } from '@/features/ai'
import { can, type AuthSession } from '@/features/auth'
import { createBrowserSupabaseClient } from '@/shared/lib/supabase/client'
import { currentTenantData, newId, synchronizeStoreSaves } from '@/shared/store/store'

import { seedEstimateProposal } from '../domain/estimate-from-proposal'
import { buildEstimateDraft, newEstimateError } from '../domain/new-estimate'
import { deleteEstimate, submitEstimateDraft } from './estimate-actions'

type Result = { saved: true; id: string } | { saved: false; reason: string }

export async function saveChatEstimate({
  tenantId,
  userId,
  session,
  draftId,
  proposal,
}: {
  tenantId: string
  userId: string
  session: AuthSession | null
  draftId: string
  proposal: EstimateDraftProposal
}): Promise<Result> {
  if (
    !session ||
    session.tenantId !== tenantId ||
    session.userId !== userId ||
    !can(session.role, 'estimates:write')
  )
    return { saved: false, reason: 'No tienes permiso para guardar presupuestos en esta empresa.' }

  await synchronizeStoreSaves()
  const { data: auth } = await createBrowserSupabaseClient().auth.getSession()
  const current = currentTenantData()
  if (auth.session?.user.id !== userId || current?.tenant.id !== tenantId)
    return { saved: false, reason: 'Ha cambiado la sesión o la empresa. No se guardó el borrador.' }

  // Retries use the same draft id, including when the earlier attempt has since synchronized.
  const existing = current.estimates.find((estimate) => estimate.id === draftId)
  if (existing) return { saved: true, id: draftId }

  const blank = buildEstimateDraft(current.tenant, '', '', 'table', newId, new Date(), 'work')
  const { draft, pendingLines } = seedEstimateProposal(
    { ...blank, id: draftId },
    proposal,
    current.clients,
    newId,
  )
  if (pendingLines.length || newEstimateError(draft))
    return { saved: false, reason: 'Faltan datos. Revisa el presupuesto antes de guardarlo.' }

  submitEstimateDraft(draft)
  await synchronizeStoreSaves()
  return { saved: true, id: draft.id }
}

/** Removes a draft the assistant saved. A draft that already left draft status stays untouched. */
export function undoChatEstimate(
  draftId: string,
): { undone: true } | { undone: false; reason: string } {
  const estimate = currentTenantData()?.estimates.find((item) => item.id === draftId)
  if (!estimate) return { undone: false, reason: 'El borrador ya no existe.' }
  if (estimate.status !== 'draft')
    return { undone: false, reason: 'El presupuesto ya no es un borrador y no se puede deshacer.' }
  try {
    deleteEstimate(draftId)
    return { undone: true }
  } catch (error) {
    return {
      undone: false,
      reason: error instanceof Error ? error.message : 'No se pudo deshacer el borrador.',
    }
  }
}

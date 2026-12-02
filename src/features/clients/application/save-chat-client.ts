import { can, type AuthSession } from '@/features/auth'
import type { Client } from '@/shared/domain/types'
import { createBrowserSupabaseClient } from '@/shared/lib/supabase/client'
import { currentTenantData, synchronizeStoreSaves, updateTenantData } from '@/shared/store/store'

import { validateClientIdentifiers } from '../domain/client-identifiers'
import { createClient } from './client-actions'
import { findPotentialClientDuplicates } from './client-duplicates'

type Proposal = {
  name: string
  taxId: string | null
  email: string | null
  phone: string | null
  address: string | null
}

type Result = { saved: true; id: string } | { saved: false; reason: string }

/**
 * Saves a client proposed by the assistant only when it is valid and clearly new. Anything
 * doubtful (invalid identifiers, a possible duplicate) is left to the review form.
 */
export async function saveChatClient({
  tenantId,
  userId,
  session,
  proposal,
  kind,
}: {
  tenantId: string
  userId: string
  session: AuthSession | null
  proposal: Proposal
  kind?: Client['kind']
}): Promise<Result> {
  if (
    !session ||
    session.tenantId !== tenantId ||
    session.userId !== userId ||
    !can(session.role, 'clients:write')
  )
    return { saved: false, reason: 'No tienes permiso para crear clientes en esta empresa.' }

  const input = {
    name: proposal.name.trim(),
    taxId: proposal.taxId?.trim() ?? '',
    email: proposal.email?.trim() ?? '',
    phone: proposal.phone?.trim() ?? '',
    address: proposal.address?.trim() ?? '',
    billingAddress: '',
    notes: '',
    ...(kind ? { kind } : {}),
  }
  if (!input.name || Object.keys(validateClientIdentifiers(input)).length)
    return { saved: false, reason: 'Hay datos por revisar antes de crear el cliente.' }

  await synchronizeStoreSaves()
  const { data: auth } = await createBrowserSupabaseClient().auth.getSession()
  const current = currentTenantData()
  if (auth.session?.user.id !== userId || current?.tenant.id !== tenantId)
    return { saved: false, reason: 'Ha cambiado la sesión o la empresa. No se creó el cliente.' }

  if (findPotentialClientDuplicates(input, current.clients, tenantId).length)
    return { saved: false, reason: 'Puede que este cliente ya exista. Revísalo antes de crearlo.' }

  const id = createClient(input)
  await synchronizeStoreSaves()
  return { saved: true, id }
}

/** Removes a client the assistant just created, unless something already refers to it. */
export function undoChatClient(
  clientId: string,
): { undone: true } | { undone: false; reason: string } {
  const current = currentTenantData()
  if (!current?.clients.some((client) => client.id === clientId))
    return { undone: false, reason: 'El cliente ya no existe.' }
  if (
    current.estimates.some((item) => item.clientId === clientId) ||
    current.invoices.some((item) => item.clientId === clientId)
  )
    return { undone: false, reason: 'El cliente ya tiene documentos y no se puede deshacer.' }
  updateTenantData((data) => ({
    ...data,
    clients: data.clients.filter((client) => client.id !== clientId),
  }))
  return { undone: true }
}

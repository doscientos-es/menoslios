import type { SupabaseClient } from '@supabase/supabase-js'
import { z } from 'zod'

import {
  clientIdentifierKeys,
  validateClientIdentifiers,
} from '../../src/features/clients/domain/client-identifiers'
import { fetchAllPages } from '../../src/shared/lib/supabase/fetch-all-pages'
import type { MenosLiosMcpGrant } from './menoslios-mcp'
import { appOrigin } from './pilot-config'

const fields = {
  name: z.string().trim().min(1).max(160),
  taxId: z.string().trim().max(32),
  email: z.string().trim().max(254),
  phone: z.string().trim().max(32),
  address: z.string().trim().max(300),
  billingAddress: z.string().trim().max(300),
  notes: z.string().trim().max(2000),
}
export const createClientInput = z
  .object({
    operationId: z
      .string()
      .uuid()
      .describe('UUID estable de esta creación; reutilízalo al reintentar.'),
    ...fields,
  })
  .strict()
export const updateClientInput = z
  .object({
    clientId: z.string().uuid(),
    changes: z
      .object(fields)
      .partial()
      .strict()
      .refine((value) => Object.keys(value).length > 0),
  })
  .strict()
export type ClientWrites = {
  create(
    grant: MenosLiosMcpGrant,
    input: z.infer<typeof createClientInput>,
  ): Promise<Record<string, unknown>>
  update(
    grant: MenosLiosMcpGrant,
    input: z.infer<typeof updateClientInput>,
  ): Promise<Record<string, unknown>>
}
const columns = 'id,name,tax_id,email,phone,address,billing_address,notes'
const rowSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  tax_id: z.string(),
  email: z.string(),
  phone: z.string(),
  address: z.string(),
  billing_address: z.string(),
  notes: z.string(),
})
function validate(value: { taxId: string; email: string; phone: string }) {
  if (Object.keys(validateClientIdentifiers(value)).length)
    throw new Error('Invalid client identifiers')
}
function dbFields(value: z.infer<typeof updateClientInput>['changes']) {
  return {
    ...(value.name !== undefined && { name: value.name }),
    ...(value.taxId !== undefined && { tax_id: value.taxId }),
    ...(value.email !== undefined && { email: value.email }),
    ...(value.phone !== undefined && { phone: value.phone }),
    ...(value.address !== undefined && { address: value.address }),
    ...(value.billingAddress !== undefined && { billing_address: value.billingAddress }),
    ...(value.notes !== undefined && { notes: value.notes }),
  }
}
export function clientWriteOperations(
  db: SupabaseClient,
  requireAccess: (grant: MenosLiosMcpGrant) => Promise<void>,
): ClientWrites {
  const result = (id: string) => ({ clientId: id, url: `${appOrigin}/clientes/${id}` })
  return {
    async create(grant, input) {
      await requireAccess(grant)
      validate(input)
      const existing = await db
        .from('clients')
        .select(columns)
        .eq('tenant_id', grant.companyId)
        .eq('id', input.operationId)
        .maybeSingle()
      if (existing.error) throw new Error('Could not read client')
      if (existing.data) {
        const row = rowSchema.parse(existing.data)
        const fields = dbFields(input)
        if (Object.entries(fields).some(([key, value]) => row[key as keyof typeof row] !== value))
          throw new Error('Operation ID already used')
        return result(row.id)
      }
      const keys = new Set(clientIdentifierKeys(input).map(({ key }) => key))
      if (keys.size) {
        const rows = await fetchAllPages<unknown>(
          (from, to) =>
            db
              .from('clients')
              .select('id,tax_id,email,phone')
              .eq('tenant_id', grant.companyId)
              .order('id')
              .range(from, to),
          undefined,
          { continueUntilEmpty: true },
        )
        const contacts = z
          .array(
            z.object({
              id: z.string().uuid(),
              tax_id: z.string(),
              email: z.string(),
              phone: z.string(),
            }),
          )
          .parse(rows)
        if (
          contacts.some((row) =>
            clientIdentifierKeys({ taxId: row.tax_id, email: row.email, phone: row.phone }).some(
              ({ key }) => keys.has(key),
            ),
          )
        )
          throw new Error('Potential duplicate client')
      }
      const saved = await db
        .from('clients')
        .insert({ id: input.operationId, tenant_id: grant.companyId, ...dbFields(input) })
        .select('id')
        .single()
      if (saved.error || !saved.data) throw new Error('Could not create client')
      return result(z.object({ id: z.string().uuid() }).parse(saved.data).id)
    },
    async update(grant, { clientId, changes }) {
      await requireAccess(grant)
      const current = await db
        .from('clients')
        .select(columns)
        .eq('tenant_id', grant.companyId)
        .eq('id', clientId)
        .is('archived_at', null)
        .maybeSingle()
      if (current.error || !current.data) throw new Error('Client unavailable')
      const row = rowSchema.parse(current.data)
      validate({
        taxId: changes.taxId ?? row.tax_id,
        email: changes.email ?? row.email,
        phone: changes.phone ?? row.phone,
      })
      const saved = await db
        .from('clients')
        .update(dbFields(changes))
        .eq('tenant_id', grant.companyId)
        .eq('id', clientId)
        .is('archived_at', null)
        .select('id')
        .maybeSingle()
      if (saved.error || !saved.data) throw new Error('Could not update client')
      return result(clientId)
    },
  }
}

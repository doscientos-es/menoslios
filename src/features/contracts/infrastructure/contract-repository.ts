import type { ContractBillingFrequency } from '@/shared/domain/contract-billing'
import { createBrowserSupabaseClient } from '@/shared/lib/supabase/client'
import { fetchAllPages } from '@/shared/lib/supabase/fetch-all-pages'

import type { ContractNextCollection } from '../domain/contract-collection'
import type { ContractDocumentSections } from '../domain/contract-document-template'
import type { ContractExpiryWindow } from '../domain/contract-expiry'
import type { ContractStatus, ContractStatusFilter } from '../domain/contract-status'

export type { ContractStatus } from '../domain/contract-status'
export type BillingFrequency = ContractBillingFrequency

export type ServiceContract = {
  id: string
  tenant_id: string
  client_id: string
  origin_estimate_id: string | null
  location_id: string | null
  asset_id: string | null
  title: string
  status: ContractStatus
  starts_on: string
  ends_on: string | null
  preferred_start: string
  timezone: string
  price_cents: number
  billing_frequency: BillingFrequency
  renewal_mode: 'pending' | 'manual' | 'automatic'
  notes: string
  document_sections: ContractDocumentSections | null
  document_template_id: string | null
  document_template_name: string | null
  default_assigned_user_id: string | null
  assigned_user_ids: string[]
  work_team_id: string | null
  included_scope: Array<{
    description: string
    source_section_id?: string | null
    source_service_id?: string | null
    frequency?: string | null
  }>
  schedule_version: number
  signed_at?: string | null
  signed_by?: string | null
  signed_document_path?: string | null
  signed_document_name?: string | null
  updated_at: string
  created_at: string
}

export type ServiceContractListItem = ServiceContract & {
  next_collection: ContractNextCollection | null
}

export type ContractVisitRule = {
  id: string
  season: 'high' | 'low'
  months: number[]
  weekday: number
  every_n_weeks: number
  local_start: string
  duration_minutes: number
  title: string
}

export type ContractEvent = {
  id: string
  kind:
    | 'created'
    | 'rule_added'
    | 'status_changed'
    | 'details_updated'
    | 'service_updated'
    | 'signed'
    | 'signed_document_attached'
  payload: Record<string, unknown>
  occurred_at: string
}

export type ContractVisit = {
  id: string
  title: string
  contract_occurrence_on: string
  contract_schedule_version: number
  scheduled_start_at: string
  status: string
  assigned_user_id: string | null
  work_team_id: string | null
}

export type GenerationIssue = {
  id: string
  occurrence_on: string
  kind: 'invalid_local_time' | 'assignment_conflict'
  detail: string
  created_at: string
}

const columns =
  'id,tenant_id,client_id,origin_estimate_id,location_id,asset_id,title,status,starts_on,ends_on,preferred_start,timezone,price_cents,billing_frequency,renewal_mode,notes,document_sections,document_template_id,document_template_name,default_assigned_user_id,assigned_user_ids,work_team_id,included_scope,schedule_version,signed_at,signed_by,signed_document_path,signed_document_name,updated_at,created_at'

export async function findContractForEstimate(tenantId: string, estimateId: string) {
  const { data, error } = await createBrowserSupabaseClient()
    .from('service_contracts')
    .select('id')
    .eq('tenant_id', tenantId)
    .eq('origin_estimate_id', estimateId)
    .maybeSingle()
  if (error) throw new Error(error.message)
  return (data?.id as string | undefined) ?? null
}

export async function updateDraftContractDetails(input: {
  contract: ServiceContract
  startsOn: string
  endsOn: string
  renewal: ServiceContract['renewal_mode']
  notes: string
  operationId: string
}) {
  const { contract } = input
  const { error } = await createBrowserSupabaseClient().rpc('update_draft_contract_details', {
    p_tenant_id: contract.tenant_id,
    p_contract_id: contract.id,
    p_expected_updated_at: contract.updated_at,
    p_starts_on: input.startsOn,
    p_ends_on: input.endsOn || null,
    p_renewal_mode: input.renewal,
    p_notes: input.notes,
    p_operation_id: input.operationId,
  })
  if (error) throw new Error(error.message)
}

export async function updateContractGeneralDetails(input: {
  contract: ServiceContract
  startsOn: string
  endsOn: string
  renewal: ServiceContract['renewal_mode']
  notes: string
  locationId: string
  preferredStart: string
  people: string[]
  team: string | null
  operationId: string
}) {
  const { contract } = input
  const { error } = await createBrowserSupabaseClient().rpc('update_contract_general_details', {
    p_tenant_id: contract.tenant_id,
    p_contract_id: contract.id,
    p_expected_updated_at: contract.updated_at,
    p_starts_on: input.startsOn,
    p_ends_on: input.endsOn || null,
    p_renewal_mode: input.renewal,
    p_notes: input.notes,
    p_location_id: input.locationId,
    p_assigned_user_ids: input.people,
    p_work_team_id: input.team,
    p_operation_id: input.operationId,
    p_preferred_start: input.preferredStart,
  })
  if (error) throw new Error(error.message)
}

export async function convertAcceptedEstimateToContract(input: {
  tenantId: string
  estimateId: string
  locationId: string
  startsOn: string
  endsOn: string | null
  defaultAssignedUserId: string | null
  operationId: string
}) {
  const { data, error } = await createBrowserSupabaseClient().rpc(
    'convert_accepted_estimate_to_contract',
    {
      p_tenant_id: input.tenantId,
      p_estimate_id: input.estimateId,
      p_location_id: input.locationId,
      p_asset_id: null,
      p_starts_on: input.startsOn,
      p_ends_on: input.endsOn,
      p_default_assigned_user_id: input.defaultAssignedUserId,
      p_operation_id: input.operationId,
    },
  )
  if (error || typeof data !== 'string')
    throw new Error(error?.message ?? 'No se pudo crear el contrato.')
  return data
}

/** Filters shared by the paginated list and the filtered total. */
function filteredContractsQuery(
  tenantId: string,
  status: ContractStatusFilter,
  expiry: ContractExpiryWindow | undefined,
  projection: string,
  withCount = false,
) {
  let query = createBrowserSupabaseClient()
    .from('service_contracts')
    .select(projection, withCount ? { count: 'exact' } : undefined)
    .eq('tenant_id', tenantId)
  if (status === 'active') query = query.eq('status', 'active')
  if (status === 'inactive') query = query.neq('status', 'active')
  if (expiry?.kind === 'upcoming') {
    query = query.gte('ends_on', expiry.from).lte('ends_on', expiry.until)
  }
  if (expiry?.kind === 'expired') query = query.lt('ends_on', expiry.before)
  if (expiry?.kind === 'indefinite') query = query.is('ends_on', null)
  return query
}

export async function listServiceContracts(
  tenantId: string,
  page: number,
  status: ContractStatusFilter = 'all',
  expiry?: ContractExpiryWindow,
) {
  const pageSize = 20
  const db = createBrowserSupabaseClient()
  let query = filteredContractsQuery(tenantId, status, expiry, columns, true)
  if (expiry?.kind === 'upcoming') query = query.order('ends_on', { ascending: true })
  if (expiry?.kind === 'expired') query = query.order('ends_on', { ascending: false })
  const { data, count, error } = await query
    .order('created_at', { ascending: false })
    .order('id', { ascending: true })
    .range(page * pageSize, (page + 1) * pageSize - 1)
  if (error) throw new Error(error.message)
  const contracts = (data ?? []) as unknown as ServiceContract[]
  if (!contracts.length)
    return { items: [] as ServiceContractListItem[], count: count ?? 0, pageSize }
  const collections = await db.rpc('list_contract_next_collections', {
    p_tenant_id: tenantId,
    p_contract_ids: contracts.map((contract) => contract.id),
  })
  if (collections.error) throw new Error(collections.error.message)
  const byContract = new Map(
    ((collections.data ?? []) as (ContractNextCollection & { contract_id: string })[]).map(
      ({ contract_id, ...collection }) => [contract_id, collection],
    ),
  )
  const items: ServiceContractListItem[] = contracts.map((contract) => ({
    ...contract,
    next_collection: byContract.get(contract.id) ?? null,
  }))
  return { items, count: count ?? 0, pageSize }
}

/** Sum of `price_cents` over the filtered set (all pages, not just the visible one). */
export async function loadFilteredContractTotal(
  tenantId: string,
  status: ContractStatusFilter = 'all',
  expiry?: ContractExpiryWindow,
) {
  const rows = await fetchAllPages<{ price_cents: number }>(
    (from, to) =>
      filteredContractsQuery(tenantId, status, expiry, 'price_cents')
        .order('id', { ascending: true })
        .range(from, to),
    'No se pudo calcular el total de los contratos filtrados.',
    { continueUntilEmpty: true },
  )
  return rows.reduce((sum, row) => sum + Number(row.price_cents), 0)
}

export async function loadServiceContract(tenantId: string, contractId: string) {
  const db = createBrowserSupabaseClient()
  const [contractResult, rulesResult, eventsResult, visitsResult, issuesResult] = await Promise.all(
    [
      db
        .from('service_contracts')
        .select(columns)
        .eq('tenant_id', tenantId)
        .eq('id', contractId)
        .maybeSingle(),
      db
        .from('service_contract_visit_rules')
        .select('id,season,months,weekday,every_n_weeks,local_start,duration_minutes,title')
        .eq('tenant_id', tenantId)
        .eq('contract_id', contractId)
        .is('frequency', null)
        .eq('configured', true)
        .order('season'),
      db
        .from('service_contract_events')
        .select('id,kind,payload,occurred_at')
        .eq('tenant_id', tenantId)
        .eq('contract_id', contractId)
        .order('occurred_at', { ascending: false })
        .limit(30),
      db
        .from('service_visits')
        .select(
          'id,title,contract_occurrence_on,contract_schedule_version,scheduled_start_at,status,assigned_user_id,work_team_id',
        )
        .eq('tenant_id', tenantId)
        .eq('contract_id', contractId)
        .order('scheduled_start_at', { ascending: false })
        .limit(50),
      db
        .from('service_contract_generation_issues')
        .select('id,occurrence_on,kind,detail,created_at')
        .eq('tenant_id', tenantId)
        .eq('contract_id', contractId)
        .order('created_at', { ascending: false })
        .limit(30),
    ],
  )
  if (contractResult.error || !contractResult.data)
    throw new Error(contractResult.error?.message ?? 'Contrato no encontrado.')
  for (const result of [rulesResult, eventsResult, visitsResult, issuesResult]) {
    if (result.error) throw new Error(result.error.message)
  }
  return {
    contract: contractResult.data as ServiceContract,
    rules: (rulesResult.data ?? []) as ContractVisitRule[],
    events: (eventsResult.data ?? []) as ContractEvent[],
    visits: (visitsResult.data ?? []) as ContractVisit[],
    issues: (issuesResult.data ?? []) as GenerationIssue[],
  }
}

export async function createManualServiceContract(input: {
  tenantId: string
  clientId: string
  locationId: string
  title: string
  startsOn: string
  endsOn: string | null
  priceCents: number
  billingFrequency: BillingFrequency
  defaultAssignedUserId: string | null
  includedScope: Array<{ description: string }>
  operationId: string
}) {
  const { data, error } = await createBrowserSupabaseClient().rpc(
    'create_manual_service_contract',
    {
      p_tenant_id: input.tenantId,
      p_client_id: input.clientId,
      p_location_id: input.locationId,
      p_asset_id: null,
      p_title: input.title.trim(),
      p_starts_on: input.startsOn,
      p_ends_on: input.endsOn,
      p_price_cents: input.priceCents,
      p_billing_frequency: input.billingFrequency,
      p_default_assigned_user_id: input.defaultAssignedUserId,
      p_included_scope: input.includedScope,
      p_extras_policy: {},
      p_operation_id: input.operationId,
    },
  )
  if (error || typeof data !== 'string')
    throw new Error(error?.message ?? 'No se pudo crear el contrato.')
  return data
}

export async function addContractVisitRule(input: {
  tenantId: string
  contractId: string
  expectedUpdatedAt: string
  season: ContractVisitRule['season']
  months: number[]
  weekday: number
  everyNWeeks: number
  localStart: string
  durationMinutes: number
  title: string
  operationId: string
}) {
  const { data, error } = await createBrowserSupabaseClient().rpc('add_contract_visit_rule', {
    p_tenant_id: input.tenantId,
    p_contract_id: input.contractId,
    p_expected_updated_at: input.expectedUpdatedAt,
    p_season: input.season,
    p_months: input.months,
    p_weekday: input.weekday,
    p_every_n_weeks: input.everyNWeeks,
    p_local_start: input.localStart,
    p_duration_minutes: input.durationMinutes,
    p_title: input.title.trim(),
    p_operation_id: input.operationId,
  })
  if (error || typeof data !== 'string')
    throw new Error(error?.message ?? 'No se pudo guardar la frecuencia.')
  return data
}

export async function transitionServiceContract(input: {
  tenantId: string
  contractId: string
  expectedUpdatedAt: string
  nextStatus: Exclude<ContractStatus, 'draft'>
  reason: string
  operationId: string
}) {
  const { error } = await createBrowserSupabaseClient().rpc('transition_service_contract', {
    p_tenant_id: input.tenantId,
    p_contract_id: input.contractId,
    p_expected_updated_at: input.expectedUpdatedAt,
    p_next_status: input.nextStatus,
    p_reason: input.reason.trim(),
    p_operation_id: input.operationId,
  })
  if (error) throw new Error(error.message)
}

export async function generateContractVisits(
  tenantId: string,
  from: string | null = null,
  through: string | null = null,
) {
  const { data, error } = await createBrowserSupabaseClient().rpc('generate_contract_visits', {
    p_tenant_id: tenantId,
    p_from: from,
    p_through: through,
  })
  if (error) throw new Error(error.message)
  return Number(data ?? 0)
}

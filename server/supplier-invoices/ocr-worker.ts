import { createClient } from '@supabase/supabase-js'
import { z } from 'zod'

import { invoiceOcrResult } from '../../src/features/supplier-invoices/domain/supplier-ocr.js'
import { aiConfig } from '../ai/provider-config.js'
import { generateSuggestion } from '../ai/provider.js'
import { parseAiRequest } from '../ai/request.js'

const claimedJob = z.object({
  id: z.string().uuid(),
  tenant_id: z.string().uuid(),
  invoice_id: z.string().uuid(),
  requested_by: z.string().uuid(),
  lease: z.string().uuid(),
  path: z.string(),
  mimeType: z.enum(['application/pdf', 'image/jpeg', 'image/png', 'image/webp']),
  hash: z.string().regex(/^[0-9a-f]{64}$/),
})

function verifyPageLimit(buffer: Buffer) {
  // Reject PDFs whose page count can't be bounded with the available parser.
  const text = buffer
    .toString('latin1')
    .replace(/#([\da-f]{2})/gi, (_, code: string) => String.fromCharCode(Number.parseInt(code, 16)))
  const count = [...text.matchAll(/\/Type\s*\/Page(?=[\s/<>()\x5b\x5d])/g)].length
  if (
    /\/(?:ObjStm|Encrypt)\b/.test(text) ||
    !/startxref\s+\d+/.test(text) ||
    count === 0 ||
    count > 30
  )
    throw new Error('page_limit')
}

export async function processSupplierInvoiceOcr(env: NodeJS.ProcessEnv) {
  const config = aiConfig(env)
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY || !config) return
  const admin = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const claim = await admin.rpc('claim_supplier_invoice_ocr')
  if (claim.error) throw new Error('supplier_ocr_claim_failed')
  if (claim.data === null) return
  const job = claimedJob.parse(claim.data)
  let result: z.infer<typeof invoiceOcrResult> | null = null
  let failure: string | null = null
  try {
    if (!job.path.startsWith(job.tenant_id + '/' + job.invoice_id + '/' + job.hash + '.'))
      throw new Error('invalid_document')
    const { data, error } = await admin.storage
      .from('supplier-invoice-originals')
      .download(job.path)
    if (error || !data || data.size > 2_000_000) throw new Error('invalid_document')
    const bytes = Buffer.from(await data.arrayBuffer())
    const digest = Buffer.from(
      await crypto.subtle.digest('SHA-256', Uint8Array.from(bytes)),
    ).toString('hex')
    if (digest !== job.hash) throw new Error('invalid_document')
    if (job.mimeType === 'application/pdf') verifyPageLimit(bytes)
    const input = parseAiRequest({
      task: 'supplier-invoice',
      document: { mimeType: job.mimeType, data: bytes.toString('base64') },
    })
    const reservation = await admin.rpc('reserve_ai_request', {
      p_tenant: job.tenant_id,
      p_user: job.requested_by,
      p_task: 'receipt',
    })
    if (reservation.error) throw new Error('reservation_failed')
    if (reservation.data !== 'allowed')
      throw new Error(reservation.data === 'limit' ? 'limit' : 'forbidden')
    result = invoiceOcrResult.parse(await generateSuggestion(input, config))
  } catch (error) {
    const expected = ['invalid_document', 'page_limit', 'limit', 'forbidden', 'ai_input_too_large']
    failure =
      error instanceof Error && expected.includes(error.message) ? error.message : 'unavailable'
  }
  const done = await admin.rpc('finish_supplier_invoice_ocr', {
    p_job: job.id,
    p_lease: job.lease,
    p_provider: config.provider,
    p_model: config.model,
    p_output: result,
    p_error: failure,
  })
  if (done.error) throw new Error('supplier_ocr_completion_failed')
}

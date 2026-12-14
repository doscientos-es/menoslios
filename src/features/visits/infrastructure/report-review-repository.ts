import { browserFileStorage, downloadStorageBlob } from '@/shared/lib/supabase/browser-file-storage'
import { createBrowserSupabaseClient } from '@/shared/lib/supabase/client'

export type PendingReportReview = {
  report_version_id: string
  visit_id: string
  version: number
  closed_at: string
  visit_title: string | null
  client_name: string | null
}

const pageSize = 20

export async function listPendingReportReviews(tenantId: string, page: number) {
  const { data, error } = await createBrowserSupabaseClient().rpc(
    'list_pending_visit_report_reviews',
    {
      p_tenant_id: tenantId,
      p_offset: page * pageSize,
    },
  )
  if (error) throw new Error(error.message)
  const rows = (data ?? []) as PendingReportReview[]
  return { items: rows.slice(0, pageSize), hasMore: rows.length > pageSize }
}

export type VisitReportReview = { review: PendingReportReview; reviewed: boolean }

/** Latest closed report of one visit, independent of the page it would occupy in the inbox. */
export async function loadReportReviewForVisit(
  tenantId: string,
  visitId: string,
): Promise<VisitReportReview | null> {
  const db = createBrowserSupabaseClient()
  const { data, error } = await db
    .from('service_visit_report_versions')
    .select('id,visit_id,version,closed_at,snapshot')
    .eq('tenant_id', tenantId)
    .eq('visit_id', visitId)
    .order('version', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (error) throw new Error(error.message)
  if (!data) return null
  const reviews = await db
    .from('service_visit_report_reviews')
    .select('report_version_id')
    .eq('tenant_id', tenantId)
    .eq('report_version_id', data.id)
    .limit(1)
  if (reviews.error) throw new Error(reviews.error.message)
  const snapshot = data.snapshot as {
    visit?: { title?: string }
    client?: { name?: string }
  } | null
  return {
    reviewed: Boolean(reviews.data?.length),
    review: {
      report_version_id: data.id,
      visit_id: data.visit_id,
      version: data.version,
      closed_at: data.closed_at,
      visit_title: snapshot?.visit?.title ?? null,
      client_name: snapshot?.client?.name ?? null,
    },
  }
}

export async function reviewClosedReport(tenantId: string, reportVersionId: string) {
  const { data, error } = await createBrowserSupabaseClient().rpc('review_closed_visit_report', {
    p_tenant_id: tenantId,
    p_report_version_id: reportVersionId,
  })
  if (error || data !== true) throw new Error(error?.message ?? 'No se pudo confirmar la revisión.')
}

export async function downloadClosedReportPdf(tenantId: string, reportVersionId: string) {
  try {
    return await downloadStorageBlob(
      browserFileStorage('visit-report-pdfs'),
      `${tenantId}/${reportVersionId}.pdf`,
    )
  } catch {
    throw new Error('El PDF aún no está disponible o no se pudo descargar.')
  }
}

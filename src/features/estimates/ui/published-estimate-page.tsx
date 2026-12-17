import { Button, buttonVariants } from '@doscientos/ui'
import { useQuery } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { useRef, useState } from 'react'

import { can, useSession } from '@/features/auth'
import { MaterialShortages } from '@/features/catalog'
import { findContractForEstimate } from '@/features/contracts/application/contract-actions'
import { convertAcceptedEstimate, findWorkOrderForEstimate } from '@/features/work-orders'
import type { Client, Estimate, TenantData } from '@/shared/domain/types'
import { useActionLock } from '@/shared/lib/use-action-lock'
import { browserOnline } from '@/shared/lib/use-browser-online'
import { ContentError, ContentLoading } from '@/shared/ui/content-states'
import { StatusBadge } from '@/shared/ui/status-badge'
import { WorkspacePageHeading, WorkspacePageTabs } from '@/shared/ui/workspace-page-chrome'

import {
  loadEstimateReminder,
  loadManualEstimateAcceptance,
  loadPublishedEstimate,
} from '../application/estimate-publication-actions'
import { resolveEstimateSection, type EstimateSectionId } from '../domain/estimate-navigation'
import { estimateCanBeReminded } from '../domain/estimate-reminder'
import { EstimateChangeRequestInbox } from './estimate-change-request-inbox'
import { EstimateContractConversion } from './estimate-contract-conversion'
import { EstimateDesignWorkspace } from './estimate-design-workspace'
import { EstimateNavigation } from './estimate-navigation'
import { EstimateOptionsMenu } from './estimate-options-menu'
import { EstimatePaymentMilestones } from './estimate-payment-milestones'
import { EstimateReminderDialog } from './estimate-reminder-dialog'
import { EstimateSendMenu } from './estimate-send-menu'
import type { EstimateDocumentActions } from './use-estimate-document-actions'
import { useEstimatePrint } from './use-estimate-print'

export function PublishedEstimatePage({
  estimate,
  client,
  tenantId,
  ledger,
  actions,
  approval,
  section,
}: {
  estimate: Estimate
  client: Client | undefined
  tenantId: string
  ledger: TenantData['ledger']
  actions: Pick<EstimateDocumentActions, 'copyPublicLink' | 'sendByWhatsapp' | 'whatsappAvailable'>
  approval?: { pending: boolean; run: () => Promise<void> } | undefined
  section?: EstimateSectionId
}) {
  const estimateId = estimate.id
  const accepted = estimate.status === 'accepted'
  const role = useSession()?.role
  const canEdit = can(role, 'estimates:write')
  const navigate = useNavigate()
  const { documentRef, print } = useEstimatePrint()
  const [converting, setConverting] = useState(false)
  const planningLock = useActionLock()
  const conversionOperation = useRef<{ estimateKey: string; id: string } | null>(null)
  const estimateKey = `${tenantId}:${estimateId}`
  const [planningError, setPlanningError] = useState<{
    estimateKey: string
    message: string
  } | null>(null)
  const publication = useQuery({
    queryKey: ['estimate-publication', tenantId, estimateId],
    queryFn: () => loadPublishedEstimate(tenantId, estimateId),
  })
  const existingWork = useQuery({
    queryKey: ['estimate-work', tenantId, estimateId],
    queryFn: () => findWorkOrderForEstimate(tenantId, estimateId),
    enabled: accepted,
  })
  const existingContract = useQuery({
    queryKey: ['estimate-contract', tenantId, estimateId],
    queryFn: () => findContractForEstimate(tenantId, estimateId),
    enabled: accepted,
  })
  const manualAcceptance = useQuery({
    queryKey: ['estimate-manual-acceptance', tenantId, estimateId],
    queryFn: () => loadManualEstimateAcceptance(tenantId, estimateId),
    enabled: accepted && can(role, 'estimates:write'),
  })

  async function openWorkPlanning() {
    if (!canPlanWork || !planningLock.acquire()) return
    setConverting(true)
    setPlanningError(null)
    try {
      if (!browserOnline()) {
        setPlanningError({
          estimateKey,
          message:
            'No tienes conexión. Cuando vuelvas a estar en línea, pulsa «Programar trabajo».',
        })
        return
      }
      // The RPC returns the existing job atomically, even if the separate read failed.
      if (conversionOperation.current?.estimateKey !== estimateKey) {
        conversionOperation.current = { estimateKey, id: crypto.randomUUID() }
      }
      const workOrderId = await convertAcceptedEstimate(
        tenantId,
        estimateId,
        conversionOperation.current.id,
      )
      await navigate({
        to: '/trabajos/$workOrderId',
        params: { workOrderId },
        hash: 'planificacion',
        hashScrollIntoView: false,
      })
    } catch (error) {
      setPlanningError({
        estimateKey,
        message:
          error instanceof Error
            ? error.message
            : 'Vuelve a pulsar «Programar trabajo». Si el trabajo ya existe, se abrirá sin duplicarlo.',
      })
    } finally {
      setConverting(false)
      planningLock.release()
    }
  }

  const snapshot = publication.data
  if (!snapshot) {
    return publication.isError ? (
      <ContentError
        title="No se pudo cargar la versión publicada"
        onRetry={() => publication.refetch()}
      />
    ) : (
      <ContentLoading label="Cargando versión publicada…" layout="detail" />
    )
  }

  const workId = accepted ? existingWork.data : null
  const contractId = accepted ? existingContract.data : null
  const { automaticContract, conversionDestination } = snapshot.estimate
  const canPlanWork = accepted && conversionDestination !== 'contract' && can(role, 'work:write')
  const canRemind = canEdit && estimateCanBeReminded(estimate)

  const manualApproval = accepted ? manualAcceptance.data : null
  const publishedSection = resolveEstimateSection(section, 'published')

  return (
    <div className="min-w-0 space-y-5 sm:space-y-8">
      <nav
        aria-label="Ruta de presupuestos"
        className="text-muted-foreground flex flex-wrap gap-2 text-sm"
      >
        <Link to="/presupuestos" className="hover:text-foreground">
          Presupuestos
        </Link>
        <span aria-hidden="true">/</span>
        <span aria-current="page" className="text-foreground">
          {estimate.number}
        </span>
      </nav>
      <WorkspacePageHeading
        title={
          <>
            {estimate.number} <StatusBadge status={estimate.status} />
          </>
        }
        actions={
          <>
            <Link
              to="/presupuestos/$estimateId"
              params={{ estimateId }}
              search={{ seccion: 'documento' }}
              className={buttonVariants({
                variant: canPlanWork || workId || contractId ? 'outline' : 'default',
                className: 'min-h-11 shrink-0 sm:min-h-10',
              })}
            >
              Ver
            </Link>
            {canEdit ? (
              <EstimateSendMenu
                estimateId={estimateId}
                estimateNumber={estimate.number}
                hasEmail={Boolean(client?.email?.trim())}
                onSendWhatsapp={actions.whatsappAvailable ? actions.sendByWhatsapp : undefined}
                shareToken={estimate.publicToken}
              />
            ) : null}
            {canRemind ? (
              <EstimateReminderDialog
                key={`${tenantId}:${estimateId}`}
                estimateId={estimateId}
                tenantId={tenantId}
                client={client}
                load={loadEstimateReminder}
              />
            ) : null}
            {workId ? (
              <Link
                to="/trabajos/$workOrderId"
                params={{ workOrderId: workId }}
                {...(canPlanWork ? { hash: 'planificacion', hashScrollIntoView: false } : {})}
                className={buttonVariants()}
              >
                {canPlanWork ? 'Programar trabajo' : 'Abrir trabajo'}
              </Link>
            ) : canPlanWork ? (
              <Button isDisabled={converting} onPress={() => void openWorkPlanning()}>
                {converting ? 'Preparando trabajo…' : 'Programar trabajo'}
              </Button>
            ) : null}
            {contractId ? (
              <Link
                to="/contratos/$contractId"
                params={{ contractId }}
                className={buttonVariants()}
              >
                Abrir contrato
              </Link>
            ) : null}
            {can(role, 'invoices:write') && (estimate.status === 'sent' || accepted) ? (
              <Link
                to="/facturas"
                search={{ tab: 'proformas', proforma: 'nueva', presupuestoProforma: estimateId }}
                className={buttonVariants({ variant: 'outline' })}
              >
                Crear proforma
              </Link>
            ) : null}
            <EstimateOptionsMenu
              estimateId={estimateId}
              draft={false}
              canEdit={canEdit}
              approval={approval}
              {...(canEdit ? { onCopyLink: actions.copyPublicLink } : {})}
              onPrint={print}
            />
          </>
        }
      />
      <WorkspacePageTabs>
        <EstimateNavigation estimateId={estimateId} section={publishedSection} mode="published" />
      </WorkspacePageTabs>
      <p className="text-muted-foreground max-w-2xl text-sm">
        {conversionDestination === 'contract' ? 'Mantenimiento' : 'Instalación'}
      </p>
      {canPlanWork && planningError?.estimateKey === estimateKey ? (
        <div role="alert" className="border-warning/40 bg-warning/5 rounded-lg border p-3 text-sm">
          <p className="font-medium">No se pudo abrir la planificación.</p>
          <p className="text-muted-foreground mt-1">
            Tu presupuesto sigue aceptado. {planningError.message}
          </p>
        </div>
      ) : null}
      <section aria-label="Documento" hidden={publishedSection !== 'documento'}>
        <div className="@container print:[container-type:normal]">
          <EstimateDesignWorkspace
            estimate={snapshot.estimate}
            client={snapshot.client}
            tenant={snapshot.tenant}
            documentRef={documentRef}
          />
        </div>
      </section>
      {publishedSection === 'gestion' ? (
        <aside aria-label="Gestión del presupuesto" className="min-w-0 space-y-5 print:hidden">
          {canEdit ? (
            <EstimateChangeRequestInbox
              tenantId={tenantId}
              estimateId={estimateId}
              client={client}
            />
          ) : null}
          {accepted && can(role, 'catalog:read') ? (
            <MaterialShortages estimateId={estimateId} />
          ) : null}
          {manualApproval || estimate.emailSentAt ? (
            <details className="text-muted-foreground text-sm">
              <summary className="cursor-pointer font-medium">
                Detalles de aprobación y envío
              </summary>
              {manualApproval ? (
                <p className="mt-2">
                  Aprobado en oficina el{' '}
                  {new Date(manualApproval.accepted_at).toLocaleString('es-ES')}
                  {' · '}
                  {manualApproval.accepted_by}. {manualApproval.evidence_description}
                </p>
              ) : null}
              {estimate.emailSentAt ? (
                <p className="mt-2">
                  Último envío confirmado: {new Date(estimate.emailSentAt).toLocaleString('es-ES')}
                </p>
              ) : null}
            </details>
          ) : null}
          {accepted &&
          !automaticContract &&
          conversionDestination === 'contract' &&
          !contractId &&
          can(role, 'contracts:write') ? (
            <EstimateContractConversion
              tenantId={tenantId}
              estimateId={estimateId}
              clientId={estimate.clientId}
              checkingExisting={existingContract.isPending}
              refreshExisting={existingContract.refetch}
            />
          ) : null}
          {accepted && automaticContract && !contractId ? (
            <div className="rounded-lg border p-4" aria-live="polite">
              <p>
                {existingContract.isPending
                  ? 'Cargando el contrato creado al aceptar…'
                  : 'No se pudo recuperar el contrato. Recarga para consultar el resultado; no vuelvas a aceptar el presupuesto.'}
              </p>
              <Button variant="outline" onPress={() => void existingContract.refetch()}>
                Recargar contrato
              </Button>
            </div>
          ) : null}
          {snapshot.source === 'migration' ? (
            <p className="border-warning/40 bg-warning/5 rounded-lg border p-3 text-sm">
              Esta copia se reconstruyó durante la migración con los datos disponibles entonces; no
              acredita el contenido exacto del envío original.
            </p>
          ) : null}
          <section
            aria-label="Resumen del presupuesto"
            className="border-border bg-card grid min-w-0 gap-2 rounded-lg border p-3 text-sm sm:grid-cols-3 sm:gap-4 sm:p-4 @min-[70rem]:grid-cols-1"
          >
            <div className="min-w-0">
              <span className="text-muted-foreground block text-xs">Título</span>
              <p className="font-medium break-words">{snapshot.estimate.title}</p>
            </div>
            <div className="min-w-0">
              <span className="text-muted-foreground block text-xs">Cliente</span>
              <p className="break-words">{snapshot.client?.name ?? 'Cliente no disponible'}</p>
            </div>
            <div>
              <span className="text-muted-foreground block text-xs">Válido hasta</span>
              <p>{snapshot.estimate.validUntil || 'Sin fecha'}</p>
            </div>
          </section>
          <EstimatePaymentMilestones
            estimate={snapshot.estimate}
            ledger={ledger}
            readOnly
            accepted={accepted}
            canCreateProforma={estimate.status === 'sent' || accepted}
          />
        </aside>
      ) : null}
    </div>
  )
}

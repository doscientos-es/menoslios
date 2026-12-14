import { Button, Card, CardContent, CardHeader, CardTitle } from '@doscientos/ui'
import { Eye, Sparkle, WhatsappLogo } from '@phosphor-icons/react'
import { Link } from '@tanstack/react-router'
import { useEffect, useState, type ReactNode } from 'react'

import { useAiAccess, useAiChat } from '@/features/ai'
import { can, useSession } from '@/features/auth'
import { IncidentQuoteDraftContext } from '@/features/incidents'
import { formLimits } from '@/shared/domain/form-limits'
import type { Estimate, TenantData } from '@/shared/domain/types'
import { useTenantData } from '@/shared/store/store'
import { fieldIcons } from '@/shared/ui/field-icons'
import { TextareaField } from '@/shared/ui/form'
import { PageNotFound } from '@/shared/ui/page-states'
import { StatusBadge } from '@/shared/ui/status-badge'
import { WorkspacePageHeading, WorkspacePageTabs } from '@/shared/ui/workspace-page-chrome'

import {
  estimateSectionLabels,
  resolveEstimateSection,
  type EstimateSection,
  type EstimateSectionId,
} from '../domain/estimate-navigation'
import { EstimateAutoSaveStatus } from './estimate-auto-save-status'
import { EstimateBlockPicker } from './estimate-block-picker'
import { useEstimateDraft, usePatchEstimate } from './estimate-draft-context'
import { EstimateDraftDetails } from './estimate-draft-details'
import { EstimateDraftPreview } from './estimate-draft-preview'
import {
  EstimateCreationNavigation,
  focusEstimateCreationSection,
  EstimateNavigation,
} from './estimate-navigation'
import { EstimateOptionsMenu } from './estimate-options-menu'
import { EstimatePaymentMilestones } from './estimate-payment-milestones'
import { EstimatePricingEditor } from './estimate-pricing-editor'
import { EstimateSectionsEditor } from './estimate-sections-editor'
import { EstimateTemplateField } from './estimate-template-field'
import { ManualAcceptanceFiscalDialog } from './manual-acceptance-fiscal-dialog'
import { PublishedEstimatePage } from './published-estimate-page'
import { ServiceProposalAssistant } from './service-proposal-assistant'
import { useEstimateDocumentActions } from './use-estimate-document-actions'

export function EstimateEditorPage({
  estimateId,
  proposalReview,
  section,
}: {
  estimateId: string
  proposalReview?: ReactNode
  section?: EstimateSectionId
}) {
  const data = useTenantData()
  const creation = useEstimateDraft()
  const estimate = creation?.estimate ?? data.estimates.find(({ id }) => id === estimateId)
  if (!estimate) {
    return (
      <PageNotFound
        title="Este presupuesto ya no existe"
        description="Puede que lo hayas borrado. Vuelve a la lista para ver los que tienes."
        backTo="/presupuestos"
        backLabel="Ver mis presupuestos"
      />
    )
  }
  return (
    <EstimateEditor
      key={estimate.id}
      estimate={estimate}
      data={data}
      proposalReview={proposalReview}
      {...(section ? { section } : {})}
    />
  )
}

function EstimateEditor({
  estimate,
  data,
  proposalReview,
  section,
}: {
  estimate: Estimate
  data: TenantData
  proposalReview?: ReactNode
  section?: EstimateSectionId
}) {
  const { clients, catalog, tenant, ledger } = data
  const creation = useEstimateDraft()
  const isNewEstimate = Boolean(creation)
  const patchEstimate = usePatchEstimate()
  const session = useSession()
  const chat = useAiChat()
  const setChatEstimate = chat?.setEstimate
  const [preview, setPreview] = useState(false)
  const client = clients.find(({ id }) => id === estimate.clientId)
  const canEdit = can(session?.role, 'estimates:write')
  const aiAccess = useAiAccess(tenant.id, creation && canEdit ? session?.userId : undefined)
  const canApprove =
    !creation && canEdit && (estimate.status === 'draft' || estimate.status === 'sent')
  const actions = useEstimateDocumentActions({ estimate, client, tenantId: tenant.id, canApprove })
  const { copyPublicLink, sendByEmail, sendByWhatsapp, approve, acceptingManually } = actions

  useEffect(() => {
    if (
      !setChatEstimate ||
      !canEdit ||
      estimate.status !== 'draft' ||
      creation?.submitted ||
      creation?.busy
    )
      return
    setChatEstimate({
      estimate,
      apply: (patch) => patchEstimate(estimate.id, patch),
      isNew: isNewEstimate,
    })
    return () => setChatEstimate(null)
  }, [
    setChatEstimate,
    canEdit,
    estimate,
    creation?.submitted,
    creation?.busy,
    isNewEstimate,
    patchEstimate,
  ])

  const approval = canApprove ? { pending: acceptingManually, run: approve } : undefined
  const fiscalDialog = actions.fiscalDialog ? (
    <ManualAcceptanceFiscalDialog {...actions.fiscalDialog} />
  ) : null
  const primaryEmail = !creation && canEdit && Boolean(client?.email?.trim())
  const primaryWhatsapp = !creation && canEdit && !primaryEmail && Boolean(client?.phone?.trim())
  const showConditions = estimate.documentFormat !== 'sections'
  const draftSection = resolveEstimateSection(section, 'draft', showConditions)

  useEffect(() => {
    if (isNewEstimate && section && draftSection !== 'datos')
      focusEstimateCreationSection(draftSection)
  }, [isNewEstimate, section, draftSection])

  if (estimate.status !== 'draft') {
    return (
      <>
        <PublishedEstimatePage
          estimate={estimate}
          client={client}
          tenantId={tenant.id}
          ledger={ledger}
          actions={actions}
          approval={approval}
          {...(section ? { section } : {})}
        />
        {fiscalDialog}
      </>
    )
  }

  if (preview) {
    return (
      <EstimateDraftPreview
        estimate={estimate}
        client={client}
        tenant={tenant}
        canEdit={canEdit}
        onBack={() => setPreview(false)}
      />
    )
  }

  return (
    <div className="space-y-5">
      {fiscalDialog}
      <nav
        aria-label="Ruta de presupuestos"
        className="text-muted-foreground flex flex-wrap gap-2 text-sm"
      >
        <Link to="/presupuestos" className="hover:text-foreground">
          Presupuestos
        </Link>
        <span aria-hidden="true">/</span>
        <span aria-current="page" className="text-foreground">
          {creation ? 'Nuevo presupuesto' : estimate.number}
        </span>
      </nav>
      <WorkspacePageHeading
        title={
          creation ? (
            'Nuevo presupuesto'
          ) : (
            <>
              <span className="max-md:hidden">Presupuesto </span>
              {estimate.number} <StatusBadge status={estimate.status} />
            </>
          )
        }
        actions={
          <>
            {creation && aiAccess.data && !creation.submitted ? (
              <Button
                type="button"
                variant="outline"
                className="min-h-10"
                onPress={() =>
                  chat?.open(
                    'Prepara un presupuesto con estas fotos. Voy a adjuntarlas para que propongas las partidas y me indiques qué información falta. No inventes medidas ni precios.',
                  )
                }
              >
                <Sparkle aria-hidden="true" className="size-4" /> Preparar con fotos
              </Button>
            ) : null}
            {primaryEmail ? (
              <Button className="min-h-10" onPress={() => void sendByEmail()}>
                {fieldIcons.mail}
                Enviar por email
              </Button>
            ) : primaryWhatsapp ? (
              <Button className="min-h-10" onPress={() => void sendByWhatsapp()}>
                <WhatsappLogo aria-hidden="true" className="size-4 shrink-0" />
                Preparar por WhatsApp
              </Button>
            ) : (
              <Button
                variant={creation ? 'outline' : 'default'}
                className="min-h-10"
                onPress={() => setPreview(true)}
              >
                <Eye aria-hidden="true" className="size-4 shrink-0" />
                Diseño y vista previa
              </Button>
            )}
            {!creation && canEdit ? (
              <EstimateOptionsMenu
                estimateId={estimate.id}
                draft
                canEdit
                approval={approval}
                {...(primaryEmail || primaryWhatsapp ? { onPreview: () => setPreview(true) } : {})}
                onCopyLink={copyPublicLink}
                {...(!primaryWhatsapp ? { onSendWhatsapp: sendByWhatsapp } : {})}
              />
            ) : null}
          </>
        }
      />
      <WorkspacePageTabs>
        {creation ? (
          <EstimateCreationNavigation
            showConditions={showConditions}
            showPayment={estimate.conversionDestination !== 'contract'}
          />
        ) : (
          <EstimateNavigation
            estimateId={estimate.id}
            section={draftSection}
            mode="draft"
            showConditions={showConditions}
          />
        )}
      </WorkspacePageTabs>
      <p className="max-w-2xl text-sm">
        <span className="font-medium">{client?.name ?? 'Sin cliente'}</span>
        {estimate.validUntil ? (
          <span className="text-muted-foreground">{` · Válido hasta ${estimate.validUntil}`}</span>
        ) : null}
      </p>

      <fieldset disabled={creation?.submitted} className="min-w-0 space-y-5">
        {creation || draftSection === 'datos' ? (
          <DraftSection section="datos" continuous={isNewEstimate}>
            {!creation && canEdit ? (
              <IncidentQuoteDraftContext
                tenantId={tenant.id}
                estimateId={estimate.id}
                clientId={estimate.clientId}
                unpriced={estimate.lines.some((item) => item.unitPriceCents === 0)}
              />
            ) : null}
            <EstimateDraftDetails key={estimate.id} estimate={estimate} clients={clients} />
            {proposalReview}

            <EstimateTemplateField
              tenant={tenant}
              design={estimate.documentDesign}
              onChange={(documentDesign) => patchEstimate(estimate.id, { documentDesign })}
            />
          </DraftSection>
        ) : null}

        {creation || draftSection === 'partidas' ? (
          <DraftSection section="partidas" continuous={isNewEstimate}>
            {estimate.documentFormat === 'sections' ? (
              <>
                <EstimateBlockPicker
                  estimate={estimate}
                  blocks={tenant.documentLibrary?.blocks ?? []}
                />
                <EstimateSectionsEditor estimate={estimate} catalog={catalog} />
              </>
            ) : (
              <Card className="@container">
                {creation ? null : (
                  <CardHeader>
                    <CardTitle>Partidas</CardTitle>
                  </CardHeader>
                )}
                <CardContent className="space-y-4">
                  <EstimatePricingEditor estimate={estimate} catalog={catalog} />
                </CardContent>
              </Card>
            )}
          </DraftSection>
        ) : null}

        {(creation ? estimate.conversionDestination !== 'contract' : draftSection === 'cobro') ? (
          <DraftSection section="cobro" continuous={isNewEstimate}>
            <EstimatePaymentMilestones estimate={estimate} ledger={ledger} />
          </DraftSection>
        ) : null}

        {(creation || draftSection === 'condiciones') && showConditions ? (
          <DraftSection section="condiciones" continuous={isNewEstimate}>
            <Card>
              {creation ? null : (
                <CardHeader>
                  <CardTitle>Descripción y condiciones</CardTitle>
                </CardHeader>
              )}
              <CardContent className="space-y-4">
                <ServiceProposalAssistant
                  clauses={estimate.clauses}
                  onChange={(clauses) => patchEstimate(estimate.id, { clauses })}
                />
                <EstimateBlockPicker
                  estimate={estimate}
                  blocks={tenant.documentLibrary?.blocks ?? []}
                />
                <TextareaField
                  label="Condiciones"
                  hideLabel
                  placeholder="Forma de pago, plazos, garantía, qué incluye y qué no…"
                  value={estimate.clauses}
                  maxLength={formLimits.estimateClauses}
                  helper={`Máximo ${formLimits.estimateClauses} caracteres.`}
                  onChange={(clauses) => patchEstimate(estimate.id, { clauses })}
                />
              </CardContent>
            </Card>
          </DraftSection>
        ) : null}
      </fieldset>

      {creation ? (
        <div className="space-y-3 border-t pt-4">
          <p className="text-muted-foreground text-sm">
            {creation.submitted
              ? 'La creación está pendiente de confirmación. Reintenta sin duplicar el presupuesto.'
              : creation.fromProposal
                ? 'Se guardará como borrador. No se enviará al cliente.'
                : 'El presupuesto no se guardará hasta que pulses «Crear presupuesto».'}
          </p>
          {creation.error ? (
            <p role="alert" className="text-destructive text-sm">
              {creation.error}
            </p>
          ) : null}
          <div className="flex flex-col-reverse gap-2 md:flex-row md:items-center md:justify-end md:gap-3">
            <Link to="/presupuestos" className="text-sm underline">
              Cancelar
            </Link>
            <Button type="submit" className="max-md:w-full" isDisabled={creation.busy}>
              {creation.busy
                ? 'Creando presupuesto…'
                : creation.submitted
                  ? 'Reintentar creación'
                  : creation.fromProposal
                    ? 'Guardar borrador'
                    : 'Crear presupuesto'}
            </Button>
          </div>
        </div>
      ) : (
        <EstimateAutoSaveStatus />
      )}
    </div>
  )
}

/** Saved estimates keep their existing tab layout; creation gets actual scroll targets. */
function DraftSection({
  section,
  continuous,
  children,
}: {
  section: EstimateSection
  continuous: boolean
  children: ReactNode
}) {
  if (!continuous) return <>{children}</>
  const id = `presupuesto-${section}`
  return (
    <section
      id={id}
      aria-labelledby={`${id}-heading`}
      tabIndex={-1}
      className="scroll-mt-32 space-y-3 border-t pt-5 focus:outline-none"
    >
      <h2 id={`${id}-heading`} className="text-xl font-semibold">
        {estimateSectionLabels[section]}
      </h2>
      {children}
    </section>
  )
}

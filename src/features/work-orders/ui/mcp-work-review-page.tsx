import { Button, Card, CardContent, toast } from '@doscientos/ui'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { useRef, useState } from 'react'

import { useSession } from '@/features/auth'
import {
  formatWorkPlanningHints,
  workReviewInputSchema,
  type StagedWorkReview,
  type WorkReviewInput,
} from '@/shared/domain/mcp-work-review'
import { useTenantData } from '@/shared/store/store'
import { SelectField, TextareaField, TextField } from '@/shared/ui/form'
import { PageNotFound } from '@/shared/ui/page-states'
import { WorkspacePageHeading } from '@/shared/ui/workspace-page-chrome'

import { createReviewedWork, mcpWorkReviewQuery } from '../application/mcp-work-review-actions'
import { loadWorkTargetOptions } from '../application/work-order-actions'

const kindLabels = {
  installation: 'Instalación',
  repair: 'Reparación',
  maintenance: 'Mantenimiento',
  other: 'Otro',
} satisfies Record<WorkReviewInput['kind'], string>
const kindOptions = Object.entries(kindLabels).map(([value, label]) => ({ value, label }))

export function McpWorkReviewPage({ reviewId }: { reviewId: string }) {
  const { tenant } = useTenantData()
  const session = useSession()
  const review = useQuery(mcpWorkReviewQuery(reviewId, tenant.id, session?.userId))
  if (review.isPending && review.isFetching) return <output>Cargando propuesta de trabajo.</output>
  if (review.isError) {
    return (
      <div role="alert" className="space-y-3">
        <p>No se pudo cargar la propuesta de ChatGPT.</p>
        <Button onPress={() => void review.refetch()} isDisabled={review.isFetching}>
          Reintentar
        </Button>
      </div>
    )
  }
  if (!review.data || !session?.userId || session.tenantId !== tenant.id)
    return (
      <PageNotFound
        title="La propuesta de trabajo no está disponible"
        description="Comprueba que estás en la misma empresa y con la misma cuenta. Si ha caducado, pide otro enlace en ChatGPT."
        backTo="/trabajos"
        backLabel="Volver a planificación"
      />
    )
  return (
    <McpWorkReviewForm
      key={JSON.stringify([tenant.id, session.userId, reviewId])}
      tenantId={tenant.id}
      userId={session.userId}
      reviewId={reviewId}
      proposal={review.data}
    />
  )
}

function McpWorkReviewForm({
  tenantId,
  userId,
  reviewId,
  proposal,
}: {
  tenantId: string
  userId: string
  reviewId: string
  proposal: StagedWorkReview
}) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const centers = useQuery({
    queryKey: ['work-target-options', tenantId, proposal.clientId],
    queryFn: () => loadWorkTargetOptions(tenantId, proposal.clientId),
  })
  const [title, setTitle] = useState(proposal.title)
  const [kind, setKind] = useState(proposal.kind)
  const [summary, setSummary] = useState(proposal.summary)
  const [centerId, setCenterId] = useState(proposal.locationId ?? '')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const lock = useRef(false)
  const centerChoices = centers.data?.locations ?? []
  const currentCenter = centerChoices.find((center) => center.id === centerId)
  const requiresCenterSelection = Boolean(centerId && !currentCenter && centers.isSuccess)
  const planningHints = formatWorkPlanningHints(proposal.hints)
  const form = workReviewInputSchema.safeParse({
    clientId: proposal.clientId,
    title,
    kind,
    summary,
  })

  async function create() {
    if (lock.current || !form.success || !centers.isSuccess || requiresCenterSelection) return
    lock.current = true
    setSaving(true)
    setError('')
    let workOrderId: string
    try {
      workOrderId = await createReviewedWork({
        tenantId,
        reviewId,
        clientId: proposal.clientId,
        title: form.data.title,
        kind: form.data.kind,
        summary: form.data.summary,
        locationId: currentCenter?.id ?? null,
      })
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo confirmar el trabajo.')
      lock.current = false
      setSaving(false)
      return
    }
    void queryClient.invalidateQueries({ queryKey: ['work-orders', tenantId] })
    void queryClient.invalidateQueries({ queryKey: ['work-orders-pending-scheduling', tenantId] })
    toast.success('Trabajo creado sin programar')
    await navigate({
      to: '/trabajos/$workOrderId',
      params: { workOrderId },
      hash: 'planificacion',
      replace: true,
      state: (previous) => ({
        ...previous,
        mcpWorkPlan: { companyId: tenantId, userId, workOrderId, hints: proposal.hints ?? {} },
      }),
    })
  }

  return (
    <main className="max-w-3xl min-w-0 space-y-4">
      <WorkspacePageHeading title="Revisar trabajo de ChatGPT" />
      <p className="text-muted-foreground text-sm">
        Revisa el resumen antes de crear el trabajo. No se programará ni se enviarán mensajes.
      </p>
      <Card>
        <CardContent className="space-y-4 pt-4">
          <dl className="grid gap-1">
            <dt className="text-muted-foreground text-sm">Cliente</dt>
            <dd className="font-medium break-words">{proposal.clientName}</dd>
          </dl>
          <form
            onSubmit={(event) => {
              event.preventDefault()
              void create()
            }}
          >
            <fieldset disabled={saving} className="space-y-4" aria-busy={saving}>
              <TextField
                label="Título del trabajo"
                value={title}
                onChange={setTitle}
                maxLength={200}
                placeholder="Título del trabajo"
                required
              />
              <SelectField
                label="Tipo de trabajo"
                value={kind}
                options={kindOptions}
                onChange={(value) => {
                  const parsed = workReviewInputSchema.shape.kind.safeParse(value)
                  if (parsed.success) setKind(parsed.data)
                }}
              />
              <SelectField
                label="Centro de servicio"
                value={currentCenter?.id ?? ''}
                isDisabled={saving || !centers.isSuccess}
                onChange={setCenterId}
                options={[
                  { value: '', label: 'Sin centro asignado' },
                  ...centerChoices.map((center) => ({ value: center.id, label: center.name })),
                ]}
              />
              {centers.isPending ? <output>Cargando centros.</output> : null}
              {centers.isError ? (
                <div role="alert" className="space-y-2">
                  <p>No se pudieron cargar los centros del cliente.</p>
                  <Button variant="outline" type="button" onPress={() => void centers.refetch()}>
                    Reintentar
                  </Button>
                </div>
              ) : null}
              {requiresCenterSelection ? (
                <div role="alert" className="space-y-2">
                  <p>
                    El centro propuesto ya no está disponible. Elige otro o continúa sin centro.
                  </p>
                  <Button type="button" variant="outline" onPress={() => setCenterId('')}>
                    Continuar sin centro
                  </Button>
                </div>
              ) : !proposal.locationId && proposal.centerName ? (
                <p className="text-muted-foreground text-sm">
                  No se identificó un único centro para «{proposal.centerName}». Elígelo si figura
                  en la lista.
                </p>
              ) : null}
              <TextareaField
                label="Notas operativas"
                value={summary}
                onChange={setSummary}
                maxLength={2000}
                placeholder="Resume la intervención que necesita el cliente"
              />
              {planningHints ? (
                <p className="text-muted-foreground text-sm">
                  Sugerencias para planificar: {planningHints}. No se aplican al crear el trabajo.
                </p>
              ) : null}
              {error ? (
                <p role="alert" className="text-destructive text-sm">
                  {error}
                </p>
              ) : null}
              <div className="flex flex-wrap items-center gap-3">
                <Button
                  type="submit"
                  isDisabled={
                    saving || !form.success || !centers.isSuccess || requiresCenterSelection
                  }
                >
                  {saving ? 'Creando trabajo…' : 'Crear trabajo sin programar'}
                </Button>
                <Link to="/trabajos" className="text-primary text-sm underline">
                  Cancelar
                </Link>
              </div>
            </fieldset>
          </form>
        </CardContent>
      </Card>
    </main>
  )
}

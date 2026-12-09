import { Badge, Button, Card, CardContent, toast } from '@doscientos/ui'
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useId, useRef, useState, type FormEvent } from 'react'

import { can, useSession } from '@/features/auth'
import { SelectField, TextareaField, TextField } from '@/shared/ui/form'

import {
  projectContactChannel,
  projectHistoryKey,
  projectHistoryQuery,
  recordProjectContact,
  type ProjectContactChannel,
  type ProjectHistoryEntry,
  type ProjectHistoryFilter,
} from '../application/project-history-actions'

const filterOptions = [
  { value: 'all', label: 'Toda la actividad' },
  { value: 'change', label: 'Cambios' },
  { value: 'communication', label: 'Comunicaciones' },
]

const channelLabels: Record<ProjectContactChannel, string> = {
  phone: 'Llamada',
  whatsapp: 'WhatsApp',
  email: 'Correo',
  meeting: 'Reunión',
  other: 'Otro canal',
}
const channelOptions = Object.entries(channelLabels).map(([value, label]) => ({ value, label }))
const activityLabels: Readonly<Record<string, string>> = {
  contact: 'Contacto registrado',
  'estimate.created': 'Presupuesto creado',
  'estimate.accepted': 'Presupuesto aceptado',
  'estimate.viewed': 'Presupuesto consultado',
  'estimate.request': 'El cliente solicitó cambios en el presupuesto',
  'estimate.request_reviewed': 'Solicitud de cambios revisada',
  'estimate.email': 'Presupuesto enviado por correo',
  'estimate.followup': 'Correo de seguimiento del presupuesto enviado',
  'estimate.reminder': 'Aviso de caducidad del presupuesto enviado',
  'work.created': 'Trabajo creado',
  'work.status_changed': 'Estado del trabajo actualizado',
  'work.plan_changed': 'Planificación del trabajo actualizada',
  'work.phase_added': 'Fase añadida al trabajo',
  'work.task_added': 'Tarea añadida al trabajo',
  'work.task_status_changed': 'Estado de una tarea actualizado',
  'work.checklist_item_added': 'Elemento de comprobación añadido',
  'work.checklist_item_changed': 'Elemento de comprobación actualizado',
  'contract.created': 'Contrato creado',
  'contract.status_changed': 'Estado del contrato actualizado',
  'contract.rule_added': 'Regla de planificación del contrato añadida',
  'contract.details_updated': 'Datos del contrato actualizados',
  'contract.service_updated': 'Servicio del contrato actualizado',
  'contract.signed': 'Contrato firmado',
  'contract.signed_document_attached': 'Documento firmado adjuntado',
  'visit.created': 'Visita creada',
  'visit.status_changed': 'Estado de la visita actualizado',
  'visit.schedule_changed': 'Visita reprogramada',
  'visit.response.confirmed': 'El cliente confirmó la cita',
  'visit.response.change': 'El cliente solicitó un cambio de cita',
  'report.created': 'Borrador de parte creado',
  'report.updated': 'Borrador de parte actualizado',
  'report.confirmed': 'Parte de trabajo confirmado',
  'report.email': 'Parte de visita enviado por correo',
  'report.email.delivered': 'Correo del parte entregado',
  'report.email.delivery_delayed': 'Correo del parte demorado',
  'report.email.bounced': 'Correo del parte rebotado',
  'report.email.complained': 'Correo del parte marcado como no deseado',
  'report.email.failed': 'Error al entregar el correo del parte',
  'report.email.suppressed': 'Entrega del correo del parte bloqueada',
  'extra.proposed': 'Extra propuesto',
  'extra.approved': 'Extra aprobado por el cliente',
  'extra.rejected': 'Extra rechazado por el cliente',
  'invoice.draft': 'Borrador de factura creado',
  'invoice.draft_updated': 'Borrador de factura actualizado',
  'invoice.issued': 'Factura emitida',
  'invoice.email': 'Correo de factura aceptado para envío',
  'invoice.reminder': 'Recordatorio de pago enviado',
  'invoice.paid': 'Cobro registrado',
  'invoice.refunded': 'Devolución registrada',
  'expense.added': 'Gasto asociado al proyecto',
  'expense.changed': 'Gasto actualizado',
  'expense.removed': 'Gasto retirado del proyecto',
  'expense.allocated': 'Gasto imputado',
  'expense.allocation_reversed': 'Imputación de gasto anulada',
  'cost.added': 'Coste registrado',
  'cost.reversed': 'Coste anulado',
}

const stateLabels: Readonly<Record<string, string>> = {
  ready: 'Preparado',
  scheduled: 'Planificado',
  in_progress: 'En curso',
  completed: 'Finalizado',
  canceled: 'Cancelado',
  draft: 'Borrador',
  active: 'Activo',
  paused: 'Pausado',
  expired: 'Vencido',
  skipped: 'Omitida',
  pending: 'Pendiente',
  blocked: 'Bloqueado',
  done: 'Hecho',
  todo: 'Pendiente',
}

const dateTimeLabel = new Intl.DateTimeFormat('es-ES', { dateStyle: 'medium', timeStyle: 'short' })

function HistoryItem({ entry, actor }: { entry: ProjectHistoryEntry; actor?: string | undefined }) {
  const stateChange = [entry.previous_state, entry.next_state]
    .filter((state): state is string => Boolean(state))
    .map((state) =>
      /^\d{4}-\d{2}-\d{2}T/.test(state)
        ? dateTimeLabel.format(new Date(state))
        : (stateLabels[state] ?? state),
    )
    .join(' → ')

  return (
    <li className="space-y-1 px-4 py-3.5 sm:px-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <p className="min-w-0 text-sm font-medium">
          {activityLabels[entry.kind] ??
            (entry.category === 'change' ? 'Proyecto actualizado' : 'Comunicación con el cliente')}
        </p>
        <time dateTime={entry.occurred_at} className="text-muted-foreground text-xs">
          {dateTimeLabel.format(new Date(entry.occurred_at))}
        </time>
      </div>
      {entry.detail ? (
        <p className="text-sm break-words whitespace-pre-wrap">{entry.detail}</p>
      ) : null}
      {stateChange ? <p className="text-sm">{stateChange}</p> : null}
      <div className="text-muted-foreground flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
        {entry.channel ? <Badge variant="neutral">{channelLabels[entry.channel]}</Badge> : null}
        {entry.actor_id ? <span>{actor ?? 'Persona del equipo'}</span> : null}
        {entry.invoice_id ? (
          <Link
            to="/facturas/$invoiceId"
            params={{ invoiceId: entry.invoice_id }}
            className="text-primary underline underline-offset-2"
          >
            Ver factura
          </Link>
        ) : null}
      </div>
    </li>
  )
}

function ProjectContactForm({
  id,
  tenantId,
  estimateId,
  onSaved,
}: {
  id: string
  tenantId: string
  estimateId: string
  onSaved: () => void
}) {
  const operation = useRef<{ id: string; occurredAt: string } | null>(null)
  const queryClient = useQueryClient()
  const [channel, setChannel] = useState('')
  const [date, setDate] = useState('')
  const [detail, setDetail] = useState('')
  const [dateError, setDateError] = useState<string>()
  const mutation = useMutation({
    mutationFn: recordProjectContact,
    onSuccess: async () => {
      operation.current = null
      await queryClient.invalidateQueries({ queryKey: projectHistoryKey(tenantId, estimateId) })
      onSaved()
      toast.success('Comunicación registrada')
    },
  })

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const parsedChannel = projectContactChannel.safeParse(channel)
    if (!parsedChannel.success || !detail.trim() || mutation.isPending) return

    const occurred = date ? new Date(date) : new Date()
    if (!Number.isFinite(occurred.getTime()) || occurred.getTime() > Date.now()) {
      setDateError('Indica una fecha y hora que ya hayan pasado.')
      return
    }

    operation.current ??= { id: crypto.randomUUID(), occurredAt: occurred.toISOString() }
    mutation.mutate({
      tenantId,
      estimateId,
      channel: parsedChannel.data,
      detail,
      occurredAt: operation.current.occurredAt,
      operationId: operation.current.id,
    })
  }

  return (
    <form id={id} onSubmit={submit} className="border-border rounded-lg border p-4">
      <fieldset disabled={mutation.isPending} className="min-w-0 space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <SelectField
            label="Canal"
            value={channel}
            options={channelOptions}
            onChange={(value) => {
              operation.current = null
              setChannel(value)
            }}
          />
          <TextField
            label="Fecha y hora"
            type="datetime-local"
            placeholder=""
            value={date}
            helper="Si la dejas vacía, se registrará con la fecha y hora actuales."
            error={dateError}
            onChange={(value) => {
              operation.current = null
              setDateError(undefined)
              setDate(value)
            }}
          />
        </div>
        <TextareaField
          label="Resumen de la comunicación"
          placeholder="Describe qué se habló o acordó con el cliente."
          value={detail}
          onChange={(value) => {
            operation.current = null
            setDetail(value)
          }}
          maxLength={2000}
        />
        {mutation.isError ? (
          <p role="alert" className="text-destructive text-sm">
            No se pudo guardar la comunicación. Inténtalo de nuevo.
          </p>
        ) : null}
        <Button
          type="submit"
          size="sm"
          isDisabled={!channel || !detail.trim() || mutation.isPending}
        >
          {mutation.isPending ? 'Guardando…' : 'Guardar comunicación'}
        </Button>
      </fieldset>
    </form>
  )
}

export function ProjectHistoryPanel({
  tenantId,
  estimateId,
  people,
}: {
  tenantId: string
  estimateId: string
  people: ReadonlyMap<string, string>
}) {
  const headingId = useId()
  const formId = useId()
  const trigger = useRef<HTMLButtonElement>(null)
  const session = useSession()
  const [filter, setFilter] = useState<ProjectHistoryFilter>('all')
  const [showForm, setShowForm] = useState(false)
  const history = useInfiniteQuery(projectHistoryQuery(tenantId, estimateId, filter))
  const entries = history.data?.pages.flatMap((page) => page.entries) ?? []

  return (
    <section aria-labelledby={headingId} className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id={headingId} className="text-lg font-semibold">
          Historial del proyecto
        </h2>
        {can(session?.role, 'work:write') ? (
          <Button
            ref={trigger}
            size="sm"
            variant="outline"
            aria-expanded={showForm}
            {...(showForm ? { 'aria-controls': formId } : {})}
            onPress={() => setShowForm((open) => !open)}
          >
            {showForm ? 'Cerrar registro' : 'Registrar comunicación'}
          </Button>
        ) : null}
      </div>
      {showForm ? (
        <ProjectContactForm
          id={formId}
          tenantId={tenantId}
          estimateId={estimateId}
          onSaved={() => {
            setShowForm(false)
            if (filter === 'change') setFilter('communication')
            trigger.current?.focus()
          }}
        />
      ) : null}
      <SelectField
        label="Filtrar historial"
        hideLabel
        value={filter}
        options={filterOptions}
        onChange={(value) => {
          if (value === 'all' || value === 'change' || value === 'communication') setFilter(value)
        }}
        className="w-full sm:w-56"
      />
      <Card>
        <CardContent className="p-0">
          {history.isPending ? (
            <output className="text-muted-foreground block p-4 text-sm">Cargando historial…</output>
          ) : null}
          {history.isError && !history.isFetchNextPageError ? (
            <div className="space-y-2 p-4">
              <p role="alert" className="text-sm">
                No se pudo cargar el historial del proyecto.
              </p>
              <Button size="sm" variant="outline" onPress={() => void history.refetch()}>
                Reintentar
              </Button>
            </div>
          ) : null}
          {history.isSuccess && entries.length === 0 ? (
            <p className="text-muted-foreground p-4 text-sm">
              {filter === 'communication'
                ? 'Todavía no hay comunicaciones registradas.'
                : 'Todavía no hay cambios registrados.'}
            </p>
          ) : null}
          {entries.length > 0 ? (
            <ol className="divide-border divide-y">
              {entries.map((entry) => (
                <HistoryItem
                  key={entry.event_id}
                  entry={entry}
                  actor={entry.actor_id ? people.get(entry.actor_id) : undefined}
                />
              ))}
            </ol>
          ) : null}
          {history.hasNextPage ? (
            <div className="border-border space-y-2 border-t p-4">
              {history.isFetchNextPageError ? (
                <p role="alert" className="text-sm">
                  No se pudo cargar más actividad.
                </p>
              ) : null}
              <Button
                size="sm"
                variant="outline"
                isDisabled={history.isFetching}
                onPress={() => void history.fetchNextPage()}
              >
                {history.isFetchingNextPage ? 'Cargando…' : 'Cargar más actividad'}
              </Button>
            </div>
          ) : null}
        </CardContent>
      </Card>
    </section>
  )
}

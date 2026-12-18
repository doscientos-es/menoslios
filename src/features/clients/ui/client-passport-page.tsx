import { Button, Card, CardContent, CardHeader, CardTitle, IconButton } from '@doscientos/ui'
import { PencilSimple } from '@phosphor-icons/react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useSearch } from '@tanstack/react-router'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'

import { can, useSession } from '@/features/auth'
import { CentreProtocolDialog } from '@/features/centre-protocols'
import { IncidentPanel } from '@/features/incidents/ui/incident-panel'
import { ClientVisitHistory } from '@/features/visits/ui/client-visit-history'
import { contactMailtoLink, contactTelLink } from '@/shared/lib/contact-links'
import { useTenantData } from '@/shared/store/store'
import { ClientContactAction, ClientWhatsappAction } from '@/shared/ui/contact-actions'
import { ContentError, ContentLoading } from '@/shared/ui/content-states'
import { PageNotFound } from '@/shared/ui/page-states'
import { WorkspacePageHeading, WorkspacePageTabs } from '@/shared/ui/workspace-page-chrome'

import { loadHandoffIncidents, loadHandoffTiming } from '../application/client-handoff-actions'
import { loadClientPassport } from '../application/client-passport-actions'
import { clientTypesQuery } from '../application/client-types'
import type { ClientSection } from '../domain/client-navigation'
import { InterventionIntakePanel } from './add-intervention-request'
import { ClientCentreAddress } from './client-centre-address'
import { ClientCommercialOverview } from './client-commercial-overview'
import { ClientHandoffPanel } from './client-handoff-panel'
import { ClientNavigation } from './client-navigation'
import { CreatePassportItem, contactRoles, type NewItem } from './client-passport-dialog'
import { CustomerPortalManager } from './customer-portal-manager'
import { StaffArrivalDialog } from './staff-arrival-dialog'

const CentreEquipmentLabelsDialog = lazy(
  () => import('@/features/equipment-labels/ui/centre-equipment-labels-dialog'),
)

export function ClientPassportPage({ clientId }: { clientId: string }) {
  const { tenant, clients, estimates, invoices } = useTenantData()
  const session = useSession()
  const client = clients.find((item) => item.id === clientId)
  const queryClient = useQueryClient()
  const queryKey = ['client-passport', tenant.id, clientId]
  const passport = useQuery({
    queryKey,
    queryFn: () => loadClientPassport(tenant.id, clientId),
    enabled: Boolean(client),
  })
  // Only administrators can read client types (RLS); others just do not see the line.
  const types = useQuery({
    ...clientTypesQuery(tenant.id),
    enabled: session?.role === 'admin',
  })
  const kindLabel = types.data?.find((type) => type.value === client?.kind)?.label ?? ''
  const search = useSearch({ from: '/clientes/$clientId' })
  const navigate = useNavigate({ from: '/clientes/$clientId' })
  const [creating, setCreating] = useState<NewItem | null>(null)
  const [protocolLocation, setProtocolLocation] = useState<{ id: string; name: string } | null>(
    null,
  )
  const [equipmentLocation, setEquipmentLocation] = useState<{ id: string; name: string } | null>(
    null,
  )
  const [arrivalLocation, setArrivalLocation] = useState<{ id: string; name: string } | null>(null)
  const handoffKey = `${tenant.id}:${clientId}:${session?.userId ?? ''}`
  const [handoff, setHandoff] = useState<{ key: string; location: string | null } | null>(null)
  const handoffHeading = useRef<HTMLHeadingElement>(null)
  const canWrite = can(session?.role, 'clients:write')
  const canReviewHandoff =
    session?.tenantId === tenant.id &&
    can(session.role, 'clients:read') &&
    can(session.role, 'visits:read')
  const canReviewHandoffIncidents = canWrite && can(session?.role, 'visits:write')
  const showRelevo = canReviewHandoff && Boolean(session)
  const showSolicitudes = canWrite
  const requestedSection: ClientSection = search.seccion ?? 'ficha'
  const section: ClientSection =
    (requestedSection === 'relevo' && !showRelevo) ||
    (requestedSection === 'solicitudes' && !showSolicitudes)
      ? 'ficha'
      : requestedSection
  const handoffFocusRequested = useRef(false)
  useEffect(() => {
    if (section === 'relevo' && handoffFocusRequested.current) {
      handoffHeading.current?.focus()
      handoffFocusRequested.current = false
    }
  }, [section])

  if (!client) {
    return (
      <PageNotFound
        title="Cliente no encontrado"
        description="Este cliente ya no pertenece a la empresa activa."
        backTo="/clientes"
        backLabel="Volver a clientes"
      />
    )
  }

  const data = passport.data
  const activeContacts = data?.contacts.filter((contact) => contact.active) ?? []
  const phoneHref = contactTelLink(client.phone)
  const emailHref = contactMailtoLink(client.email)
  const passportState = passport.isPending ? (
    <ContentLoading label="Cargando ficha del cliente…" layout="detail" />
  ) : passport.isError ? (
    <ContentError title="No se pudo cargar la ficha" onRetry={() => passport.refetch()} />
  ) : null
  return (
    <div className="min-w-0 space-y-5">
      <nav
        aria-label="Ruta de clientes"
        className="text-muted-foreground flex flex-wrap gap-2 text-sm"
      >
        <Link to="/clientes" className="hover:text-foreground">
          Clientes
        </Link>
        <span aria-hidden="true">/</span>
        <span aria-current="page" className="text-foreground min-w-0 truncate">
          {client.name}
        </span>
      </nav>
      <WorkspacePageHeading
        title={client.name}
        actions={
          <>
            {canWrite ? (
              <>
                <Link
                  to="/clientes/$clientId/editar"
                  params={{ clientId }}
                  className="bg-card border-border hover:bg-muted inline-flex min-h-10 items-center rounded-md border px-3 text-sm font-medium"
                >
                  Editar cliente
                </Link>
                <Button onPress={() => setCreating({ kind: 'location' })}>Añadir centro</Button>
              </>
            ) : null}
            {session?.role === 'admin' && session.tenantId === tenant.id ? (
              <CustomerPortalManager key={handoffKey} tenantId={tenant.id} clientId={clientId} />
            ) : null}
            <Link to="/clientes" className="text-primary text-sm font-medium hover:underline">
              Volver a clientes
            </Link>
          </>
        }
      />
      <WorkspacePageTabs>
        <ClientNavigation
          clientId={clientId}
          section={section}
          showRelevo={showRelevo}
          showSolicitudes={showSolicitudes}
        />
      </WorkspacePageTabs>
      <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2 empty:hidden">
        {section !== 'ficha' && client.email?.trim() ? (
          <p className="text-muted-foreground min-w-0 truncate text-sm">{client.email.trim()}</p>
        ) : null}
        {kindLabel ? (
          <p className="bg-muted inline-flex flex-wrap items-center gap-1 rounded-md px-2.5 py-1 text-sm">
            <span className="text-muted-foreground">Tipo de cliente: </span>
            <span className="font-medium">{kindLabel}</span>
            {canWrite ? (
              <>
                {' · '}
                <Link
                  to="/clientes/$clientId/editar"
                  params={{ clientId }}
                  className="text-primary font-medium hover:underline"
                >
                  Cambiar
                </Link>
              </>
            ) : null}
          </p>
        ) : null}
      </div>
      {section === 'ficha' ? (
        <section aria-label="Ficha" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Contacto principal</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="grid min-w-0 gap-4 md:grid-cols-[repeat(auto-fit,minmax(min(100%,20rem),1fr))]">
                {!client.phone?.trim() && !client.email?.trim() ? (
                  <p className="text-muted-foreground text-sm">
                    Sin teléfono ni correo de contacto.
                  </p>
                ) : null}
                {client.phone?.trim() ? (
                  <div className="min-w-0 space-y-2">
                    <p className="text-sm font-semibold break-words tabular-nums">
                      <span className="text-muted-foreground block text-xs font-medium">
                        Teléfono
                      </span>
                      {client.phone}
                    </p>
                    <ClientContactAction
                      value={client.phone}
                      href={phoneHref}
                      openLabel="Llamar"
                      copyLabel="Copiar teléfono"
                      copyAriaLabel={`Copiar teléfono de ${client.name}`}
                      helper={
                        phoneHref
                          ? 'Se abrirá la aplicación de llamadas del dispositivo; si no hay una compatible, copia el número.'
                          : 'No se puede abrir la llamada con este formato; copia el número para marcarlo en otra app.'
                      }
                    />
                  </div>
                ) : null}
                {client.email?.trim() ? (
                  <div className="min-w-0 space-y-2">
                    <p className="text-sm font-semibold wrap-anywhere">
                      <span className="text-muted-foreground block text-xs font-medium">
                        Correo
                      </span>
                      {client.email}
                    </p>
                    <ClientContactAction
                      value={client.email.trim()}
                      href={emailHref}
                      openLabel="Abrir correo"
                      copyLabel="Copiar correo"
                      copyAriaLabel={`Copiar correo de ${client.name}`}
                      helper={
                        emailHref
                          ? 'Se abrirá la aplicación de correo del dispositivo; el mensaje no se envía desde Menos Líos.'
                          : 'Revisa el formato antes de abrir el correo; puedes copiar la dirección.'
                      }
                    />
                  </div>
                ) : null}
              </div>
              <ClientWhatsappAction
                phone={client.phone}
                label={`Abrir WhatsApp del cliente ${client.name}`}
              />
            </CardContent>
          </Card>

          {client.notes?.trim() ? (
            <Card>
              <CardHeader className="flex flex-row items-center justify-between gap-3">
                <CardTitle>Notas</CardTitle>
                {canWrite ? (
                  <Link
                    to="/clientes/$clientId/editar"
                    params={{ clientId }}
                    className="text-primary text-sm font-medium hover:underline"
                  >
                    Editar notas
                  </Link>
                ) : null}
              </CardHeader>
              <CardContent>
                <p className="text-sm break-words whitespace-pre-wrap">{client.notes.trim()}</p>
              </CardContent>
            </Card>
          ) : null}

          <ClientCommercialOverview
            tenantId={tenant.id}
            clientId={clientId}
            estimates={can(session?.role, 'estimates:read') ? estimates : null}
            invoices={can(session?.role, 'invoices:read') ? invoices : null}
          />

          {data ? (
            <Card>
              <CardHeader className="flex flex-row items-center justify-between gap-3">
                <CardTitle>Contactos</CardTitle>
                {canWrite ? (
                  <Button
                    size="sm"
                    variant="outline"
                    onPress={() => setCreating({ kind: 'contact' })}
                  >
                    Añadir contacto
                  </Button>
                ) : null}
              </CardHeader>
              <CardContent>
                {activeContacts.length ? (
                  <ul className="divide-border divide-y">
                    {activeContacts.map((contact) => {
                      const phoneHref = contactTelLink(contact.phone)
                      const emailHref = contactMailtoLink(contact.email)
                      return (
                        <li
                          key={contact.id}
                          className="grid min-w-0 gap-2 py-4 text-sm first:pt-0 last:pb-0"
                        >
                          <p className="font-medium">{contact.name}</p>
                          <p className="text-muted-foreground">
                            {contactRoles.find((role) => role.value === contact.role)?.label}
                          </p>
                          {contact.phone ? (
                            <div className="min-w-0 space-y-2">
                              <p className="break-words">Teléfono: {contact.phone}</p>
                              <ClientContactAction
                                value={contact.phone}
                                href={phoneHref}
                                openLabel="Llamar"
                                copyLabel="Copiar teléfono"
                                copyAriaLabel={`Copiar teléfono de ${contact.name}`}
                                helper={
                                  phoneHref
                                    ? 'Se abrirá la aplicación de llamadas del dispositivo; si no hay una compatible, copia el número.'
                                    : 'No se puede abrir la llamada con este formato; copia el número para marcarlo en otra app.'
                                }
                              />
                            </div>
                          ) : null}
                          <ClientWhatsappAction
                            phone={contact.phone}
                            label={`Abrir WhatsApp de ${contact.name}`}
                          />
                          {contact.email ? (
                            <div className="min-w-0 space-y-2">
                              <p className="break-all">Correo: {contact.email}</p>
                              <ClientContactAction
                                value={contact.email.trim()}
                                href={emailHref}
                                openLabel="Abrir correo"
                                copyLabel="Copiar correo"
                                copyAriaLabel={`Copiar correo de ${contact.name}`}
                                helper={
                                  emailHref
                                    ? 'Se abrirá la aplicación de correo del dispositivo; el mensaje no se envía desde Menos Líos.'
                                    : 'Revisa el formato antes de abrir el correo; puedes copiar la dirección.'
                                }
                              />
                            </div>
                          ) : null}
                          {canWrite ? (
                            <IconButton
                              label={`Editar contacto ${contact.name}`}
                              variant="ghost"
                              onPress={() => setCreating({ kind: 'editContact', contact })}
                            >
                              <PencilSimple aria-hidden="true" className="size-4" />
                            </IconButton>
                          ) : null}
                        </li>
                      )
                    })}
                  </ul>
                ) : (
                  <p className="text-muted-foreground text-sm">Aún no hay contactos adicionales.</p>
                )}
              </CardContent>
            </Card>
          ) : (
            passportState
          )}
        </section>
      ) : null}

      {section === 'centros' ? (
        <section aria-label="Centros de trabajo" className="space-y-4">
          {data ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 id="locations-title" className="text-xl font-semibold">
                  Centros de trabajo
                </h2>
              </div>
              {data.locations.filter((location) => location.active).length === 0 ? (
                <p className="border-border text-muted-foreground rounded-lg border border-dashed p-6 text-sm">
                  Añade la primera ubicación de servicio o facturación de este cliente.
                </p>
              ) : null}
              {data.locations.map((location) => (
                <Card key={location.id}>
                  <CardHeader className="flex flex-row items-start justify-between gap-3">
                    <div className="min-w-0">
                      <CardTitle>
                        {location.name}
                        {!location.active ? ' · Inactivo' : ''}
                      </CardTitle>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {canWrite ? (
                        <IconButton
                          label={`Editar centro ${location.name}`}
                          variant="ghost"
                          onPress={() => setCreating({ kind: 'editLocation', location })}
                        >
                          <PencilSimple aria-hidden="true" className="size-4" />
                        </IconButton>
                      ) : null}
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    <ClientCentreAddress location={location} />
                    {location.opening_hours ? (
                      <p className="text-sm whitespace-pre-wrap">
                        Horario: {location.opening_hours}
                      </p>
                    ) : null}
                    <p className="text-sm whitespace-pre-wrap">{location.operational_contact}</p>
                    <p className="text-sm whitespace-pre-wrap">{location.access_notes}</p>
                    <p className="text-sm whitespace-pre-wrap">{location.notes}</p>
                    {canReviewHandoff ? (
                      <Button
                        variant="outline"
                        size="sm"
                        className="min-h-11"
                        aria-label={`Ver relevo de ${location.name}`}
                        onPress={() => {
                          setHandoff({ key: handoffKey, location: location.id })
                          handoffFocusRequested.current = true
                          void navigate({
                            to: '/clientes/$clientId',
                            params: { clientId },
                            search: { seccion: 'relevo' },
                          })
                        }}
                      >
                        Relevo de este centro
                      </Button>
                    ) : null}
                    {canWrite && location.active && location.kind !== 'billing' ? (
                      <Button
                        variant="outline"
                        size="sm"
                        className="min-h-11"
                        aria-label={`Llegada para técnicos en ${location.name}`}
                        onPress={() => setArrivalLocation({ id: location.id, name: location.name })}
                      >
                        Llegada para técnicos
                      </Button>
                    ) : null}
                    {canWrite && location.active && location.kind !== 'billing' ? (
                      <Button
                        variant="outline"
                        size="sm"
                        className="min-h-11"
                        aria-label={`Protocolo operativo de ${location.name}`}
                        onPress={() =>
                          setProtocolLocation({ id: location.id, name: location.name })
                        }
                      >
                        Protocolo operativo
                      </Button>
                    ) : null}
                    {canWrite && location.active && location.kind !== 'billing' ? (
                      <Button
                        variant="outline"
                        size="sm"
                        className="min-h-11"
                        aria-label={`Etiquetas de equipos en ${location.name}`}
                        onPress={() =>
                          setEquipmentLocation({ id: location.id, name: location.name })
                        }
                      >
                        Etiquetas QR
                      </Button>
                    ) : null}
                  </CardContent>
                </Card>
              ))}
            </>
          ) : (
            passportState
          )}
        </section>
      ) : null}

      {section === 'visitas' ? (
        <section aria-label="Visitas" className="space-y-4">
          {data ? (
            <ClientVisitHistory
              key={`${tenant.id}:${clientId}`}
              tenantId={tenant.id}
              clientId={clientId}
              clientName={client.name}
              locations={data.locations}
            />
          ) : (
            passportState
          )}
        </section>
      ) : null}

      {section === 'relevo' ? (
        <section aria-label="Relevo" className="space-y-4">
          {canReviewHandoff && session && data ? (
            <ClientHandoffPanel
              key={handoffKey}
              tenantId={tenant.id}
              userId={session.userId}
              clientId={clientId}
              locations={data.locations}
              location={handoff?.key === handoffKey ? handoff.location : null}
              onLocationChange={(location) => setHandoff({ key: handoffKey, location })}
              headingRef={handoffHeading}
              loadTiming={loadHandoffTiming}
              loadIncidents={canReviewHandoffIncidents ? loadHandoffIncidents : undefined}
            />
          ) : (
            passportState
          )}
        </section>
      ) : null}

      {section === 'solicitudes' ? (
        <section aria-label="Solicitudes" className="space-y-4">
          {data ? (
            <>
              {canWrite && session?.tenantId === tenant.id && session.userId ? (
                <InterventionIntakePanel
                  key={`${tenant.id}:${session.userId}:${clientId}`}
                  tenantId={tenant.id}
                  clientId={clientId}
                  userId={session.userId}
                  centres={data.locations.filter(
                    (centre) => centre.active && centre.kind !== 'billing',
                  )}
                />
              ) : null}
              {canWrite && session?.userId ? (
                <Card>
                  <CardContent>
                    <IncidentPanel
                      tenantId={tenant.id}
                      clientId={clientId}
                      userId={session.userId}
                      passport={data}
                    />
                  </CardContent>
                </Card>
              ) : null}
            </>
          ) : (
            passportState
          )}
        </section>
      ) : null}

      {canWrite && arrivalLocation && session?.userId ? (
        <StaffArrivalDialog
          key={`${tenant.id}:${session.userId}:${arrivalLocation.id}`}
          tenantId={tenant.id}
          userId={session.userId}
          locationId={arrivalLocation.id}
          locationName={arrivalLocation.name}
          onClose={() => setArrivalLocation(null)}
        />
      ) : null}
      {canWrite && protocolLocation && session?.userId ? (
        <CentreProtocolDialog
          key={`${tenant.id}:${session.userId}:${protocolLocation.id}`}
          tenantId={tenant.id}
          userId={session.userId}
          locationId={protocolLocation.id}
          locationName={protocolLocation.name}
          onClose={() => setProtocolLocation(null)}
        />
      ) : null}
      {canWrite && equipmentLocation && session?.userId ? (
        <Suspense fallback={<output>Cargando etiquetas QR…</output>}>
          <CentreEquipmentLabelsDialog
            key={`${tenant.id}:${session.userId}:${equipmentLocation.id}`}
            tenantId={tenant.id}
            userId={session.userId}
            locationId={equipmentLocation.id}
            name={equipmentLocation.name}
            onClose={() => setEquipmentLocation(null)}
          />
        </Suspense>
      ) : null}
      {creating ? (
        <CreatePassportItem
          key={dialogKey(creating)}
          item={creating}
          tenantId={tenant.id}
          clientId={clientId}
          onClose={() => setCreating(null)}
          onCreated={() => {
            setCreating(null)
            void queryClient.invalidateQueries({ queryKey })
            void queryClient.invalidateQueries({
              queryKey: ['work-target-options', tenant.id, clientId],
            })
          }}
          onError={() => void queryClient.invalidateQueries({ queryKey })}
        />
      ) : null}
    </div>
  )
}

function dialogKey(item: NewItem): string {
  if ('contact' in item) return `${item.kind}-${item.contact.id}`
  if ('location' in item) return `${item.kind}-${item.location.id}`
  return item.kind
}

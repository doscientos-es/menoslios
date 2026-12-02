import {
  Badge,
  Button,
  PageHeader,
  PageHeaderDescription,
  PageHeaderHeading,
  PageHeaderTitle,
  PageStack,
} from '@doscientos/ui'
import { ArrowClockwise } from '@phosphor-icons/react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useRef, useState } from 'react'

import {
  platformIncidentsKey,
  platformIncidentsQuery,
  resolveOpenIncident,
  type OpenIncident,
} from '../application/platform-incidents'
import { incidentSearch, type PlatformSearch } from '../domain/platform-navigation'
import {
  PlatformBackLink,
  PlatformLoading,
  PlatformMessage,
  platformActionClass,
  platformPanelClass,
} from './platform-ui'

const areas = new Map([
  ['ai_chat', 'Chat de IA'],
  ['ai_suggestion', 'Sugerencias de IA'],
  ['customer_portal', 'Portal de clientes'],
  ['intervention_intake', 'Solicitud de intervención'],
  ['public_pricing', 'Precios públicos'],
  ['visit_report_pdf', 'PDF de parte'],
  ['visit_report_worker', 'Generación de PDF en segundo plano'],
  ['stripe_connect', 'Conexión con Stripe'],
])
const reasons = new Map([
  ['missing_runtime_url_and_secret', 'Faltan la URL y la credencial de Supabase en el servidor'],
  ['missing_runtime_url', 'Falta la URL de Supabase en el servidor'],
  ['missing_runtime_secret', 'Falta la credencial de Supabase en el servidor'],
  ['missing_runtime_images', 'Falta el servicio de imágenes en este despliegue'],
  ['invalid_runtime_url', 'La URL de Supabase no es válida'],
  ['invalid_runtime_app_origin', 'No se reconoce el dominio configurado de la aplicación'],
  ['upstream_http', 'Un servicio del que depende la operación rechazó la petición'],
  ['upstream_transport', 'No se pudo conectar con un servicio del que depende la operación'],
  ['upstream_timeout', 'Un servicio del que depende la operación tardó demasiado'],
  ['upstream_payload', 'Una dependencia devolvió una respuesta inesperada'],
  ['photo_quota', 'Se alcanzó el límite de almacenamiento de fotos'],
  ['photo_processing_unavailable', 'Falló el procesamiento de fotos'],
  ['provider_limit', 'El proveedor de IA no tiene cuota disponible'],
  ['ai_unavailable', 'El servicio de IA no pudo completar la operación'],
  ['stripe_not_configured', 'Falta o no es válida la configuración de Stripe en el servidor'],
  ['database_unavailable', 'Falló una consulta a la base de datos o a la autenticación'],
])
const date = new Intl.DateTimeFormat('es-ES', {
  dateStyle: 'short',
  timeStyle: 'medium',
  timeZone: 'Europe/Madrid',
})

export function PlatformIncidents({ userId, search }: { userId: string; search: PlatformSearch }) {
  const company = search.empresa
  const platformOnly = search.ambitoIncidencias === 'plataforma'
  const page = search.page ?? 1
  const client = useQueryClient()
  const query = useQuery(platformIncidentsQuery(userId, company, platformOnly, page))
  const [notice, setNotice] = useState('')
  const receipt = useRef<HTMLOutputElement>(null)
  const resolve = useMutation({
    mutationFn: resolveOpenIncident,
    onMutate: () => setNotice(''),
    onSuccess: async (removed) => {
      await client.invalidateQueries({ queryKey: platformIncidentsKey(userId) })
      setNotice(
        removed
          ? 'Incidencia retirada de la bandeja. Si se repite, volverá a aparecer.'
          : 'La incidencia ha cambiado o ya no está abierta. Se ha actualizado la bandeja.',
      )
      receipt.current?.focus()
    },
    onError: () =>
      setNotice('No se pudo resolver. La incidencia sigue en la bandeja; inténtalo de nuevo.'),
  })
  const rows = query.data?.rows ?? []

  return (
    <PageStack className="max-w-5xl">
      {company ? (
        <PlatformBackLink search={{ empresa: company }}>Volver a la empresa</PlatformBackLink>
      ) : null}
      <PageHeader>
        <PageHeaderHeading>
          <PageHeaderTitle>Incidencias abiertas</PageHeaderTitle>
          <PageHeaderDescription>
            Fallos del servidor agrupados por empresa, área y causa. Al resolverlos desaparecen; si
            se repiten, vuelven a abrirse.
          </PageHeaderDescription>
        </PageHeaderHeading>
        <Button
          size="sm"
          variant="outline"
          isDisabled={query.isFetching}
          onPress={() => void query.refetch()}
        >
          <ArrowClockwise aria-hidden="true" /> Actualizar
        </Button>
      </PageHeader>
      <div className="flex flex-wrap items-center gap-2">
        <Link
          to="/superadmin"
          search={incidentSearch()}
          aria-current={!company && !platformOnly ? 'page' : undefined}
          className={platformActionClass}
        >
          Todas
        </Link>
        <Link
          to="/superadmin"
          search={incidentSearch(undefined, true)}
          aria-current={platformOnly ? 'page' : undefined}
          className={platformActionClass}
        >
          Plataforma / sin empresa
        </Link>
        {company ? (
          <Badge variant="outline">{rows[0]?.company_name ?? 'Empresa seleccionada'}</Badge>
        ) : null}
      </div>
      <p className="text-muted-foreground text-sm">
        Se actualiza cada 30 s con la bandeja visible. No incluye peticiones directas a Supabase ni
        errores que ocurren antes de llegar al servidor. Horas de España peninsular.
      </p>
      {query.data?.atCapacity ? (
        <p role="alert">
          Bandeja al límite. Resuelve grupos para volver a admitir incidencias nuevas; las abiertas
          siguen contando.
        </p>
      ) : null}
      <output ref={receipt} tabIndex={-1} className={notice ? 'block text-sm' : 'sr-only'}>
        {notice}
      </output>
      {query.isPending ? (
        <PlatformLoading>Cargando incidencias…</PlatformLoading>
      ) : query.isError ? (
        <PlatformMessage
          title="No se pudo consultar la bandeja."
          onRetry={() => void query.refetch()}
        >
          Mientras no vuelva a cargar no se puede confirmar si hay incidencias abiertas.
        </PlatformMessage>
      ) : rows.length === 0 ? (
        <PlatformMessage
          title={
            page > 1
              ? 'No quedan incidencias en esta página.'
              : 'No hay incidencias abiertas registradas.'
          }
        >
          {page === 1 ? 'Los nuevos fallos que cubre esta bandeja aparecerán aquí.' : null}
        </PlatformMessage>
      ) : (
        <ul
          aria-label="Grupos de incidencias"
          className={`${platformPanelClass} divide-border divide-y`}
        >
          {rows.map((entry) => (
            <IncidentRow
              key={entry.id}
              entry={entry}
              busy={resolve.isPending}
              onResolve={() => resolve.mutate(entry)}
            />
          ))}
        </ul>
      )}
      {page > 1 || query.data?.hasMore ? (
        <nav className="flex flex-wrap items-center gap-2" aria-label="Páginas de incidencias">
          {page > 1 ? (
            <Link
              to="/superadmin"
              className={platformActionClass}
              search={incidentSearch(company, platformOnly, page - 1)}
            >
              Anterior
            </Link>
          ) : null}
          <span className="text-sm">Página {page}</span>
          {query.data?.hasMore ? (
            <Link
              to="/superadmin"
              className={platformActionClass}
              search={incidentSearch(company, platformOnly, page + 1)}
            >
              Siguiente
            </Link>
          ) : null}
        </nav>
      ) : null}
    </PageStack>
  )
}

function IncidentRow({
  entry,
  onResolve,
  busy,
}: {
  entry: OpenIncident
  onResolve: () => void
  busy: boolean
}) {
  const area = areas.get(entry.area) ?? 'Servidor'
  const reason = reasons.get(entry.reason) ?? 'Fallo de servidor sin causa confirmada'
  const company = entry.company_name ?? 'Plataforma / sin empresa verificada'
  return (
    <li className="grid min-w-0 gap-3 p-4 sm:grid-cols-[1fr_auto] sm:items-start">
      <div className="min-w-0 space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="font-semibold">{area}</h2>
          <Badge variant="outline">HTTP {entry.http_status}</Badge>
          <Badge variant="outline">
            {entry.occurrences.toLocaleString('es-ES')}{' '}
            {entry.occurrences === 1 ? 'fallo' : 'fallos'}
          </Badge>
        </div>
        <p className="text-sm break-words">
          {entry.tenant_id ? (
            <Link
              to="/superadmin"
              search={incidentSearch(entry.tenant_id)}
              className="underline underline-offset-4"
            >
              {company}
            </Link>
          ) : (
            company
          )}
        </p>
        <p className="text-sm">
          {reason}
          {entry.upstream_status ? ` (HTTP ${entry.upstream_status} de la dependencia)` : ''}
        </p>
        <p className="text-muted-foreground text-xs">
          Primera vez:{' '}
          <time dateTime={entry.first_seen_at}>{date.format(new Date(entry.first_seen_at))}</time>
          {' · Última: '}
          <time dateTime={entry.last_seen_at}>{date.format(new Date(entry.last_seen_at))}</time>
        </p>
        <p className="text-muted-foreground text-xs">
          Referencia: <code className="break-all">{entry.last_reference}</code>
        </p>
      </div>
      <Button
        variant="outline"
        size="sm"
        isDisabled={busy}
        onPress={onResolve}
        aria-label={`Marcar como resuelta: ${area}, ${company}`}
      >
        Marcar como resuelta
      </Button>
    </li>
  )
}

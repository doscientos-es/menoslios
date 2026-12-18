import type { ReactNode } from 'react'
import type * as React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { ClientPassportPage } from './client-passport-page'

const mocks = vi.hoisted(() => ({
  allowed: true,
  sessionTenant: 'tenant',
  sessionRole: 'admin',
  clientPhone: '612 345 678',
  clientNotes: '',
  types: [{ id: 't1', value: 'builder', label: 'Constructora', position: 1 }],
  contactIsActive: true,
  contactPhone: '+44 20 7946 0958',
  address: 'Calle Ávila 4',
  latitude: null as number | null,
  longitude: null as number | null,
  copyStatus: 'idle',
  clipboardWrite: vi.fn(),
  setCopy: vi.fn(),
  start: vi.fn(),
  navigate: vi.fn(),
  search: {} as Record<string, unknown>,
  actions: new Map<string, () => void>(),
}))
vi.mock('react', async (importOriginal) => ({
  ...(await importOriginal<typeof React>()),
  useState: (initial: unknown) =>
    initial === 'idle' ? [mocks.copyStatus, mocks.setCopy] : [null, mocks.start],
}))
vi.mock('@doscientos/ui', () => {
  const Container = ({ children }: { children: ReactNode }) => <div>{children}</div>
  return {
    Button: ({
      'aria-label': label,
      children,
      onPress,
    }: {
      'aria-label'?: string
      children: ReactNode
      onPress: () => void
    }) => {
      if (label) mocks.actions.set(label, onPress)
      if (typeof children === 'string') mocks.actions.set(children, onPress)
      return <button aria-label={label}>{children}</button>
    },
    IconButton: ({ label, onPress }: { label: string; onPress: () => void }) => {
      mocks.actions.set(label, onPress)
      return <button aria-label={label} />
    },
    Card: Container,
    CardContent: Container,
    EntityField: ({ label, value }: { label: string; value: ReactNode }) => (
      <div>
        {label} {value}
      </div>
    ),
    CardHeader: Container,
    CardTitle: Container,
    PageHeader: Container,
    PageHeaderActions: Container,
    PageHeaderDescription: Container,
    PageHeaderHeading: Container,
    PageHeaderTitle: Container,
  }
})
vi.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
  queryOptions: (options: unknown) => options,
  useQuery: (options: { queryKey: unknown[] }) =>
    options.queryKey[0] === 'client-types'
      ? { data: mocks.types }
      : {
          data: {
            contacts: [
              {
                id: 'contact',
                name: 'Ana',
                active: mocks.contactIsActive,
                role: 'other',
                phone: mocks.contactPhone,
              },
            ],
            locations: [
              {
                id: 'centre',
                name: 'Office centre',
                active: true,
                address: mocks.address,
                postal_code: '05001',
                city: 'Ávila',
                latitude: mocks.latitude,
                longitude: mocks.longitude,
                opening_hours: 'Lunes a viernes, 8:00–18:00',
                operational_contact: 'Reception',
                access_notes: 'Call ahead',
                notes: 'Cleaning notes',
              },
            ],
            assets: [{ id: 'old', location_id: 'centre', name: 'Legacy pool TEST' }],
          },
        },
}))
vi.mock('@tanstack/react-router', () => ({
  Link: ({ children }: { children: ReactNode }) => <a href="/clientes">{children}</a>,
  useSearch: () => mocks.search,
  useNavigate: () => mocks.navigate,
}))
vi.mock('@/features/auth', () => ({
  useSession: () => ({ role: mocks.sessionRole, userId: 'user', tenantId: mocks.sessionTenant }),
  can: () => mocks.allowed,
}))
vi.mock('@/shared/store/store', () => ({
  useTenantData: () => ({
    tenant: { id: 'tenant' },
    estimates: [],
    invoices: [],
    clients: [
      {
        id: 'client',
        name: 'Client TEST',
        email: 'cliente@example.test',
        phone: mocks.clientPhone,
        notes: mocks.clientNotes,
        kind: 'builder',
      },
    ],
  }),
}))
vi.mock('@/features/incidents/ui/incident-panel', () => ({
  IncidentPanel: () => <div>Incidencias del cliente</div>,
}))
vi.mock('@/features/visits/ui/client-visit-history', () => ({
  ClientVisitHistory: () => <div>Historial de visitas</div>,
}))
vi.mock('../application/client-passport-actions', () => ({ loadClientPassport: vi.fn() }))
vi.mock('./customer-portal-manager', () => ({
  CustomerPortalManager: () => <div>Portal de cliente</div>,
}))
vi.mock('./client-passport-dialog', () => ({ CreatePassportItem: () => null, contactRoles: [] }))

beforeEach(() => {
  vi.clearAllMocks()
  mocks.actions.clear()
  mocks.allowed = true
  mocks.sessionTenant = 'tenant'
  mocks.sessionRole = 'admin'
  mocks.contactIsActive = true
  mocks.clientPhone = '612 345 678'
  mocks.clientNotes = ''
  mocks.contactPhone = '+44 20 7946 0958'
  mocks.address = 'Calle Ávila 4'
  mocks.latitude = null
  mocks.longitude = null
  mocks.copyStatus = 'idle'
  mocks.search = {}
})

describe('client notes', () => {
  it('shows imported notes in the client file, with a shortcut to edit them', () => {
    mocks.clientNotes = '  Factura electrónica (FACe)\nAdministrador: Luis  '
    const html = renderToStaticMarkup(<ClientPassportPage clientId="client" />)
    expect(html).toContain('Notas')
    expect(html).toContain('Factura electrónica (FACe)\nAdministrador: Luis</p>')
    expect(html).toContain('Editar notas')
    mocks.allowed = false
    expect(renderToStaticMarkup(<ClientPassportPage clientId="client" />)).not.toContain(
      'Editar notas',
    )
  })

  it('shows the client type with a shortcut to change it', () => {
    expect(renderToStaticMarkup(<ClientPassportPage clientId="client" />)).toMatch(
      /Tipo de cliente: <\/span><span class="font-medium">Constructora<\/span> · <a[^>]*>Cambiar/,
    )
  })

  it('hides the card when there are no notes', () => {
    mocks.clientNotes = '   '
    expect(renderToStaticMarkup(<ClientPassportPage clientId="client" />)).not.toContain(
      'Editar notas',
    )
  })
})

describe('client service centres', () => {
  it('only mounts sharing for the administrator of the active company', () => {
    const html = () => renderToStaticMarkup(<ClientPassportPage clientId="client" />)
    expect(html()).toContain('Portal de cliente')
    mocks.sessionTenant = 'other'
    expect(html()).not.toContain('Portal de cliente')
    mocks.sessionTenant = 'tenant'
    mocks.sessionRole = 'user'
    expect(html()).not.toContain('Portal de cliente')
  })

  it('shows centre details and history without reviving legacy assets', () => {
    mocks.search = { seccion: 'centros' }
    const html = renderToStaticMarkup(<ClientPassportPage clientId="client" />)
    expect(html).toContain('Centros de trabajo')
    expect(html).toContain('Office centre')
    expect(html).toContain('Horario: Lunes a viernes, 8:00–18:00')
    expect(html).toContain('Reception')
    expect(html).toContain('Call ahead')
    expect(html).not.toMatch(/piscina|activos|instalaciones|Legacy pool/i)
    mocks.actions.get('Añadir centro')?.()
    expect(mocks.start).toHaveBeenCalledWith({ kind: 'location' })
    expect(html).toContain('aria-label="Editar centro Office centre"')
    mocks.actions.get('Editar centro Office centre')?.()
    expect(mocks.start).toHaveBeenLastCalledWith(expect.objectContaining({ kind: 'editLocation' }))
    mocks.search = { seccion: 'visitas' }
    expect(renderToStaticMarkup(<ClientPassportPage clientId="client" />)).toContain(
      'Historial de visitas',
    )
    mocks.search = {}
    const ficha = renderToStaticMarkup(<ClientPassportPage clientId="client" />)
    expect(ficha).toContain('aria-label="Editar contacto Ana"')
    mocks.actions.get('Editar contacto Ana')?.()
    expect(mocks.start).toHaveBeenLastCalledWith(expect.objectContaining({ kind: 'editContact' }))
  })

  it('offers secure contact and centre links without including private notes', () => {
    const html = renderToStaticMarkup(<ClientPassportPage clientId="client" />)
    expect(html).toContain('tel:+34612345678')
    expect(html).toContain('mailto:cliente@example.test')
    expect(html).toContain('Llamar')
    expect(html).toContain('Abrir correo')
    expect(html).toContain('Copiar teléfono de Client TEST')
    expect(html).toContain('Copiar correo de Client TEST')
    expect(html).toContain('si no hay una compatible, copia el número')
    expect(html).toContain('el mensaje no se envía desde Menos Líos')
    expect(html).toContain('https://wa.me/34612345678?text=')
    expect(html).toContain('https://wa.me/442079460958?text=')
    expect(html).toContain('Podrás revisar y editar el mensaje en WhatsApp antes de enviarlo.')
    expect(html.match(/rel="noopener noreferrer"/g)).toHaveLength(2)
    mocks.search = { seccion: 'centros' }
    const centres = renderToStaticMarkup(<ClientPassportPage clientId="client" />)
    expect(centres).toContain('Calle Ávila 4 · Ávila')
    expect(centres).toContain('destination=Calle+%C3%81vila+4%2C+05001%2C+%C3%81vila')
    expect(centres.match(/rel="noopener noreferrer"/g)).toHaveLength(1)
    expect(centres).not.toMatch(/href="[^"]*(?:Reception|Cleaning|Call\+ahead)/)
  })

  it('copies contact details as a fallback and never claims to send or place a call', async () => {
    vi.stubGlobal('navigator', { clipboard: { writeText: mocks.clipboardWrite } })
    try {
      const html = renderToStaticMarkup(<ClientPassportPage clientId="client" />)
      expect(html).toContain('Se abrirá la aplicación de llamadas del dispositivo')
      expect(html).toContain('el mensaje no se envía desde Menos Líos')

      mocks.clipboardWrite.mockResolvedValue(undefined)
      mocks.actions.get('Copiar teléfono de Client TEST')?.()
      expect(mocks.clipboardWrite).toHaveBeenCalledWith('612 345 678')
      await Promise.resolve()
      expect(mocks.setCopy).toHaveBeenCalledWith('copied')

      mocks.actions.get('Copiar correo de Client TEST')?.()
      expect(mocks.clipboardWrite).toHaveBeenLastCalledWith('cliente@example.test')
      await Promise.resolve()
      expect(mocks.setCopy).toHaveBeenLastCalledWith('copied')
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('prioritizes centre coordinates without hiding the original address', () => {
    mocks.latitude = 40.656
    mocks.longitude = -4.7
    mocks.search = { seccion: 'centros' }
    const html = renderToStaticMarkup(<ClientPassportPage clientId="client" />)
    expect(html).toContain('Calle Ávila 4 · Ávila')
    expect(html).toContain('destination=40.656%2C-4.7')
    expect(html).not.toContain('destination=Calle+')
    expect(html).not.toContain('La dirección puede estar incompleta')
  })

  it('copies only the full postal address and announces success or a manual fallback', async () => {
    vi.stubGlobal('navigator', { clipboard: { writeText: mocks.clipboardWrite } })
    try {
      mocks.search = { seccion: 'centros' }
      const render = () => renderToStaticMarkup(<ClientPassportPage clientId="client" />)
      expect(render()).toContain('aria-label="Copiar dirección de Office centre"')
      mocks.clipboardWrite.mockResolvedValueOnce(undefined)
      mocks.actions.get('Copiar dirección de Office centre')?.()
      expect(mocks.clipboardWrite).toHaveBeenCalledWith('Calle Ávila 4, 05001, Ávila')
      await Promise.resolve()
      expect(mocks.setCopy).toHaveBeenLastCalledWith('copied')
      mocks.copyStatus = 'copied'
      expect(render()).toMatch(/aria-live="polite"[^>]*><p[^>]*>Dirección copiada/)

      mocks.clipboardWrite.mockRejectedValueOnce(new Error('blocked'))
      mocks.actions.get('Copiar dirección de Office centre')?.()
      await Promise.resolve()
      expect(mocks.setCopy).toHaveBeenLastCalledWith('failed')
      mocks.copyStatus = 'failed'
      expect(render()).toContain('Selecciona la dirección para copiarla manualmente.')
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('uses coordinates without a street and falls back when coordinates are invalid', () => {
    mocks.address = ''
    mocks.latitude = 0
    mocks.longitude = 0
    mocks.search = { seccion: 'centros' }
    let html = renderToStaticMarkup(<ClientPassportPage clientId="client" />)
    expect(html).toContain('destination=0%2C0')
    expect(html).toContain('Sin dirección postal')
    expect(html).not.toContain('Copiar dirección')
    expect(html).toContain(' · Ávila')
    expect(html).not.toContain('Sin dirección de visita.')

    mocks.address = 'Calle Ávila 4'
    mocks.latitude = 91
    html = renderToStaticMarkup(<ClientPassportPage clientId="client" />)
    expect(html).toContain('destination=Calle+%C3%81vila+4%2C+05001%2C+%C3%81vila')
    expect(html).not.toContain('destination=91')
  })

  it('does not offer links without a valid phone or a street address', () => {
    mocks.clientPhone = ''
    mocks.contactPhone = '612345678 ext 9'
    mocks.address = '  '
    const html = renderToStaticMarkup(<ClientPassportPage clientId="client" />)
    expect(html).toContain('WhatsApp no disponible: sin teléfono.')
    expect(html).toContain('WhatsApp no disponible: revisa el teléfono')
    expect(html).toContain('Copiar teléfono de Ana')
    expect(html).not.toContain('https://wa.me/')
    expect(html).not.toContain('href="tel:')
    mocks.search = { seccion: 'centros' }
    const centres = renderToStaticMarkup(<ClientPassportPage clientId="client" />)
    expect(centres).toContain('Sin dirección de visita.')
    expect(centres).not.toContain('Copiar dirección')
    expect(centres).toContain(' · Ávila')
    expect(centres).not.toContain('https://www.google.com/maps/')
  })

  it('shows a real empty state when existing contacts are inactive', () => {
    mocks.contactIsActive = false
    const html = renderToStaticMarkup(<ClientPassportPage clientId="client" />)
    expect(html).toContain('Aún no hay contactos adicionales.')
    expect(html).not.toContain('Abrir WhatsApp de Ana')
  })

  it('does not offer centre creation or editing to a read-only user', () => {
    mocks.allowed = false
    renderToStaticMarkup(<ClientPassportPage clientId="client" />)
    expect(mocks.actions.has('Añadir centro')).toBe(false)
    mocks.search = { seccion: 'centros' }
    renderToStaticMarkup(<ClientPassportPage clientId="client" />)
    expect(mocks.actions.has('Editar centro Office centre')).toBe(false)
    mocks.search = {}
    renderToStaticMarkup(<ClientPassportPage clientId="client" />)
    expect(mocks.actions.has('Editar contacto Ana')).toBe(false)
  })
})

describe('ficha de relevo de oficina', () => {
  it('ofrece el relevo general y el acceso directo al centro sin abrir una consulta al inicio', () => {
    mocks.search = { seccion: 'relevo' }
    const html = renderToStaticMarkup(<ClientPassportPage clientId="client" />)
    expect(html).toContain('Abrir ficha de relevo')
    expect(html).not.toContain('Último servicio cerrado')
    mocks.search = { seccion: 'centros' }
    expect(renderToStaticMarkup(<ClientPassportPage clientId="client" />)).toContain(
      'Relevo de este centro',
    )
    mocks.actions.get('Relevo de este centro')?.()
    expect(mocks.start).toHaveBeenCalledWith({ key: 'tenant:client:user', location: 'centre' })
  })

  it('no ofrece el relevo sin permisos ya existentes o si la empresa no está activa', () => {
    mocks.allowed = false
    mocks.search = { seccion: 'relevo' }
    expect(renderToStaticMarkup(<ClientPassportPage clientId="client" />)).not.toContain(
      'Abrir ficha de relevo',
    )
    mocks.allowed = true
    mocks.sessionTenant = 'otra-empresa'
    mocks.search = { seccion: 'centros' }
    expect(renderToStaticMarkup(<ClientPassportPage clientId="client" />)).not.toContain(
      'Relevo de este centro',
    )
  })
})

import type * as UI from '@doscientos/ui'
import type { ComponentProps, ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { can } from '@/features/auth/domain/permissions'
import type { Estimate } from '@/shared/domain/types'

const state = vi.hoisted(() => ({
  status: 'draft',
  role: 'admin',
  automaticContract: false,
  purpose: 'contract' as 'work' | 'contract',
  documentFormat: 'table' as 'table' | 'sections',
  manualAcceptance: null as null | {
    accepted_at: string
    accepted_by: string
    evidence_description: string
  },
  emailSentAt: '',
  validUntil: '2099-12-01',
  respondedAt: '',
  contractId: '',
  workId: '',
  workQueryError: false,
  workQueryPending: false,
  clientEmail: 'cliente@example.test',
  clientPhone: '',
}))
const approval = vi.hoisted(() => ({
  run: vi.fn(),
  success: vi.fn(),
  requirements: vi.fn(),
  error: vi.fn(),
  item: null as ComponentProps<typeof UI.DropdownMenuItem> | null,
}))
const planning = vi.hoisted(() => ({
  rpc: vi.fn(),
  navigate: vi.fn(),
  button: null as ComponentProps<typeof UI.Button> | null,
  email: null as ComponentProps<typeof UI.DropdownMenuItem> | null,
  whatsapp: null as ComponentProps<typeof UI.DropdownMenuItem> | null,
  emailShortcut: null as ComponentProps<typeof UI.IconButton> | null,
  whatsappShortcut: null as ComponentProps<typeof UI.IconButton> | null,
}))
vi.mock('@/shared/lib/supabase/client', () => ({
  createBrowserSupabaseClient: () => ({
    rpc: (name: string, args: unknown) =>
      name === 'estimate_acceptance_fiscal_requirements'
        ? approval.requirements(args)
        : planning.rpc(name, args),
  }),
}))
vi.mock('@doscientos/ui', async (original) => {
  const ui = await original<typeof UI>()
  return {
    ...ui,
    toast: Object.assign(vi.fn(), ui.toast, { success: approval.success, error: approval.error }),
    Button: (props: ComponentProps<typeof UI.Button>) => {
      if (props.children === 'Programar trabajo') planning.button = props
      return <ui.Button {...props} />
    },
    IconButton: (props: ComponentProps<typeof UI.IconButton>) => {
      if (props.label === 'Revisar envío por correo') planning.emailShortcut = props
      if (props.label === 'Preparar envío por WhatsApp') planning.whatsappShortcut = props
      return <ui.IconButton {...props} />
    },
    DropdownMenuTrigger: ({ children }: { children: ReactNode }) => <div>{children}</div>,
    DropdownMenuContent: ({
      children,
      className,
      'aria-label': label,
    }: {
      children: ReactNode
      className?: string
      'aria-label'?: string
    }) => (
      <div className={className} data-menu-content={label ?? 'opciones'}>
        {children}
      </div>
    ),
    DropdownMenuItem: (props: ComponentProps<typeof UI.DropdownMenuItem>) => {
      const children = props.children
      if (Array.isArray(children) && children.includes('Marcar como aprobado'))
        approval.item = props
      if (Array.isArray(children) && children.includes('Enviar por correo')) planning.email = props
      if (Array.isArray(children) && children.includes('Enviar por WhatsApp'))
        planning.whatsapp = props
      return typeof children === 'function' ? null : <span>{children}</span>
    },
  }
})
vi.mock('../application/record-manual-approval', () => ({ recordManualApproval: approval.run }))
const estimate = {
  id: 'estimate',
  tenantId: 'tenant',
  number: 'P-1',
  clientId: 'client',
  title: 'Trabajo',
  status: 'draft',
  lines: [],
  milestones: [],
  discountType: 'none',
  discountValue: 0,
  vatRate: 21,
  validUntil: '2026-12-01',
  createdAt: '2026-11-01',
  clauses: '',
} as Estimate
const sections: NonNullable<Estimate['sections']> = [
  { id: 'price', type: 'prices', title: 'Precio', pageBreakBefore: false, lineIds: [] },
  { id: 'services', type: 'work_table', title: 'Servicios', pageBreakBefore: false, rows: [] },
]

vi.mock('@tanstack/react-router', () => ({
  Link: ({
    children,
    className,
    to,
    hash,
  }: {
    children: ReactNode
    className?: string
    to?: string
    hash?: string
  }) => (
    <a href={hash ? `${to}#${hash}` : (to ?? '/presupuestos')} className={className}>
      {children}
    </a>
  ),
  useNavigate: () => planning.navigate,
}))
vi.mock('@tanstack/react-query', async (importOriginal) => ({
  ...(await importOriginal()),
  useQuery: ({ queryKey }: { queryKey: string[] }) => ({
    data:
      queryKey[0] === 'estimate-publication'
        ? {
            estimate: {
              ...estimate,
              status: state.status,
              automaticContract: state.automaticContract,
              conversionDestination: state.purpose,
            },
            client: { name: 'Cliente' },
            tenant: { name: 'Empresa' },
          }
        : queryKey[0] === 'estimate-manual-acceptance'
          ? state.manualAcceptance
          : queryKey[0] === 'estimate-contract'
            ? state.contractId || null
            : queryKey[0] === 'work-target-options'
              ? { locations: [], assets: [] }
              : queryKey[0] === 'estimate-work'
                ? state.workId || null
                : queryKey[0] === 'estimate-change-requests'
                  ? []
                  : null,
    isPending: queryKey[0] === 'estimate-work' && state.workQueryPending,
    isError: queryKey[0] === 'estimate-work' && state.workQueryError,
  }),
}))
vi.mock('@/features/auth', () => ({ can, useSession: () => ({ role: state.role }) }))
vi.mock('@/shared/store/store', () => ({
  useTenantData: () => ({
    tenant: { id: 'tenant', name: 'Empresa' },
    clients: [
      { id: 'client', name: 'Cliente', email: state.clientEmail, phone: state.clientPhone },
    ],
    estimates: [
      {
        ...estimate,
        status: state.status,
        automaticContract: state.automaticContract,
        conversionDestination: state.purpose,
        documentFormat: state.documentFormat,
        sections,
        emailSentAt: state.emailSentAt,
        validUntil: state.validUntil,
        respondedAt: state.respondedAt,
      },
    ],
    catalog: [],
    ledger: [],
  }),
  refreshStore: vi.fn(),
  getSaveStatus: () => ({ state: 'saved' }),
  useSaveStatus: () => ({ state: 'saved' }),
  retryStoreSaves: vi.fn(),
}))
vi.mock('./estimate-document', () => ({ EstimateDocument: () => null }))
vi.mock('./lines-editor', () => ({ LinesEditor: () => null }))
vi.mock('./milestones-editor', () => ({ MilestonesEditor: () => null }))
vi.mock('@/features/clients/ui/client-form-dialog', () => ({ ClientFormDialog: () => null }))
vi.mock('@/features/clients/ui/related-record-creation', () => ({
  RelatedCreateButton: ({ label }: { label: string }) => <button>{label}</button>,
  useRelatedRecordCreation: () => ({
    allowed: state.role === 'admin',
    pending: false,
    status: null,
    dialogs: null,
    start: vi.fn(),
  }),
}))

import { EstimateDraftProvider } from './estimate-draft-context'
import { EstimateEditorPage } from './estimate-editor-page'

beforeEach(() => {
  vi.clearAllMocks()
  approval.run.mockResolvedValue(undefined)
  approval.requirements.mockResolvedValue({ data: [], error: null })
  approval.item = null
  planning.rpc.mockReset().mockResolvedValue({ data: 'work-from-rpc', error: null, status: 200 })
  planning.navigate.mockReset().mockResolvedValue(undefined)
  planning.button = null
  planning.email = null
  planning.whatsapp = null
  planning.emailShortcut = null
  planning.whatsappShortcut = null
  state.status = 'draft'
  state.role = 'admin'
  state.automaticContract = false
  state.purpose = 'contract'
  state.documentFormat = 'table'
  state.manualAcceptance = null
  state.emailSentAt = ''
  state.validUntil = '2099-12-01'
  state.respondedAt = ''
  state.contractId = ''
  state.workId = ''
  state.workQueryError = false
  state.workQueryPending = false
  state.clientEmail = 'cliente@example.test'
  state.clientPhone = ''
})

describe('acceso a la aprobación del presupuesto', () => {
  function pressApproval() {
    if (!approval.item?.onAction) throw new Error('Missing approval action')
    approval.item.onAction()
  }

  it('prioriza Ver y separa los canales de las acciones secundarias', () => {
    state.clientPhone = '612345678'
    const html = renderToStaticMarkup(<EstimateEditorPage estimateId="estimate" />)
    const [beforeMenu, channels, options] = html.split('data-menu-content=')
    expect(beforeMenu).toMatch(/>Ver<\/button>/)
    expect(beforeMenu).toContain('>Enviar')
    expect(beforeMenu).not.toContain('WhatsApp')
    expect(channels).toContain('Canales de envío')
    expect(channels).toContain('Enviar por correo')
    expect(channels).toContain('Enviar por WhatsApp')
    expect(channels).not.toContain('Compartir…')
    expect(options).toContain('Marcar como aprobado')
    expect(options).toContain('Copiar enlace del cliente')
    expect(options).not.toContain('Enviar por')
    expect(html).toContain('class="md:hidden"')
    expect(html).toContain('aria-label="Accesos directos de envío" class="hidden gap-2 md:flex"')
    expect(html).toContain('aria-label="Revisar envío por correo"')
    expect(html).toContain('aria-label="Preparar envío por WhatsApp"')
    expect(planning.whatsappShortcut?.onPress).toBeTypeOf('function')
    expect(planning.whatsappShortcut?.onPress).toBe(planning.whatsapp?.onAction)
    expect(html).toContain('max-w-[calc(100vw-2rem)]')
  })

  it('abre la revisión segura de correo y mantiene la sección actual', () => {
    renderToStaticMarkup(<EstimateEditorPage estimateId="estimate" />)
    expect(planning.navigate).not.toHaveBeenCalled()
    expect(planning.emailShortcut?.onPress).toBeTypeOf('function')
    expect(planning.emailShortcut?.onPress).toBe(planning.email?.onAction)
    planning.emailShortcut?.onPress?.({} as never)
    const call = planning.navigate.mock.calls[0]?.[0]
    expect(call).toMatchObject({
      to: '/presupuestos/$estimateId',
      params: { estimateId: 'estimate' },
      replace: true,
      resetScroll: false,
    })
    expect(call.search({ seccion: 'partidas' })).toEqual({
      seccion: 'partidas',
      revisarEnvio: true,
    })
    expect(planning.rpc).not.toHaveBeenCalled()
  })

  it('omite los canales sin datos válidos y no abre el selector genérico de WhatsApp', () => {
    const render = () => renderToStaticMarkup(<EstimateEditorPage estimateId="estimate" />)
    expect(render()).not.toContain('Enviar por WhatsApp')
    state.clientEmail = ''
    state.clientPhone = '612345678'
    const whatsappOnly = render()
    expect(whatsappOnly).toContain('Enviar por WhatsApp')
    expect(whatsappOnly).toContain('aria-label="Preparar envío por WhatsApp"')
    expect(whatsappOnly).not.toContain('Enviar por correo')
    expect(whatsappOnly).not.toContain('aria-label="Revisar envío por correo"')
    state.clientPhone = 'teléfono sin confirmar'
    const withoutChannels = render()
    expect(withoutChannels).not.toContain('Canales de envío')
    expect(withoutChannels).not.toContain('Accesos directos de envío')
    expect(withoutChannels).toContain('Copiar enlace del cliente')
  })

  it('prioriza el recordatorio, y no reenviar, en un presupuesto vigente ya enviado', () => {
    state.status = 'sent'
    const html = renderToStaticMarkup(<EstimateEditorPage estimateId="estimate" />)
    expect(html).toContain('Preparar recordatorio')
    expect(html).not.toContain('Accesos directos de envío')
    expect(html).toMatch(/data-menu-content[\s\S]*Marcar como aprobado/)
  })

  it('offers a work order instead of a contract for an accepted installation', () => {
    state.status = 'accepted'
    state.purpose = 'work'
    const html = renderToStaticMarkup(
      <EstimateEditorPage estimateId="estimate" section="gestion" />,
    )
    expect(html).toContain('>Instalación<')
    expect(html).toContain('Programar trabajo')
    expect(html).not.toContain('Crear contrato')
  })

  it.each(['error', 'pending'])(
    'permite planear aunque la lectura preliminar esté en %s y evita dos envíos simultáneos',
    async (condition) => {
      state.status = 'accepted'
      state.purpose = 'work'
      state.workQueryError = condition === 'error'
      state.workQueryPending = condition === 'pending'
      const html = renderToStaticMarkup(<EstimateEditorPage estimateId="estimate" />)
      expect(html).not.toContain('No se pudo comprobar si el presupuesto')
      expect(planning.button?.isDisabled).toBe(false)
      planning.button?.onPress?.({} as never)
      planning.button?.onPress?.({} as never)
      expect(planning.rpc).toHaveBeenCalledExactlyOnceWith('convert_accepted_estimate_to_work', {
        p_tenant_id: 'tenant',
        p_estimate_id: 'estimate',
        p_operation_id: expect.any(String),
      })
      await vi.waitFor(() =>
        expect(planning.navigate).toHaveBeenCalledExactlyOnceWith({
          to: '/trabajos/$workOrderId',
          params: { workOrderId: 'work-from-rpc' },
          hash: 'planificacion',
          hashScrollIntoView: false,
        }),
      )
    },
  )

  it('abre el trabajo encontrado sin repetir la conversión', () => {
    state.status = 'accepted'
    state.purpose = 'work'
    state.workId = 'already-planned'
    const html = renderToStaticMarkup(<EstimateEditorPage estimateId="estimate" />)
    expect(html).toContain('href="/trabajos/$workOrderId#planificacion"')
    expect(planning.button).toBeNull()
    expect(planning.rpc).not.toHaveBeenCalled()
  })

  it('no permite convertir un presupuesto de mantenimiento en un trabajo', () => {
    state.status = 'accepted'
    state.purpose = 'contract'
    renderToStaticMarkup(<EstimateEditorPage estimateId="estimate" />)
    expect(planning.button).toBeNull()
    expect(planning.rpc).not.toHaveBeenCalled()
  })

  it('reutiliza la clave de conversión tras perder la respuesta', async () => {
    state.status = 'accepted'
    state.purpose = 'work'
    planning.rpc.mockResolvedValueOnce({ error: { code: '' }, status: 0, data: null })
    renderToStaticMarkup(<EstimateEditorPage estimateId="estimate" />)
    const press = planning.button?.onPress
    expect(press).toBeTypeOf('function')
    press?.({} as never)
    await Promise.resolve()
    await Promise.resolve()
    expect(planning.navigate).not.toHaveBeenCalled()
    press?.({} as never)
    await vi.waitFor(() => expect(planning.navigate).toHaveBeenCalledOnce())
    expect(planning.rpc).toHaveBeenCalledTimes(2)
    expect(planning.rpc.mock.calls[1]).toEqual(planning.rpc.mock.calls[0])
  })

  it.each(['draft', 'sent'])(
    'aprueba un presupuesto %s con un clic sin pedir persona ni comprobante',
    async (status) => {
      state.status = status
      const html = renderToStaticMarkup(<EstimateEditorPage estimateId="estimate" />)
      expect(html).not.toContain('Nombre de quien aceptó')
      expect(html).not.toContain('Referencia de la evidencia')
      expect(html).not.toContain('Confirmar aprobación')
      pressApproval()
      await vi.waitFor(() => expect(approval.run).toHaveBeenCalledOnce())
      expect(approval.run).toHaveBeenCalledWith({
        status,
        tenantId: 'tenant',
        estimateId: 'estimate',
        operationId: expect.any(String),
        onPublished: expect.any(Function),
      })
      await vi.waitFor(() => expect(approval.success).toHaveBeenCalledWith('Presupuesto aprobado'))
    },
  )

  it('comprueba los datos fiscales antes de publicar o aprobar', async () => {
    approval.requirements.mockResolvedValueOnce({ data: ['postalCode'], error: null })
    renderToStaticMarkup(<EstimateEditorPage estimateId="estimate" />)
    pressApproval()
    expect(approval.requirements).toHaveBeenCalledWith({
      p_tenant_id: 'tenant',
      p_estimate_id: 'estimate',
    })
    await Promise.resolve()
    await Promise.resolve()
    expect(approval.run).not.toHaveBeenCalled()
  })

  it('evita enviar dos aprobaciones mientras la primera está pendiente', async () => {
    let finish: (() => void) | undefined
    approval.run.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve
        }),
    )
    renderToStaticMarkup(<EstimateEditorPage estimateId="estimate" />)
    pressApproval()
    pressApproval()
    await vi.waitFor(() => expect(approval.run).toHaveBeenCalledOnce())
    expect(approval.requirements).toHaveBeenCalledOnce()
    if (!finish) throw new Error('Approval was not started')
    finish()
    await vi.waitFor(() => expect(approval.success).toHaveBeenCalledWith('Presupuesto aprobado'))
  })

  it('muestra el error y permite reintentar con la misma clave de operación', async () => {
    approval.run.mockRejectedValueOnce(new Error('Sin conexión'))
    renderToStaticMarkup(<EstimateEditorPage estimateId="estimate" />)
    pressApproval()
    await vi.waitFor(() =>
      expect(approval.error).toHaveBeenCalledWith(
        'No se pudo aprobar el presupuesto',
        expect.objectContaining({
          description: expect.stringContaining('Sin conexión'),
        }),
      ),
    )
    pressApproval()
    await vi.waitFor(() => expect(approval.run).toHaveBeenCalledTimes(2))
    expect(approval.run.mock.calls[1]?.[0].operationId).toBe(
      approval.run.mock.calls[0]?.[0].operationId,
    )
    await vi.waitFor(() => expect(approval.success).toHaveBeenCalledWith('Presupuesto aprobado'))
  })

  it('offers a final submit for new estimates without autosave or premature sending actions', () => {
    const html = renderToStaticMarkup(
      <EstimateDraftProvider
        value={{ estimate, patch: vi.fn(), busy: false, submitted: false, error: null }}
      >
        <EstimateEditorPage estimateId="estimate" />
      </EstimateDraftProvider>,
    )
    expect(html).toContain('Nuevo presupuesto')
    expect(html).toContain('type="submit"')
    expect(html).toContain('Crear presupuesto')
    expect(html).not.toContain('Los cambios válidos se guardan automáticamente')
    expect(html).not.toContain('Enviar por correo')
    expect(html).not.toContain('Accesos directos de envío')
    expect(html).not.toContain('Marcar como aprobado')
    expect(html).not.toContain('IVA %')
  })

  it('does not expose VAT as an editable general field for existing estimates either', () => {
    const html = renderToStaticMarkup(
      <EstimateEditorPage estimateId="estimate" section="partidas" />,
    )
    expect(html).not.toContain('IVA %')
    expect(html).toContain('IVA 21%')
  })

  it.each(['create', 'edit'])(
    'does not duplicate pricing or discounts in section estimates on %s',
    (mode) => {
      state.documentFormat = 'sections'
      const page = <EstimateEditorPage estimateId="estimate" section="partidas" />
      const html = renderToStaticMarkup(
        mode === 'create' ? (
          <EstimateDraftProvider
            value={{
              estimate: {
                ...estimate,
                documentFormat: 'sections',
                conversionDestination: 'contract',
                sections,
              },
              patch: vi.fn(),
              busy: false,
              submitted: false,
              error: null,
            }}
          >
            {page}
          </EstimateDraftProvider>
        ) : (
          page
        ),
      )
      expect(html).toContain('Precio con impuestos incluidos')
      expect(html).toContain('Periodicidad')
      expect(html).not.toContain('Resumen económico')
      expect(html).not.toContain('Descuento global')
      expect(html).not.toContain('Sin descuento')
      expect(html.match(/Base imponible/g)).toHaveLength(1)
      expect(html.match(/IVA 21%/g)).toHaveLength(1)
      expect(html.match(/Total calculado/g)).toHaveLength(1)
    },
  )

  it('preserves discounts and totals for traditional line estimates', () => {
    const html = renderToStaticMarkup(
      <EstimateEditorPage estimateId="estimate" section="partidas" />,
    )
    expect(html).toContain('Partidas')
    expect(html).toContain('Descuento global')
    expect(html).toContain('Sin descuento')
    expect(html).toContain('Base imponible')
  })

  it('shows the automatic save guidance only while the estimate is editable', () => {
    expect(renderToStaticMarkup(<EstimateEditorPage estimateId="estimate" />)).toContain(
      'Los cambios válidos se guardan automáticamente',
    )
    state.status = 'sent'
    expect(renderToStaticMarkup(<EstimateEditorPage estimateId="estimate" />)).not.toContain(
      'Los cambios válidos se guardan automáticamente',
    )
  })

  it.each(['draft', 'sent'])('permite aprobar un presupuesto %s a un administrador', (status) => {
    state.status = status
    const html = renderToStaticMarkup(<EstimateEditorPage estimateId="estimate" />)
    expect(html).toContain('Marcar como aprobado')
  })

  it.each(['accepted', 'rejected'])('no ofrece aprobar uno %s', (status) => {
    state.status = status
    const html = renderToStaticMarkup(<EstimateEditorPage estimateId="estimate" />)
    expect(html).not.toContain('Marcar como aprobado')
  })

  it('no ofrece aprobar a un usuario sin permisos', () => {
    state.role = 'user'
    state.clientPhone = '612345678'
    const html = renderToStaticMarkup(<EstimateEditorPage estimateId="estimate" />)
    expect(html).not.toContain('Accesos directos de envío')
    expect(html).not.toContain('Canales de envío')
    expect(html).not.toContain('Marcar como aprobado')
  })

  it('does not offer a second manual conversion for an automatically accepted contract', () => {
    state.status = 'accepted'
    state.automaticContract = true
    const html = renderToStaticMarkup(
      <EstimateEditorPage estimateId="estimate" section="gestion" />,
    )
    expect(html).not.toContain('Crear contrato')
    expect(html).toContain('Recargar contrato')
    expect(html).not.toContain('Piscina o activo')
  })

  it('preserves conversion for legacy published proposals', () => {
    state.status = 'accepted'
    const html = renderToStaticMarkup(
      <EstimateEditorPage estimateId="estimate" section="gestion" />,
    )
    expect(html).toContain('Crear contrato')
    expect(html).toContain('Crear centro')
    expect(html).not.toContain('Piscina o activo')
  })

  it('keeps approval and sending evidence in a compact expandable detail', () => {
    state.status = 'accepted'
    state.contractId = 'contract'
    state.manualAcceptance = {
      accepted_at: '2026-11-13T15:27:42Z',
      accepted_by: 'Oficina',
      evidence_description: 'Aprobación directa',
    }
    state.emailSentAt = '2026-11-13T15:30:00Z'
    const html = renderToStaticMarkup(
      <EstimateEditorPage estimateId="estimate" section="gestion" />,
    )
    expect(html).toContain('<details')
    expect(html).toContain('<summary')
    expect(html).toContain('Detalles de aprobación y envío')
    expect(html).toContain('Aprobación directa')
    expect(html).toContain('Último envío confirmado')
    expect(html).not.toContain(
      'Las partidas y condiciones del presupuesto publicado están bloqueadas',
    )
    expect(html).not.toContain('Correo: sin confirmación')
    expect(html).toMatch(/class="[^"]*inline-flex[^"]*"[^>]*>Abrir contrato/)
    expect(html).toContain('data-size="icon-lg"')
  })

  it('does not show empty approval or email notices', () => {
    state.status = 'sent'
    const html = renderToStaticMarkup(
      <EstimateEditorPage estimateId="estimate" section="gestion" />,
    )
    expect(html).not.toContain('Detalles de aprobación y envío')
    expect(html).not.toContain('Correo: sin confirmación')
  })

  it('keeps published details readable and document actions accessible on mobile', () => {
    state.status = 'sent'
    const html = renderToStaticMarkup(
      <EstimateEditorPage estimateId="estimate" section="gestion" />,
    )
    expect(html).toContain('aria-label="Resumen del presupuesto"')
    expect(html).toContain('Trabajo')
    expect(html).toContain('Cliente')
    expect(html).toContain('2026-12-01')
    expect(html).not.toContain('aria-label="Enviar por correo"')
    expect(html).toMatch(/data-menu-content[\s\S]*Enviar por correo/)
    expect(html).toContain('aria-label="Más opciones del presupuesto"')
    expect(html).not.toContain('aria-label="Imprimir o guardar PDF"')
    expect(html).toContain('aria-label="Páginas del presupuesto"')
    expect(html).toContain('max-h-[65dvh]')
  })
})

describe('acceso a preparar recordatorios', () => {
  it('muestra el botón a la oficina y no revela el enlace mientras no se abre', () => {
    state.status = 'sent'
    const html = renderToStaticMarkup(<EstimateEditorPage estimateId="estimate" />)
    expect(html).toContain('Preparar recordatorio')
    expect(html).not.toContain('Mensaje editable')
    expect(html).not.toContain('Número de WhatsApp')
  })

  it.each([
    ['draft', 'admin', '2099-12-01', ''],
    ['accepted', 'admin', '2099-12-01', ''],
    ['rejected', 'admin', '2099-12-01', ''],
    ['sent', 'user', '2099-12-01', ''],
    ['sent', 'admin', '2000-01-01', ''],
    ['sent', 'admin', '2099-12-01', '2026-11-27'],
  ])('oculta recordatorios para %s, %s, %s, %s', (status, role, validUntil, respondedAt) => {
    Object.assign(state, { status, role, validUntil, respondedAt })
    expect(renderToStaticMarkup(<EstimateEditorPage estimateId="estimate" />)).not.toContain(
      'Preparar recordatorio',
    )
  })
})

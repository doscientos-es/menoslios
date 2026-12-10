import { createFileRoute, redirect } from '@tanstack/react-router'

import { can, sessionQuery } from '@/features/auth'
import { PersonalizationPage } from '@/features/personalization'

export const Route = createFileRoute('/personalizar')({
  beforeLoad: async ({ context, search }) => {
    const session = await context.queryClient.ensureQueryData(sessionQuery)
    if (can(session?.role, 'settings:write')) return
    if (can(session?.role, 'settings:personal') && search.tab === 'interfaz') return
    if (can(session?.role, 'settings:personal')) {
      throw redirect({ to: '/personalizar', search: { tab: 'interfaz' }, replace: true })
    }
    throw redirect({ to: '/', replace: true })
  },
  validateSearch: (
    search: Record<string, unknown>,
  ): {
    tab?: 'interfaz' | 'marca' | 'documentos' | 'correos' | 'listas'
    tipo?: 'presupuesto' | 'factura'
  } => {
    const tab = search.tab
    if (
      tab !== 'interfaz' &&
      tab !== 'marca' &&
      tab !== 'documentos' &&
      tab !== 'correos' &&
      tab !== 'listas'
    )
      return {}
    const tipo = search.tipo
    return {
      tab,
      ...((tab === 'documentos' || tab === 'correos') &&
      (tipo === 'presupuesto' || tipo === 'factura')
        ? { tipo }
        : {}),
    }
  },
  component: PersonalizationPage,
})

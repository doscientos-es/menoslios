import { createFileRoute } from '@tanstack/react-router'

import { requirePermission } from '@/features/auth'
import { ClientsPage } from '@/features/clients'

export const Route = createFileRoute('/clientes/')({
  beforeLoad: requirePermission('clients:read'),
  validateSearch: (search: Record<string, unknown>): { contacts?: 'importar' | 'error' } =>
    search.contacts === 'importar' || search.contacts === 'error'
      ? { contacts: search.contacts }
      : {},
  component: ClientsPage,
})

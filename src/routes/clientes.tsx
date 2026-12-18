import { Outlet, createFileRoute } from '@tanstack/react-router'

import { useSession } from '@/features/auth'
import { ClientListScope } from '@/features/clients'

function ClientsLayout() {
  const session = useSession()
  return (
    <ClientListScope key={`${session?.tenantId}:${session?.userId}`}>
      <Outlet />
    </ClientListScope>
  )
}

export const Route = createFileRoute('/clientes')({ component: ClientsLayout })

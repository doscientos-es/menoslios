import { createFileRoute, Outlet } from '@tanstack/react-router'

import { requirePermission } from '@/features/auth'
import { parseWorkSearch } from '@/features/work-orders/domain/work-search'

export const Route = createFileRoute('/trabajos')({
  beforeLoad: requirePermission('work:read'),
  validateSearch: parseWorkSearch,
  component: Outlet,
})

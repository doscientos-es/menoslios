import { createFileRoute } from '@tanstack/react-router'

import { requirePermission } from '@/features/auth'
import { CatalogPage } from '@/features/catalog'

export const Route = createFileRoute('/catalogo')({
  beforeLoad: requirePermission('catalog:read'),
  validateSearch: (
    search: Record<string, unknown>,
  ): { q?: string; precio?: 'cero' | 'sin-precio'; nuevo?: 'material' } => ({
    ...(typeof search.q === 'string' && search.q.trim() ? { q: search.q.slice(0, 120) } : {}),
    ...(search.precio === 'cero' || search.precio === 'sin-precio'
      ? { precio: search.precio }
      : {}),
    ...(search.nuevo === 'material' ? { nuevo: 'material' } : {}),
  }),
  component: CatalogPage,
})

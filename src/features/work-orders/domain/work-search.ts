import { z } from 'zod'

import {
  validateWorkPlanningSearch,
  type WorkPlanningSearch,
} from '@/shared/domain/work-planning-search'

export const workTabs = ['planificacion', 'revision', 'contratados', 'anteriores'] as const
export type WorkTab = (typeof workTabs)[number]

const workSearch = z.object({
  mcpReview: z.string().uuid().optional().catch(undefined),
  /** Opens the closed report of this visit in "Partes por revisar", wherever it is paginated. */
  visita: z.string().uuid().optional().catch(undefined),
  equipo: z
    .union([z.literal('unassigned'), z.string().uuid()])
    .optional()
    .catch(undefined),
  estado: z
    .enum(['ready', 'scheduled', 'in_progress', 'completed', 'canceled'])
    .optional()
    .catch(undefined),
  sinProgramar: z.literal('si').optional().catch(undefined),
  pagina: z.coerce.number().int().min(0).max(100000).optional().catch(undefined),
})

export type WorkSearch = z.infer<typeof workSearch> & WorkPlanningSearch & { tab?: WorkTab }

export function parseWorkSearch(search: Record<string, unknown>): WorkSearch {
  const tab = workTabs.find((candidate) => candidate === search.tab)
  const parsed = workSearch.parse(search)
  return {
    ...parsed,
    ...(parsed.sinProgramar === 'si' ? { estado: 'ready', sinProgramar: 'si' } : {}),
    ...validateWorkPlanningSearch(search),
    ...(tab ? { tab } : {}),
  }
}

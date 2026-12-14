import { lineNetCents } from '@/shared/domain/estimate'
import type { EstimateLine } from '@/shared/domain/types'

export type ProjectProgressLine = {
  estimateLineId: string
  progressPercent: number
}

export function projectProgressPercent(
  lines: EstimateLine[],
  progress: ProjectProgressLine[],
): number | null {
  if (lines.length === 0) return null
  const progressById = new Map(progress.map((line) => [line.estimateLineId, line.progressPercent]))
  const weights = lines.map((line) => lineNetCents(line))
  const totalWeight = weights.reduce((sum, weight) => sum + weight, 0)
  const equalWeight = totalWeight === 0
  const denominator = equalWeight ? lines.length : totalWeight
  const weighted = lines.reduce((sum, line, index) => {
    const raw = progressById.get(line.id) ?? 0
    const percent = Number.isFinite(raw) ? Math.min(100, Math.max(0, raw)) : 0
    return sum + percent * (equalWeight ? 1 : (weights[index] ?? 0))
  }, 0)
  return Math.round((weighted / denominator) * 10) / 10
}

export type ProjectStatus = 'pending' | 'planned' | 'in_progress' | 'completed' | 'canceled'

export function projectStatusLabel(status: ProjectStatus): string {
  switch (status) {
    case 'pending':
      return 'Pendiente de planificación'
    case 'planned':
      return 'Planificado'
    case 'in_progress':
      return 'En curso'
    case 'completed':
      return 'Finalizado'
    case 'canceled':
      return 'Cancelado'
  }
}

export function projectStatusFromDestination(
  input: {
    destination: 'work' | 'contract'
    workStatus?: string | null
    contractStatus?: string | null
  } | null,
): ProjectStatus {
  if (!input) return 'pending'
  if (input.destination === 'work') {
    switch (input.workStatus) {
      case 'ready':
        return 'pending'
      case 'scheduled':
        return 'planned'
      case 'in_progress':
        return 'in_progress'
      case 'completed':
        return 'completed'
      case 'canceled':
        return 'canceled'
      default:
        return 'pending'
    }
  }
  switch (input.contractStatus) {
    case 'active':
    case 'paused':
      return 'in_progress'
    case 'expired':
      return 'completed'
    case 'canceled':
      return 'canceled'
    default:
      return 'pending'
  }
}

export function projectStatusPresentation(project: {
  status: ProjectStatus
  workOrderId: string | null
  plannedStartAt: string | null
}): { status: ProjectStatus; label: string } {
  if (project.status === 'pending' && project.workOrderId && project.plannedStartAt) {
    return { status: 'planned', label: 'Fechas previstas' }
  }
  return { status: project.status, label: projectStatusLabel(project.status) }
}

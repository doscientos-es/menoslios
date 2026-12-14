export type ProjectPlanningScope = { kind: 'work'; id: string } | { kind: 'contract'; id: string }

export function projectPlanningScope(project: {
  destination: ProjectPlanningScope['kind'] | null
  workOrderId: string | null
  contractId: string | null
}): ProjectPlanningScope | null {
  if (project.destination === 'work' && project.workOrderId)
    return { kind: 'work', id: project.workOrderId }
  if (project.destination === 'contract' && project.contractId)
    return { kind: 'contract', id: project.contractId }
  return null
}

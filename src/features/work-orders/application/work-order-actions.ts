/** Application boundary for work orders. Postgres owns conversion and lifecycle commands. */
import { queryOptions } from '@tanstack/react-query'

import { countWorkOrdersPendingScheduling } from '../infrastructure/work-order-repository'

export const pendingWorkSchedulingQuery = (tenantId: string) =>
  queryOptions({
    queryKey: ['work-orders-pending-scheduling', tenantId],
    queryFn: () => countWorkOrdersPendingScheduling(tenantId),
    staleTime: 30_000,
    retry: false,
  })

export {
  convertAcceptedEstimate,
  findWorkOrderForEstimate,
  listAllDayWorkPlans,
  listTimedWorkPlans,
  listWorkOrders,
  loadWorkMemberOptions,
  loadWorkTargetOptions,
  loadWorkOrder,
  setWorkOrderServiceLocation,
  transitionWorkOrder,
  updateWorkOrderPlan,
} from '../infrastructure/work-order-repository'
export type {
  WorkOrder,
  WorkOrderDetail,
  WorkOrderStatus,
  WorkMemberOption,
} from '../infrastructure/work-order-repository'
export {
  applyWorkStructureCommand,
  loadWorkStructure,
} from '../infrastructure/work-structure-repository'
export type {
  WorkChecklistItem,
  WorkPhase,
  WorkStructure,
  WorkStructureAction,
  WorkTask,
} from '../infrastructure/work-structure-repository'
export {
  listWorkCosts,
  loadWorkCostSummary,
  recordWorkCost,
  reverseWorkCost,
  reviewWorkCosts,
} from '../infrastructure/work-cost-repository'
export type { WorkCostEntry, WorkCostKind } from '../infrastructure/work-cost-repository'
export {
  decideWorkExtra,
  listWorkExtras,
  proposeWorkExtra,
} from '../infrastructure/work-extra-repository'
export type { WorkExtra, WorkExtraDecision } from '../infrastructure/work-extra-repository'

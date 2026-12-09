import { Link } from '@tanstack/react-router'

import {
  workOrderTabLabels,
  workOrderTabs,
  type WorkOrderTab,
} from '../domain/work-order-navigation'

export function WorkOrderNavigation({
  workOrderId,
  tab,
  showCosts,
}: {
  workOrderId: string
  tab: WorkOrderTab
  showCosts: boolean
}) {
  const tabs = showCosts ? workOrderTabs : workOrderTabs.filter((id) => id !== 'costes')
  return (
    <nav aria-label="Secciones del trabajo" className="flex gap-1">
      {tabs.map((id) => (
        <Link
          key={id}
          to="/trabajos/$workOrderId"
          params={{ workOrderId }}
          search={{ seccion: id }}
          aria-current={tab === id ? 'page' : undefined}
          className="hover:bg-muted hover:text-foreground"
        >
          {workOrderTabLabels[id]}
        </Link>
      ))}
    </nav>
  )
}

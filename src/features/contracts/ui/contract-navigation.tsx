import { Link } from '@tanstack/react-router'

import {
  contractSectionLabels,
  contractSections,
  type ContractSection,
} from '../domain/contract-navigation'

export function ContractNavigation({
  contractId,
  section,
  showFinances,
}: {
  contractId: string
  section: ContractSection
  showFinances: boolean
}) {
  const sections = showFinances
    ? contractSections
    : contractSections.filter((id) => id !== 'finanzas')
  return (
    <nav aria-label="Secciones del contrato" className="flex gap-1">
      {sections.map((id) => (
        <Link
          key={id}
          to="/contratos/$contractId"
          params={{ contractId }}
          search={{ seccion: id }}
          aria-current={section === id ? 'page' : undefined}
          className="hover:bg-muted hover:text-foreground"
        >
          {contractSectionLabels[id]}
        </Link>
      ))}
    </nav>
  )
}

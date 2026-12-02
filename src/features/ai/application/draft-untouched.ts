import type { Estimate } from '@/shared/domain/types'

import type { EstimateDraftProposal } from '../domain/chat-tools'

/**
 * True while a draft saved by the assistant still matches what it proposed. Once the user
 * edits the client, title or any line, undoing would throw their work away, so it is not offered.
 */
export function draftIsUntouched(
  estimate: Pick<Estimate, 'clientId' | 'title' | 'lines'>,
  proposal: EstimateDraftProposal,
): boolean {
  const lines = proposal.suggestion.lines
  if (proposal.clientId && estimate.clientId !== proposal.clientId) return false
  const title = proposal.title?.trim()
  if (title && estimate.title.trim() !== title) return false
  if (estimate.lines.length !== lines.length) return false
  return lines.every((line, index) => {
    const current = estimate.lines[index]
    return (
      current !== undefined &&
      current.description === line.description &&
      current.quantity === line.quantity &&
      current.unitPriceCents === line.unitPriceCents
    )
  })
}

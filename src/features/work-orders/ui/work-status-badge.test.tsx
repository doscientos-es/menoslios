import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import { WorkStatusBadge } from './work-status-badge'

describe('WorkStatusBadge', () => {
  it('recognises a saved date without claiming a lifecycle transition', () => {
    const badge = renderToStaticMarkup(<WorkStatusBadge status="ready" hasPlannedDate />)
    expect(badge).toContain('Pendiente de iniciar')
    expect(badge).not.toContain('Pendiente de programar')
  })

  it('does not replace execution statuses or treat empty plans as saved', () => {
    expect(renderToStaticMarkup(<WorkStatusBadge status="ready" />)).toContain(
      'Pendiente de programar',
    )
    expect(renderToStaticMarkup(<WorkStatusBadge status="in_progress" hasPlannedDate />)).toContain(
      'En curso',
    )
  })
})

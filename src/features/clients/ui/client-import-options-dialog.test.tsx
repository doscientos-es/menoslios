import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'

import { ClientImportOptionsDialog } from './client-import-options-dialog'

vi.mock('@doscientos/ui', () => {
  const Wrapper = ({ children }: { children?: ReactNode }) => <div>{children}</div>
  return {
    DialogContent: Wrapper,
    DialogDescription: Wrapper,
    DialogHeader: Wrapper,
    DialogRoot: Wrapper,
    DialogTitle: Wrapper,
  }
})

it('shows all three choices and explains which ones are unavailable', () => {
  const html = renderToStaticMarkup(
    <ClientImportOptionsDialog
      open
      onClose={() => {}}
      onSelect={() => {}}
      canImportClients={false}
      googleAvailable={false}
      googleLoading={false}
    />,
  )
  expect(html).toContain('Clientes desde Excel o CSV')
  expect(html).toContain('Clientes y centros')
  expect(html).toContain('Contactos de Google')
  expect(html).toContain('Necesitas un tipo de cliente disponible')
  expect(html).toContain('Conexión no disponible en este momento')
  expect(html.match(/disabled=""/g) ?? []).toHaveLength(2)
})

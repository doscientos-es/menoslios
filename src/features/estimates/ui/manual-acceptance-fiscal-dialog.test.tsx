import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

import { ManualAcceptanceFiscalDialog } from './manual-acceptance-fiscal-dialog'

vi.mock('@doscientos/ui', () => {
  const Container = ({ children }: { children: ReactNode }) => <div>{children}</div>
  const Button = ({ children, isDisabled }: { children: ReactNode; isDisabled?: boolean }) => (
    <button disabled={isDisabled}>{children}</button>
  )
  return {
    Button,
    DialogClose: Button,
    DialogRoot: Container,
    DialogContent: Container,
    DialogDescription: Container,
    DialogFooter: Container,
    DialogHeader: Container,
    DialogTitle: Container,
  }
})

vi.mock('@/shared/ui/form', () => ({
  TextField: ({ label, value }: { label: string; value: string }) => (
    <input aria-label={label} defaultValue={value} />
  ),
}))

const props = {
  draft: false,
  busy: false,
  values: {},
  onChange: vi.fn(),
  onClose: vi.fn(),
  onConfirm: vi.fn(),
}

describe('datos fiscales al aprobar en oficina', () => {
  it('no muestra un diálogo si la ficha está completa', () => {
    expect(renderToStaticMarkup(<ManualAcceptanceFiscalDialog {...props} missing={[]} />)).toBe('')
  })

  it('pide solo los campos que faltan y no deja confirmar si están vacíos', () => {
    const html = renderToStaticMarkup(
      <ManualAcceptanceFiscalDialog {...props} missing={['postalCode']} />,
    )
    expect(html).toContain('Código postal')
    expect(html).not.toContain('Dirección fiscal')
    expect(html).not.toContain('Nombre fiscal o razón social')
    expect(html).toContain('<button disabled="">Guardar y aprobar</button>')
  })

  it('conserva los datos introducidos después de un error', () => {
    const html = renderToStaticMarkup(
      <ManualAcceptanceFiscalDialog
        {...props}
        draft
        error="Inténtalo de nuevo."
        missing={['postalCode']}
        values={{ postalCode: '08301' }}
      />,
    )
    expect(html).toContain('sin enviar ningún correo')
    expect(html).toContain('value="08301"')
    expect(html).toContain('role="alert"')
    expect(html).toContain('<button>Guardar y aprobar</button>')
  })
})

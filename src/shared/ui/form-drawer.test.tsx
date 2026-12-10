import { Children, isValidElement, type FormEvent, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { FormDrawer } from './form-drawer'

const handlers = vi.hoisted(() => ({
  close: (_open: boolean) => {},
  submit: (_event: FormEvent<HTMLFormElement>) => {},
}))

// Keep the form and its event handlers real; replace portal-only presentation in Node.
vi.mock('@doscientos/ui', () => {
  const Container = ({ children }: { children: ReactNode }) => <div>{children}</div>
  return {
    DetailDrawer: ({
      children,
      onOpenChange,
    }: {
      children: ReactNode
      onOpenChange: typeof handlers.close
    }) => {
      handlers.close = onOpenChange
      for (const child of Children.toArray(children)) {
        if (isValidElement<{ onSubmit: typeof handlers.submit }>(child) && child.type === 'form') {
          handlers.submit = child.props.onSubmit
        }
      }
      return <>{children}</>
    },
    DetailDrawerBody: Container,
    DetailDrawerFooter: Container,
    DetailDrawerHeader: Container,
    DrawerTitle: Container,
    DrawerDescription: Container,
    Button: ({
      children,
      isDisabled,
      type,
      'aria-describedby': ariaDescribedby,
    }: {
      children: ReactNode
      isDisabled?: boolean
      type?: 'button' | 'submit'
      'aria-describedby'?: string
    }) => (
      <button aria-describedby={ariaDescribedby} disabled={isDisabled} type={type ?? 'button'}>
        {children}
      </button>
    ),
  }
})

describe('FormDrawer interaction guards', () => {
  const onOpenChange = vi.fn()
  const onSubmit = vi.fn()
  const preventDefault = vi.fn()
  const event = { preventDefault } as unknown as FormEvent<HTMLFormElement>
  const render = (
    props: {
      isSubmitting?: boolean
      isDirty?: boolean
      submitDisabled?: boolean
      submitHelp?: string
    } = {},
  ) =>
    renderToStaticMarkup(
      <FormDrawer
        open
        onOpenChange={onOpenChange}
        title="Nuevo artículo"
        submitLabel="Guardar"
        onSubmit={onSubmit}
        {...props}
      >
        <input aria-label="Nombre" />
      </FormDrawer>,
    )

  beforeEach(() => vi.clearAllMocks())

  it('submits through the native form, so Enter works', () => {
    render()
    handlers.submit(event)
    expect(preventDefault).toHaveBeenCalledOnce()
    expect(onSubmit).toHaveBeenCalledOnce()
  })

  it('connects submit guidance to the action that is blocked', () => {
    const html = render({ submitHelp: 'Revisa el precio antes de guardar.' })
    expect(html).toContain('<output')
    expect(html).toContain('Revisa el precio antes de guardar.')
    expect(html).toContain('aria-describedby=')
  })

  it.each([{ submitDisabled: true }, { isSubmitting: true }])(
    'does not submit when blocked: %o',
    (props) => {
      render(props)
      handlers.submit(event)
      expect(onSubmit).not.toHaveBeenCalled()
    },
  )

  it('allows dismissal of a pristine form', () => {
    render()
    handlers.close(false)
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })

  it('does not discard a dirty form on Escape or backdrop dismissal', () => {
    render({ isDirty: true })
    handlers.close(false)
    expect(onOpenChange).not.toHaveBeenCalled()
  })

  it('blocks dismissal and disables editing while saving', () => {
    const html = render({ isSubmitting: true })
    handlers.close(false)
    expect(onOpenChange).not.toHaveBeenCalled()
    expect(html).toContain('aria-busy="true"')
    expect(html).toContain('<fieldset disabled=""')
    expect(html.match(/<button disabled=""/g)).toHaveLength(2)
  })

  it('lays fields out in a single column', () => {
    const html = render()
    expect(html).toContain('<fieldset class="grid min-w-0 gap-4">')
    expect(html).not.toContain('sm:grid-cols-2')
  })

  it('does not stack a second overlay to ask about discarding', () => {
    const html = render({ isDirty: true })
    expect(html).not.toContain('¿Descartar los cambios?')
  })
})

import type { MouseEvent, ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { EstimateCreationNavigation } from './estimate-navigation'
import { editablePriceText, PriceInput } from './price-input'

afterEach(() => vi.unstubAllGlobals())

describe('single-page estimate creation', () => {
  it('renders only the anchors for the available sections, without a route change', () => {
    const html = renderToStaticMarkup(<EstimateCreationNavigation showConditions={false} />)
    expect(html).toContain('href="#presupuesto-datos"')
    expect(html).toContain('href="#presupuesto-partidas"')
    expect(html).toContain('href="#presupuesto-cobro"')
    expect(html).not.toContain('presupuesto-condiciones')
    expect(
      renderToStaticMarkup(<EstimateCreationNavigation showConditions showPayment={false} />),
    ).not.toContain('presupuesto-cobro')
    expect(renderToStaticMarkup(<EstimateCreationNavigation showConditions />)).toContain(
      'href="#presupuesto-condiciones"',
    )
  })

  it('focuses and scrolls the actual section instead of following a route', () => {
    const target = { focus: vi.fn(), scrollIntoView: vi.fn() }
    const getElementById = vi.fn().mockReturnValue(target)
    vi.stubGlobal('document', { getElementById })
    vi.stubGlobal('window', { matchMedia: () => ({ matches: true }) })
    const links = EstimateCreationNavigation({ showConditions: true }).props.children as Array<
      ReactElement<{ onClick: (event: MouseEvent<HTMLAnchorElement>) => void }>
    >
    const preventDefault = vi.fn()
    links[1]?.props.onClick({ preventDefault } as unknown as MouseEvent<HTMLAnchorElement>)
    expect(preventDefault).toHaveBeenCalledOnce()
    expect(getElementById).toHaveBeenCalledWith('presupuesto-partidas')
    expect(target.focus).toHaveBeenCalledWith({ preventScroll: true })
    expect(target.scrollIntoView).toHaveBeenCalledWith({ block: 'start', behavior: 'instant' })
  })
})

describe('editable quote prices', () => {
  it('renders untouched zero as a neutral empty field', () => {
    const html = renderToStaticMarkup(<PriceInput cents={0} label="Importe" onCommit={vi.fn()} />)
    expect(html).toContain('value=""')
    expect(html).toContain('placeholder="0"')
    expect(html).not.toContain('aria-invalid="true"')
  })

  it('replaces a leading zero and allows up to two decimals with either separator', () => {
    expect(editablePriceText('010')).toBe('10')
    expect(editablePriceText('10,239')).toBe('10,23')
    expect(editablePriceText('10.239')).toBe('10.23')
    expect(editablePriceText('1.234,50')).toBe('1234,50')
    expect(editablePriceText(',')).toBe('0,')
    expect(editablePriceText('')).toBe('')
    expect(editablePriceText('1e3')).toBeNull()
  })
})

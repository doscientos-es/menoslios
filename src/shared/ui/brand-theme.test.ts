import { describe, expect, it, vi } from 'vitest'

import { applyDocumentBrandTheme } from './brand-theme'

function documentStyle(entries: [string, { value: string; priority: string }][] = []) {
  const properties = new Map(entries)
  const setProperty = vi.fn((name: string, value: string, priority = '') => {
    properties.set(name, { value, priority })
  })
  const removeProperty = vi.fn((name: string) => properties.delete(name))
  const style = {
    getPropertyValue: (name: string) => properties.get(name)?.value ?? '',
    getPropertyPriority: (name: string) => properties.get(name)?.priority ?? '',
    setProperty,
    removeProperty,
  }
  return { properties, style: style as unknown as CSSStyleDeclaration, setProperty, removeProperty }
}

describe('document brand tokens', () => {
  it('uses the active brand for portals and restores the default when leaving the workspace', () => {
    const { properties, style } = documentStyle()

    const clearAmber = applyDocumentBrandTheme(style, '#eab308')
    expect(Object.fromEntries(properties)).toEqual({
      '--primary': { value: '#eab308', priority: '' },
      '--primary-foreground': { value: '#000000', priority: '' },
      '--ring': { value: 'var(--foreground)', priority: '' },
    })
    clearAmber?.()

    const clearDark = applyDocumentBrandTheme(style, '#182326')
    expect(style.getPropertyValue('--primary-foreground')).toBe('#ffffff')
    expect(style.getPropertyValue('--ring')).toBe('#182326')
    clearDark?.()
    expect(properties.size).toBe(0)
  })

  it('preserves existing root overrides and ignores missing or invalid brand colors', () => {
    const original = { value: '#2a4227', priority: 'important' }
    const unrelated = { value: '#fff', priority: '' }
    const { properties, style, setProperty, removeProperty } = documentStyle([
      ['--primary', original],
      ['--background', unrelated],
    ])

    expect(applyDocumentBrandTheme(style)).toBeUndefined()
    expect(applyDocumentBrandTheme(style, 'red')).toBeUndefined()
    expect(setProperty).not.toHaveBeenCalled()
    expect(removeProperty).not.toHaveBeenCalled()

    applyDocumentBrandTheme(style, '#eab308')?.()
    expect(Object.fromEntries(properties)).toEqual({
      '--primary': original,
      '--background': unrelated,
    })
  })
})

import { describe, expect, it } from 'vitest'

import { resolveNavigation } from './navigation-model'

describe('modelo de navegación del shell', () => {
  it('filtra enlaces por rol y módulos antes de ofrecerlos como accesos directos', () => {
    const navigation = resolveNavigation({
      role: 'user',
      hasPlatformAccess: false,
      hasProcurementModule: false,
      hasStaffModule: false,
    })
    const paths = navigation.groups.flatMap((group) => group.items.map((item) => item.to))

    expect(paths).toContain('/horarios')
    expect(paths).toContain('/mis-vacaciones')
    expect(paths).toContain('/personalizar')
    expect(paths).not.toContain('/trabajos')
    expect(paths).not.toContain('/calendario')
    expect(paths).toContain('/mi-jornada')
    expect(paths).not.toContain('/trabajadores')
    expect(paths).not.toContain('/proveedores')
    expect(paths).not.toContain('/facturas')
    expect(paths).not.toContain('/superadmin')
    expect(navigation.canSeeSettings).toBe(false)
    expect(navigation.choices.map((item) => item.to)).not.toContain('/superadmin')
  })

  it('incluye los destinos privilegiados solo cuando la cuenta tiene acceso', () => {
    const navigation = resolveNavigation({
      role: 'admin',
      hasPlatformAccess: true,
      hasProcurementModule: true,
      hasStaffModule: true,
    })
    const paths = navigation.groups.flatMap((group) => group.items.map((item) => item.to))

    expect(paths).toContain('/superadmin')
    const general = navigation.groups.find((group) => group.id === 'general')?.items ?? []
    expect(general[general.findIndex(({ to }) => to === '/mi-jornada') + 1]).toMatchObject({
      to: '/calendario',
      label: 'Calendario',
    })
    expect(paths).not.toContain('/trabajos')
    expect(navigation.groups.find((group) => group.id === 'account')?.items).toContainEqual({
      to: '/superadmin',
      label: 'Superadmin',
      icon: 'settings',
    })
    expect(paths).toContain('/proveedores')
    expect(paths).toContain('/trabajadores')
    expect(navigation.canSeeSettings).toBe(true)
    expect(navigation.choices.map((item) => item.to)).toContain('/ajustes')
    expect(navigation.choices.map((item) => item.to)).not.toContain('/superadmin')
  })
})

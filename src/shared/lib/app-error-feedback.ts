type Check = 'session' | 'onboarding' | 'subscription' | 'configuration'

/** Expected failures known by the app; upstream messages are never rendered. */
export class AppCheckError extends Error {
  constructor(
    readonly check: Check,
    readonly status?: number,
  ) {
    super(`Application check failed: ${check}`)
  }
}

export class AppAssetLoadError extends Error {
  constructor(cause: unknown) {
    super('A versioned page resource did not load', { cause })
  }
}

export function isAppAssetLoadFailure(error: unknown): boolean {
  return (
    error instanceof AppAssetLoadError ||
    (error instanceof Error &&
      /^(?:failed to fetch dynamically imported module|error loading dynamically imported module|importing a module script failed|unable to preload css for)/i.test(
        error.message,
      ))
  )
}

const checks: Record<Exclude<Check, 'configuration'>, string> = {
  session: 'comprobar tu sesión',
  onboarding: 'comprobar el alta de tu empresa',
  subscription: 'comprobar el acceso de tu empresa',
}

export function describePageFailure(error: unknown, offline: boolean) {
  const typed = error instanceof AppCheckError ? error : null
  const action =
    typed && typed.check !== 'configuration' ? checks[typed.check] : 'cargar esta pantalla'
  if (offline)
    return {
      title: 'Sin conexión',
      description: `Necesitas conexión para ${action}. Vuelve a conectarte y reintenta.`,
    }
  if (isAppAssetLoadFailure(error))
    return {
      title: 'No se pudo cargar esta pantalla',
      description: 'Recarga la página para volver a descargarla.',
      reload: true as const,
    }
  if (typed?.check === 'configuration')
    return {
      title: 'La app no está disponible ahora',
      description:
        'No hemos podido iniciar la app. Reintenta en unos minutos. Si sigue igual, avisa a soporte.',
    }
  if (typed?.status === 401)
    return {
      title: 'No se ha podido validar tu sesión',
      description: 'Reintenta. Si sigue igual, cierra sesión y vuelve a entrar.',
    }
  if (typed?.status === 403)
    return {
      title: 'No tienes acceso a esta pantalla',
      description:
        'Si deberías tener acceso, pide que lo revise la persona que administra tu empresa.',
    }
  if (typed?.status === 429)
    return {
      title: 'Demasiadas solicitudes',
      description: 'Espera un momento antes de volver a intentarlo.',
    }
  return {
    title: `No hemos podido ${action}`,
    description:
      'Reintenta en unos minutos. Si sigue ocurriendo, indica a soporte qué estabas intentando hacer.',
  }
}

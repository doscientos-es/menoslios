import type { Plugin } from 'vite'

const generatedLazyImport =
  /^import\s*\{\s*lazyRouteComponent\s*\}\s*from\s*['"]@tanstack\/react-router['"]/m

/** Runs after TanStack's pre-transform and keeps its normal code splitting and preloads. */
export function routeChunkRecovery(): Plugin {
  let protectedRoutes = 0
  return {
    name: 'menoslios-route-chunk-recovery',
    enforce: 'pre',
    apply: 'build',
    buildStart() {
      protectedRoutes = 0
    },
    transform(code, id) {
      if (!/\/src\/routes\/[^?]+\.[jt]sx?$/.test(id) || !generatedLazyImport.test(code)) return null
      protectedRoutes++
      return code.replace(
        generatedLazyImport,
        "import { lazyRouteComponent } from '@/app/lazy-route-component'",
      )
    },
    generateBundle() {
      if (!protectedRoutes)
        this.error('Route recovery: TanStack did not generate any recognized lazy route imports.')
    },
  }
}

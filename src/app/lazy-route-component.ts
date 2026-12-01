import { lazyRouteComponent as createLazyRouteComponent } from '@tanstack/react-router'

import { AppAssetLoadError, isAppAssetLoadFailure } from '@/shared/lib/app-error-feedback'

// TanStack reloads missing-module errors automatically during render. Wrap only
// those failures so PageError can confirm the running build really is outdated.
export const lazyRouteComponent: typeof createLazyRouteComponent = (importer, exportName) =>
  createLazyRouteComponent(
    () =>
      importer().catch((cause: unknown) => {
        throw isAppAssetLoadFailure(cause) ? new AppAssetLoadError(cause) : cause
      }),
    exportName,
  )

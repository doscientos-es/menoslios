import { useSession } from '@/features/auth'
import { ProductUpdatesFeed, productUpdates } from '@/features/product-updates'

export function ChangelogSection() {
  const session = useSession()
  return (
    <ProductUpdatesFeed
      entries={productUpdates}
      scope="menoslios"
      viewerId={session?.userId ?? null}
    />
  )
}

export {
  standardOffer as onboardingOffer,
  standardOfferModules as offerModules,
  type OfferModule,
} from '@/features/billing'

export function publicBookingUrl(value: unknown, legacyValue?: unknown): string | null {
  value = value || legacyValue
  if (typeof value !== 'string') return null
  try {
    const url = new URL(value)
    if (
      url.protocol !== 'https:' ||
      !['cal.com', 'cal.eu'].includes(url.hostname) ||
      url.username ||
      url.password ||
      url.port ||
      url.pathname.split('/').filter(Boolean).length < 2
    )
      return null
    return url.href
  } catch {
    return null
  }
}

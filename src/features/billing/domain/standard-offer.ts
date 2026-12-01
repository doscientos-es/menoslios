import {
  isModuleIncludedInPlan,
  type ModuleCode,
  type ModuleRate,
} from '@/features/product-modules'

import {
  catalogQuote,
  catalogRateForCapacity,
  withModulePrice,
  type BillingTerms,
  type CatalogRate,
  type Interval,
} from './plans'

export const standardOfferModules = ['workers', 'procurement', 'ai'] as const
export type OfferModule = (typeof standardOfferModules)[number]

export const offerModuleCents = (rate: ModuleRate, period: Interval) =>
  period === 'year' ? rate.yearly_cents : rate.monthly_cents

export function standardOffer(
  catalog: readonly CatalogRate[],
  modules: readonly ModuleRate[],
  selection: readonly ModuleCode[],
  seats: number,
  period: Interval,
  agreed?: BillingTerms,
  vatPercent?: number,
) {
  const rate = agreed ? null : catalogRateForCapacity(catalog, 'standard', seats)
  if (
    (!agreed && !rate) ||
    selection.some((code) => !standardOfferModules.some((available) => available === code))
  )
    return null
  const extras = [...new Set(selection)]
    .filter((code) => !agreed || !isModuleIncludedInPlan(code, agreed.plan))
    .map((code) => modules.find((item) => item.code === code))
  if (extras.some((item) => !item)) return null
  const moduleNet = extras.reduce(
    (sum, item) => sum + (item ? offerModuleCents(item, agreed?.period ?? period) : 0),
    0,
  )
  if (agreed) {
    const base = agreed.base_net_cents ?? agreed.net_cents
    const terms = withModulePrice(
      {
        ...agreed,
        net_cents: base,
        base_net_cents: base,
        module_net_cents: 0,
        amount_cents: Math.round((base * (100 + agreed.vat_percent)) / 100),
      },
      moduleNet,
    )
    return { terms, baseCents: base, seatsCents: 0, extras }
  }
  if (!rate) return null
  const base = catalogQuote(rate, period, vatPercent)
  const included = catalogQuote({ ...rate, seats: 1 }, period, vatPercent)
  return {
    terms: withModulePrice(base, moduleNet),
    baseCents: included.net_cents,
    seatsCents: base.net_cents - included.net_cents,
    extras,
  }
}

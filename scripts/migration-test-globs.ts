// Test files that spin up a real Postgres via PGlite (migration and
// database behaviour). They run in their own serial vitest project
// (vitest.migrations.config.ts) instead of the parallel unit pool:
// one PGlite instance is a full Postgres in WASM, and under 8 parallel
// workers they contend and flake with STACK_TRACE_ERROR.
//
// Keep this list exact. scripts/migration-test-split.test.mjs fails if a
// test file imports @electric-sql/pglite without being listed here, and
// if a listed pattern stops matching anything.
export const migrationTestGlobs: string[] = [
  'src/**/*-migration.test.{ts,tsx}',
  'server/**/*-database.test.{ts,tsx}',
  // PGlite files that do not follow the suffix convention above.
  'server/ai/access-http.integration.test.ts',
  'server/ai/access.test.ts',
  'server/ai/credits.test.ts',
  'server/ai/rolling-credits.test.ts',
  'server/ai/visit-report-access.test.ts',
  'server/billing/ai-upgrade-quote.test.ts',
  'server/billing/paid-cycle.test.ts',
  'server/billing/proration.test.ts',
  'server/estimate-email-publication.test.ts',
  'server/platform-open-incidents.test.ts',
  'server/referral-card-payments.test.ts',
  'server/referral-discount-calculation.test.ts',
  'server/referral-invoice-reservations.test.ts',
  'server/subscription-territorial-tax.test.ts',
  'server/superadmin-activity.test.ts',
  'src/features/catalog/application/catalog-optional-price.test.ts',
  'src/shared/domain/ordinary-subscription-invoices.test.ts',
  'src/shared/domain/redsys-onboarding-sandbox.test.ts',
  'supabase/functions/_shared/invite-member.test.ts',
]

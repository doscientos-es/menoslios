import { fileURLToPath, URL } from 'node:url'

import { createVitestConfig } from '@doscientos/configs/vitest'
import { defineConfig } from 'vitest/config'

import { migrationTestGlobs } from './scripts/migration-test-globs'

// Serial project for the PGlite tests: migration and database behaviour
// against a real Postgres. Run with `pnpm test:migrations`; CI runs it
// as its own job in parallel with the unit tests.
export default defineConfig({
  // Tests must not load local application credentials.
  envDir: false,
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  test: {
    ...createVitestConfig({
      include: migrationTestGlobs,
    }),
    // One PGlite instance is a full Postgres in WASM: run these files one
    // at a time or they contend and flake (STACK_TRACE_ERROR).
    pool: 'forks',
    maxWorkers: 1,
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
})

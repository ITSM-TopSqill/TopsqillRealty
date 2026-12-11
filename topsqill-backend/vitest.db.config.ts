import { defineConfig } from "vitest/config";

/**
 * Tests against a real PostgreSQL + PostGIS database (npm run test:db), for the flows where a
 * mismatch between code and database would cost money or leads: the wallet, payments, campaign
 * money and lead intake. Every migration is applied to an empty database first, so a fresh install
 * is checked too. Point TEST_DATABASE_URL at a database it may wipe (scripts/test-db.sh starts one).
 */
export default defineConfig({
  test: {
    include: ["test-db/**/*.dbspec.ts"],
    globalSetup: ["test-db/global-setup.ts"],
    setupFiles: ["test-db/env.ts"],
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 120_000,
  },
});

import { execFileSync } from "node:child_process";
import { Pool } from "pg";

/** Wipes the test database and applies every migration, the same way a deploy does. */
export default async function setup() {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) throw new Error("Set TEST_DATABASE_URL to a PostGIS database these tests may wipe (or run scripts/test-db.sh).");
  if (/@(?!localhost|127\.0\.0\.1|\[::1\]|db-test)/.test(url)) throw new Error("TEST_DATABASE_URL must point at a local test database, never a real one.");
  const pool = new Pool({ connectionString: url });
  await pool.query("drop schema if exists public cascade; create schema public; create extension if not exists postgis;");
  await pool.end();
  execFileSync("npx", ["tsx", "src/db/migrate.ts"], {
    stdio: "pipe", env: { ...process.env, DATABASE_URL: url, JWT_SECRET: "test-db-secret-".padEnd(40, "x"), NODE_ENV: "test" },
  });
}

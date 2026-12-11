import { Pool } from "pg";
import { randomUUID } from "node:crypto";
import { drizzle } from "drizzle-orm/node-postgres";
import * as schema from "../src/db/schema";
import { queryOn } from "../src/ads/db";

export const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL, max: 10 });
export const q = queryOn(pool);
export const db = drizzle(pool, { schema });

export async function user(name = "Test member") {
  const id = randomUUID();
  await q("insert into users (id, name, email) values ($1, $2, $3)", [id, name, `${id}@test.local`]);
  return id;
}
export async function business(ownerId: string, name = "Test business") {
  const id = randomUUID();
  await q("insert into businesses (id, owner_id, name, industry_id) values ($1, $2, $3, 'real_estate')", [id, ownerId, name]);
  return id;
}
export async function wallet(ownerId: string) {
  const [w] = await q<{ balance_paise: string; held_paise: string }>("select balance_paise, held_paise from wallets where owner_id = $1", [ownerId]);
  return { balance: Number(w?.balance_paise ?? 0), held: Number(w?.held_paise ?? 0) };
}
/** Notifications are checked by what was asked for, not sent anywhere. */
export const notifs = () => {
  const sent: Record<string, unknown>[] = [];
  return { sent, create: async (n: Record<string, unknown>) => { sent.push(n); return n; } };
};

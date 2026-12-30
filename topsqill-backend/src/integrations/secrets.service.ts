import { Injectable, Inject, Logger } from "@nestjs/common";
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import { SecretManagerServiceClient } from "@google-cloud/secret-manager";
import { DB, type Database } from "../db/db.module";
import { appSecrets } from "../db/schema";
import { env, isProd } from "../common/env";

/** gRPC status for "already exists". */
const ALREADY_EXISTS = 6;

const keyFrom = (secret: string) => Buffer.from(hkdfSync("sha256", secret, "", "topsqill-member-secrets", 32));

/** AES-256-GCM. The secret's name is bound in, so one row's value can't be moved to another. */
export function sealSecret(name: string, value: string, secret: string) {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", keyFrom(secret), iv);
  c.setAAD(Buffer.from(name));
  const data = Buffer.concat([c.update(value, "utf8"), c.final()]);
  return ["v1", iv.toString("base64"), c.getAuthTag().toString("base64"), data.toString("base64")].join(":");
}

export function openSecret(name: string, sealed: string, secret: string) {
  const [v, iv, tag, data] = sealed.split(":");
  if (v !== "v1") throw new Error("unknown format");
  const d = createDecipheriv("aes-256-gcm", keyFrom(secret), Buffer.from(iv, "base64"));
  d.setAAD(Buffer.from(name));
  d.setAuthTag(Buffer.from(tag, "base64"));
  return Buffer.concat([d.update(Buffer.from(data, "base64")), d.final()]).toString("utf8");
}

/**
 * Members' access tokens, never in the browser and never stored in plain text.
 * With a GCP project they live in Google Secret Manager. On a plain server they
 * go in the database, encrypted with a key derived from JWT_SECRET, which is in
 * the server's settings and not in the database (changing it means members
 * connect again). Local development without GCP keeps them in memory.
 */
@Injectable()
export class SecretsService {
  private readonly log = new Logger("secrets");
  private readonly local = new Map<string, string>();
  private client: SecretManagerServiceClient | null = null;

  constructor(@Inject(DB) private readonly db: Database) {}

  private gcp(): SecretManagerServiceClient | null {
    if (!env.GCP_PROJECT_ID) return null;
    return (this.client ??= new SecretManagerServiceClient());
  }

  async put(name: string, value: string): Promise<string> {
    const id = name.replace(/[^a-zA-Z0-9-_]/g, "-").slice(0, 200);
    const client = this.gcp();
    if (!client) {
      if (!isProd()) { this.local.set(id, value); return id; }
      const row = { value: sealSecret(id, value, env.JWT_SECRET), updatedAt: new Date() };
      await this.db.insert(appSecrets).values({ name: id, ...row }).onConflictDoUpdate({ target: appSecrets.name, set: row });
      return id;
    }
    const parent = `projects/${env.GCP_PROJECT_ID}`;
    try {
      await client.createSecret({ parent, secretId: id, secret: { replication: { automatic: {} } } });
    } catch (e) {
      // Reconnecting adds a new version to the existing secret; anything else is a real failure.
      if ((e as { code?: number }).code !== ALREADY_EXISTS) throw e;
    }
    await client.addSecretVersion({ parent: `${parent}/secrets/${id}`, payload: { data: Buffer.from(value, "utf8") } });
    return id;
  }

  async get(name: string): Promise<string | null> {
    if (!name) return null;
    const client = this.gcp();
    try {
      if (!client) {
        if (!isProd()) return this.local.get(name) ?? null;
        const [row] = await this.db.select({ value: appSecrets.value }).from(appSecrets).where(eq(appSecrets.name, name)).limit(1);
        return row ? openSecret(name, row.value, env.JWT_SECRET) : null;
      }
      const [v] = await client.accessSecretVersion({ name: `projects/${env.GCP_PROJECT_ID}/secrets/${name}/versions/latest` });
      const data = v.payload?.data;
      return data == null ? null : Buffer.from(data as Uint8Array).toString("utf8");
    } catch (e) { this.log.warn(`secret ${name} unavailable: ${(e as Error).message}`); return null; }
  }

  async remove(name: string): Promise<void> {
    const client = this.gcp();
    if (!client) {
      this.local.delete(name);
      if (isProd()) await this.db.delete(appSecrets).where(eq(appSecrets.name, name));
      return;
    }
    try { await client.deleteSecret({ name: `projects/${env.GCP_PROJECT_ID}/secrets/${name}` }); } catch { /* already gone */ }
  }
}

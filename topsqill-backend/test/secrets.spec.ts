import { describe, it, expect, vi } from "vitest";

vi.mock("../src/common/env", () => ({ env: { JWT_SECRET: "k".repeat(48), GCP_PROJECT_ID: "" }, isProd: () => true }));
import { SecretsService, sealSecret, openSecret } from "../src/integrations/secrets.service";

describe("member access keys on a plain server", () => {
  it("are stored encrypted and read back", async () => {
    let saved: { name: string; value: string } | undefined;
    const db = {
      insert: () => ({ values: (v: { name: string; value: string }) => ({ onConflictDoUpdate: async () => { saved = v; } }) }),
      select: () => ({ from: () => ({ where: () => ({ limit: async () => (saved ? [saved] : []) }) }) }),
      delete: () => ({ where: async () => { saved = undefined; } }),
    };
    const s = new SecretsService(db as never);
    const ref = await s.put("fb-user 1", "token-123");
    expect(ref).toBe("fb-user-1");
    expect(saved!.value).not.toContain("token-123");
    expect(await s.get(ref)).toBe("token-123");
    await s.remove(ref);
    expect(await s.get(ref)).toBeNull();
  });

  it("can't be read with another key or moved to another row", () => {
    const sealed = sealSecret("a", "token", "k".repeat(48));
    expect(() => openSecret("a", sealed, "x".repeat(48))).toThrow();
    expect(() => openSecret("b", sealed, "k".repeat(48))).toThrow();
  });
});

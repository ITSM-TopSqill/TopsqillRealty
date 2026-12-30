import { describe, it, expect, vi } from "vitest";
vi.mock("../src/common/env", () => ({ env: { WEB_URL: "https://topsqill.tech" } }));
import { MediaInboxService } from "../src/integrations/media-inbox.service";

function fakeRedis() {
  const m = new Map<string, any>();
  return {
    get: async (k: string) => m.get(k) ?? null,
    set: async (k: string, v: string, ...a: unknown[]) => { if (a.includes("NX") && m.has(k)) return null; m.set(k, v); return "OK"; },
    del: async (...k: string[]) => { k.forEach((x) => m.delete(x)); },
    incr: async (k: string) => { const n = Number(m.get(k) ?? 0) + 1; m.set(k, n); return n; },
    decr: async (k: string) => { m.set(k, Number(m.get(k) ?? 0) - 1); },
    expire: async () => 1,
    rpush: async (k: string, v: string) => { m.set(k, [...(m.get(k) ?? []), v]); },
    llen: async (k: string) => (m.get(k) ?? []).length,
    lrange: async (k: string) => m.get(k) ?? [],
  };
}

/** The first query finds the member, the next ones their businesses. */
function setup(shops: { id: string; name: string; industryId: string }[], type = "seller") {
  const read = { select: (cols: Record<string, unknown>) => {
    const rows = "name" in cols ? shops : [{ id: "u1", type, isAdmin: false }];
    const q: any = { from: () => q, where: () => q, orderBy: () => q, limit: async () => rows };
    return q;
  } };
  let files = 0;
  const media = { storeOwn: vi.fn(async () => ({ mediaId: `m${++files}`, kind: "image", status: "processing" })) };
  const listings = { draftFromChat: vi.fn(async () => ({ id: "l1", name: "Teak chair", issues: [] as string[] })) };
  const people = { take: vi.fn(async () => true), statuses: async () => {} };
  const svc = new MediaInboxService(read as never, media as never, { redis: fakeRedis() } as never, listings as never, {} as never, people as never);
  const said: string[] = [];
  Object.assign(svc, { download: async () => ({ body: Buffer.from("x"), mime: "image/jpeg" }), reply: async (_: string, t: string) => { said.push(t); } });
  let id = 0;
  const photo = (caption?: string) => svc.receive({ messages: [{ id: `p${++id}`, from: "919999999999", type: "image", image: { id: "a", caption } }] });
  const text = (body: string, msgId = `t${++id}`) => svc.receive({ messages: [{ id: msgId, from: "919999999999", type: "text", text: { body } }] });
  const settle = () => new Promise((ok) => setTimeout(ok, 20));
  return { media, listings, people, said, photo, text, settle };
}

const shop = { id: "b1", name: "Chair Shop", industryId: "furniture" };

describe("WhatsApp photos to a draft listing", () => {
  it("drafts one listing from the photos and the message after them", async () => {
    const t = setup([shop]);
    await t.photo("solid teak"); await t.photo();
    await t.text("Teak chair, Rs 4500", "same");
    await t.text("Teak chair, Rs 4500", "same"); // WhatsApp retrying
    await t.settle();
    expect(t.listings.draftFromChat).toHaveBeenCalledTimes(1);
    expect(t.listings.draftFromChat.mock.calls[0]).toEqual(["u1", "b1", "solid teak\nTeak chair, Rs 4500", ["m1", "m2"], []]);
    expect(t.said.at(-1)).toContain("/my-business/b1?tab=listings");
    await t.text("another one please"); await t.settle(); // the photos were used up
    expect(t.listings.draftFromChat).toHaveBeenCalledTimes(1);
  });

  it("asks which business when there are several", async () => {
    const t = setup([shop, { id: "b2", name: "Lamp Shop", industryId: "furniture" }]);
    await t.photo(); await t.text("Brass lamp"); await t.settle();
    expect(t.listings.draftFromChat).not.toHaveBeenCalled();
    expect(t.said.at(-1)).toContain("2. Lamp Shop");
    await t.text("2"); await t.settle();
    expect(t.listings.draftFromChat.mock.calls[0].slice(1, 3)).toEqual(["b2", "Brass lamp"]);
  });

  it("makes nothing from a greeting, a message without photos, or a property business", async () => {
    const t = setup([shop]);
    await t.text("Teak chair"); await t.photo(); await t.text("Hello"); await t.settle();
    expect(t.listings.draftFromChat).not.toHaveBeenCalled();
    const r = setup([{ id: "b3", name: "Realty", industryId: "real_estate_agency" }]);
    await r.photo(); await r.text("2 BHK flat"); await r.settle();
    expect(r.listings.draftFromChat).not.toHaveBeenCalled();
  });
});

describe("a buyer's WhatsApp", () => {
  it("answers a buyer without saving photos or drafting", async () => {
    const t = setup([], "buyer");
    await t.photo(); await t.text("Hello"); await t.settle();
    expect(t.media.storeOwn).not.toHaveBeenCalled();
    expect(t.listings.draftFromChat).not.toHaveBeenCalled();
    expect(t.people.take).toHaveBeenCalledTimes(2); // the team gets both
    expect(t.said).toHaveLength(1);                 // one thank-you, not one per message
    expect(t.said[0]).toContain("buyer account");
  });
});

describe("linking a WhatsApp number to an account", () => {
  function make(opts: { phoneTaken?: boolean; type?: string } = {}) {
    const redis = fakeRedis();
    const set = vi.fn();
    const rows = (cols: Record<string, unknown>) => ("phone" in cols ? [{ phone: null }] : opts.phoneTaken ? [{ id: "someone-else" }] : []);
    const read = { select: (cols: Record<string, unknown>) => { const q: any = { from: () => q, where: () => q, limit: async () => rows(cols) }; return q; } };
    const db = { update: () => ({ set: (v: unknown) => { set(v); return { where: () => ({ returning: async () => [{ name: "Asha", type: opts.type ?? "seller", isAdmin: false }] }) }; } }) };
    const svc = new MediaInboxService(read as never, {} as never, { redis, invalidate: async () => {} } as never, {} as never, db as never, {} as never);
    const said: string[] = [];
    Object.assign(svc, { number: async () => "+91 93551 35887", reply: async (_: string, t: string) => { said.push(t); } });
    const send = (body: string) => svc.receive({ messages: [{ id: body + said.length, from: "919999999999", type: "text", text: { body } }] });
    return { svc, set, said, send };
  }

  it("adds the sender's number to the account that asked for the code, once", async () => {
    const t = make();
    const { message, url } = await t.svc.linkCode("u1");
    expect(message).toMatch(/^LINK [A-F0-9]{12}$/);
    expect(url).toContain("wa.me/919355135887");
    await t.send(message.toLowerCase());
    expect(t.set).toHaveBeenCalledWith({ phone: "+919999999999" });
    expect(t.said.at(-1)).toContain("Asha");
    await t.send(message); // used up
    expect(t.set).toHaveBeenCalledTimes(1);
    expect(t.said.at(-1)).toContain("expired");
  });

  it("links a buyer too, without talking about listings", async () => {
    const t = make({ type: "buyer" });
    await t.send((await t.svc.linkCode("u1")).message);
    expect(t.set).toHaveBeenCalledWith({ phone: "+919999999999" });
    expect(t.said.at(-1)).toContain("sign in with it");
    expect(t.said.at(-1)).not.toContain("draft listing");
  });

  it("changes nothing for a made-up code or a number another account has", async () => {
    const t = make({ phoneTaken: true });
    await t.send("LINK 000000000000");
    const { message } = await t.svc.linkCode("u1");
    await t.send(message);
    expect(t.set).not.toHaveBeenCalled();
    expect(t.said.at(-1)).toContain("another Topsqill account");
  });
});

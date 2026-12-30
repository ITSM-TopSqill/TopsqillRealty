import { describe as group, it, expect } from "vitest";
import { describe } from "../src/integrations/whatsapp-inbox.service";
import { WhatsAppInboxController } from "../src/integrations/whatsapp-inbox.controller";
import { AdminGuard } from "../src/auth/jwt.guard";

group("WhatsApp inbox", () => {
  it("reads each kind of message", () => {
    expect(describe({ type: "text", text: { body: " Hi, price? " } })).toEqual({ kind: "text", body: "Hi, price?", mediaId: null });
    expect(describe({ type: "image", image: { id: "9", caption: "my flat" } })).toEqual({ kind: "image", body: "my flat", mediaId: "9" });
    expect(describe({ type: "document", document: { id: "8", filename: "plan.pdf" } })?.body).toBe("plan.pdf");
    expect(describe({ type: "audio", audio: { id: "7" } })).toEqual({ kind: "audio", body: null, mediaId: "7" });
    expect(describe({ type: "location", location: { latitude: 1, longitude: 2, name: "Home" } })?.body).toBe("Home · 1, 2");
    expect(describe({ type: "unsupported" })?.kind).toBe("other");
  });
  it("ignores reactions, system notices and empty text", () => {
    for (const m of [{ type: "reaction" }, { type: "system" }, { type: "text", text: { body: "  " } }]) expect(describe(m)).toBeNull();
  });
  it("is only for admins", () => {
    expect(Reflect.getMetadata("__guards__", WhatsAppInboxController)).toEqual([AdminGuard]);
  });
});

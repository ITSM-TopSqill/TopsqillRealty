import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("../src/common/env", () => ({ env: { WHATSAPP_TOKEN: "t", WHATSAPP_PHONE_NUMBER_ID: "1", WHATSAPP_LEAD_TEMPLATE: "new_enquiry", WHATSAPP_REPLY_TEMPLATE: "new_reply" } }));
import { sendWhatsappAlert, WHATSAPP_PER_DAY } from "../src/notifications/whatsapp-alert";
import { cleanPrefs } from "../src/notifications/alert-prefs";

const n = { id: "n1", user_id: "u1", kind: "lead", title: "New lead: Asha\nRao", target_id: "l1", name: "Ravi", phone: "+919999999999", status: "active", alert_prefs: { whatsapp: { lead: true } } };
const redis = (count = 1, fresh: string | null = "OK") => ({ set: async () => fresh, incr: async () => count, expire: async () => 1 }) as never;
const send = vi.fn(async () => new Response("{}"));

beforeEach(() => { send.mockClear(); vi.stubGlobal("fetch", send); });

describe("WhatsApp enquiry alerts", () => {
  it("sends the approved template to a member who asked for it", async () => {
    expect(await sendWhatsappAlert(n, redis())).toEqual({ sent: true });
    const body = JSON.parse((send.mock.calls[0] as unknown as [string, { body: string }])[1].body);
    expect(body.to).toBe("919999999999");
    expect(body.template.name).toBe("new_enquiry");
    expect(body.template.components[0].parameters.map((p: { text: string }) => p.text)).toEqual(["Ravi", "New lead: Asha Rao"]);
  });

  it("sends nothing unless switched on, for another kind, twice, or past the daily limit", async () => {
    await sendWhatsappAlert({ ...n, alert_prefs: {} }, redis());
    await sendWhatsappAlert({ ...n, phone: null }, redis());
    await sendWhatsappAlert({ ...n, kind: "message" }, redis());
    await sendWhatsappAlert(n, redis(1, null));
    await sendWhatsappAlert(n, redis(WHATSAPP_PER_DAY + 1));
    expect(send).not.toHaveBeenCalled();
  });

  it("tells a buyer about a business's reply or a chat message, only if they chose that", async () => {
    const reply = { ...n, kind: "match", target_type: "conversation", target_id: "c1", title: "Smile Dental can help with your requirement", alert_prefs: { whatsapp: { reply: true } } };
    expect(await sendWhatsappAlert(reply, redis())).toEqual({ sent: true });
    expect(await sendWhatsappAlert({ ...reply, kind: "message" }, redis())).toEqual({ sent: true });
    const body = JSON.parse((send.mock.calls[0] as unknown as [string, { body: string }])[1].body);
    expect(body.template.name).toBe("new_reply");
    send.mockClear();
    await sendWhatsappAlert({ ...reply, target_type: "listing" }, redis());                    // an automatic match
    await sendWhatsappAlert({ ...reply, kind: "message", target_type: "whatsapp_inbox" }, redis()); // the admins' inbox
    await sendWhatsappAlert({ ...reply, alert_prefs: { whatsapp: { lead: true } } }, redis());
    await sendWhatsappAlert({ ...n, alert_prefs: { whatsapp: { reply: true } } } as never, redis());
    expect(send).not.toHaveBeenCalled();
  });

  it("keeps the WhatsApp choice with the other settings, off unless set", () => {
    expect(cleanPrefs({}).whatsapp).toBeUndefined();
    expect(cleanPrefs({ whatsapp: { lead: true, message: true } }).whatsapp).toEqual({ lead: true });
    expect(cleanPrefs({ whatsapp: { reply: true, lead: false } }).whatsapp).toEqual({ lead: false, reply: true });
    expect(cleanPrefs({ whatsapp: { lead: "yes" } }).whatsapp).toBeUndefined();
  });
});

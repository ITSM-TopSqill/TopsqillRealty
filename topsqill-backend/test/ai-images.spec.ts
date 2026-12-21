import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/common/env", () => ({ env: { CLOUDFLARE_ACCOUNT_ID: "acc123", CLOUDFLARE_AI_TOKEN: "tok" } }));
import { AI_IMAGES_PER_DAY, countImages, generateImage, imagesLeft, rulePrompts } from "../src/business/ai-images";

afterEach(() => vi.unstubAllGlobals());

describe("AI images", () => {
  it("calls FLUX schnell on the account and returns the image", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ success: true, result: { image: "QUJD" } }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    expect(await generateImage("a bakery")).toBe("QUJD");
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.cloudflare.com/client/v4/accounts/acc123/ai/run/@cf/black-forest-labs/flux-1-schnell");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer tok");
    expect(JSON.parse(String(init.body))).toEqual({ prompt: "a bakery", steps: 4 });
  });

  it("explains a refused token and a used-up allowance", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ success: false, errors: [{ message: "Authentication error" }] }), { status: 403 })));
    await expect(generateImage("x")).rejects.toThrow("refused the token");
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ success: false, errors: [{ message: "daily free allocation of neurons exceeded" }] }), { status: 400 })));
    await expect(generateImage("x")).rejects.toThrow("allowance is used up");
  });

  it("counts images per member per day", () => {
    expect(imagesLeft("u1")).toBe(AI_IMAGES_PER_DAY);
    countImages("u1", 3);
    expect(imagesLeft("u1")).toBe(AI_IMAGES_PER_DAY - 3);
    expect(imagesLeft("u2")).toBe(AI_IMAGES_PER_DAY);
  });

  it("rule prompts never ask for text or logos", () => {
    for (const p of rulePrompts("Sharma Bakery", 3)) expect(p).toMatch(/No text, no logos/);
  });
});

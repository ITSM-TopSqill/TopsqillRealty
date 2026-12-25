import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/common/env", () => ({ env: { CLOUDFLARE_ACCOUNT_ID: "acc123", CLOUDFLARE_AI_TOKEN: "tok" } }));
import { AI_IMAGES_PER_DAY, findPhone, pictureOnly, NO_WRITING, countImages, editImage, editSize, generateImage, imagesLeft, rulePrompts } from "../src/business/ai-images";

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
    for (const p of rulePrompts("Sharma Bakery", 3)) expect(p).toContain("no text");
  });

  it("sends a photo to FLUX.2 klein as multipart for image-to-image", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ success: true, result: { image: "RU5I" } }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    expect(await editImage("enhance it", Buffer.from("jpegbytes"), "image/jpeg", 1024, 768)).toBe("RU5I");
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain("/ai/run/@cf/black-forest-labs/flux-2-klein-9b");
    const form = init.body as FormData;
    expect(form.get("prompt")).toBe("enhance it");
    expect(form.get("width")).toBe("1024");
    expect(form.get("height")).toBe("768");
    expect(form.get("input_image_0")).toBeInstanceOf(Blob);
  });

  it("keeps the photo's shape, at most 1024 px, on a 16 px grid", () => {
    expect(editSize(4000, 3000)).toEqual({ width: 1024, height: 768 });
    expect(editSize(600, 900)).toEqual({ width: 608, height: 896 });
  });
});

describe("pictures never carry writing", () => {
  const ask = "Create a creative, if anyone wants to sell a high rise flat in Noida and Gurgaon, please contact us on below number +919217063216";
  it("keeps the number exactly as typed, and out of the picture prompt", () => {
    expect(findPhone(ask)).toBe("+919217063216");
    const prompt = pictureOnly(ask);
    expect(prompt).not.toMatch(/\d{5}|contact|number \+/i);
    expect(prompt).toContain("high rise flat in Noida and Gurgaon");
    expect(prompt.endsWith(NO_WRITING)).toBe(true);
  });
});

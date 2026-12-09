import { describe, it, expect } from "vitest";
import { cleanReview, orientationOf, mediaPerformance, mediaAdvice } from "../src/growth-autopilot/media-check";
import { pickAdMedia } from "../src/growth-autopilot/plan";

describe("the AI's check of a photo/video", () => {
  it("keeps only a real answer, with a verdict and the shape", () => {
    const r = cleanReview({ score: 8.4, reason: "Bright exterior, strong cover", shows: "exterior", issues: ["dark", "made_up"] }, { width: 1080, height: 1350 });
    expect(r).toEqual({ score: 8, verdict: "great", reason: "Bright exterior, strong cover", shows: "exterior", issues: ["dark"], orientation: "upright" });
    expect(cleanReview({ score: 0 }, {})).toBeNull();
    expect(cleanReview({ score: "x" }, {})).toBeNull();
    expect(cleanReview({ score: 3, shows: "spaceship" }, {})?.verdict).toBe("unusable");
    expect(cleanReview({ score: 3, shows: "spaceship" }, {})?.shows).toBe("other");
  });
  it("names the shape", () => {
    expect(orientationOf(1920, 1080)).toBe("wide");
    expect(orientationOf(1080, 1080)).toBe("square");
    expect(orientationOf(null, 10)).toBeNull();
  });
});

describe("learning from past ads", () => {
  it("credits visuals from cheaper campaigns, marks down ones that brought nothing", () => {
    const p = mediaPerformance([
      { mediaIds: ["a"], spendInr: 1000, leads: 4 },    // ₹250 a lead
      { mediaIds: ["b"], spendInr: 2000, leads: 2 },    // ₹1,000 a lead (much dearer)
      { mediaIds: ["c"], spendInr: 1500, leads: 0 },    // nothing
      { mediaIds: ["d"], spendInr: 100, leads: 0 },     // too little to tell
    ]);
    expect(p.a).toBe(1);
    expect(p.b).toBe(-0.5);
    expect(p.c).toBe(-1);
    expect(p.d).toBeUndefined();
  });
});

describe("picking with ratings", () => {
  const img = (id: string) => ({ id, kind: "image" });
  it("prefers better-rated ones and leaves out unusable ones", () => {
    const r = pickAdMedia({ gallery: [img("a"), img("b"), img("c")], previous: [], uses: {}, rating: { a: { score: 4, unusable: false }, b: { score: 9, unusable: false }, c: { score: 2, unusable: true } } });
    expect(r).toEqual(["b", "a"]);
  });
  it("still uses an unusable one when it's all there is", () => {
    expect(pickAdMedia({ gallery: [img("a")], previous: [], uses: {}, rating: { a: { score: 2, unusable: true } } })).toEqual(["a"]);
  });
});

describe("advice", () => {
  it("asks for what's missing", () => {
    const rev = (shows: string, orientation: string) => ({ score: 7, verdict: "good", reason: "", shows, issues: [], orientation }) as never;
    const a = mediaAdvice([{ kind: "video", review: rev("interior", "wide") }, { kind: "video", review: rev("interior", "wide") }]);
    expect(a.join(" ")).toMatch(/photos/);
    expect(a.join(" ")).toMatch(/outside shot/);
  });
});

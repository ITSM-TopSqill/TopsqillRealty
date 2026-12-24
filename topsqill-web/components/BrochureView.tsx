import { imageUrl } from "@/lib/format";
import { addressLine } from "@/lib/address";
import type { Media } from "@/lib/types";

export type BrochureData = {
  headline: string; tagline: string; about: string; highlights: string[];
  vision?: string; approach?: { title: string; text: string }[]; capabilities?: string[];
  offerings: { title: string; text: string; listingId?: string }[];
  whyUs: { title: string; text: string }[];
  cta: { title: string; text: string };
  theme: "brand" | "midnight" | "light"; published: boolean; source: "claude" | "rules"; generatedAt: string; updatedAt: string;
};

export type BrochureBiz = {
  id: string; name: string; industryLabel: string; city: string | null; address: string | null;
  website: string | null; foundedYear: number | null; media: Media[];
};

export type BrochureListingCard = { id: string; name: string; summary?: string; cover?: Media | null };

/**
 * A business's brochure as a one-page landing page: hero on its cover photo,
 * highlights, about, offerings (with their listings' photos), a photo strip,
 * why choose us and a call to action. Prints as a clean PDF (see .bro print
 * rules in globals.css). Used on the public landing page and as the owner's
 * live preview.
 */
export function BrochureView({ b, biz, listings, enquireHref }: { b: BrochureData; biz: BrochureBiz; listings: BrochureListingCard[]; enquireHref: string }) {
  const photos = biz.media.filter((m) => m.kind === "image");
  const cover = imageUrl(photos[0], "large");
  const byId = new Map(listings.map((l) => [l.id, l]));
  // Offerings without their own listing borrow gallery photos, in order, skipping the cover
  // and the photo beside About, so no photo shows twice.
  let spare = b.about && photos[1] ? 2 : 1;
  const offerImg = (o: BrochureData["offerings"][number]) => {
    const own = o.listingId ? imageUrl(byId.get(o.listingId)?.cover, "card") : null;
    if (own) return own;
    const m = photos[spare] ?? null; if (m) spare++;
    return imageUrl(m, "card");
  };
  const strip = photos.slice(1, 7);
  const place = addressLine(biz.address, biz.city);
  const host = biz.website ? biz.website.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "") : null;

  return (
    <article className={`bro bro-${b.theme}`}>
      <header className="bro-hero" style={cover ? { backgroundImage: `linear-gradient(180deg,rgba(14,11,34,.25),rgba(14,11,34,.85)),url(${cover})` } : undefined}>
        <div className="bro-hero-in">
          <span className="bro-kicker">{biz.industryLabel}{biz.city ? ` · ${biz.city}` : ""}</span>
          <h1>{b.headline || biz.name}</h1>
          {b.tagline ? <p className="bro-tag">{b.tagline}</p> : null}
          <div className="bro-hero-foot">
            <b>{biz.name}</b>
            <a href={enquireHref} className="bro-btn no-print">{b.cta.title || "Get in touch"} →</a>
          </div>
        </div>
      </header>

      {b.highlights.length ? (
        <ul className="bro-high">{b.highlights.map((h) => <li key={h}><span>✦</span>{h}</li>)}</ul>
      ) : null}

      {b.about ? (
        <section className="bro-sec bro-about">
          <div>
            <h2>About {biz.name}</h2>
            {b.about.split(/\n+/).map((p, i) => <p key={i}>{p}</p>)}
          </div>
          {photos[1] ? <img src={imageUrl(photos[1], "card")!} alt="" /> : null}
        </section>
      ) : null}

      {b.vision ? (
        <section className="bro-vision">
          <span className="bro-kick2">Our vision</span>
          <p>{b.vision}</p>
        </section>
      ) : null}

      {b.capabilities?.length ? (
        <section className="bro-sec">
          <h2>Capabilities</h2>
          <ul className="bro-caps">{b.capabilities.map((c) => <li key={c}><span>✓</span>{c}</li>)}</ul>
        </section>
      ) : null}

      {b.offerings.length ? (
        <section className="bro-sec">
          <h2>What we offer</h2>
          <div className="bro-offers">
            {b.offerings.map((o, i) => {
              const img = offerImg(o);
              const inner = (
                <>
                  {img ? <img src={img} alt="" /> : <div className="bro-offer-ph">{o.title.slice(0, 1)}</div>}
                  <div className="bro-offer-t"><b>{o.title}</b>{o.text ? <span>{o.text}</span> : null}</div>
                </>
              );
              return o.listingId
                ? <a key={i} className="bro-offer" href={`/business-listings/${o.listingId}`}>{inner}</a>
                : <div key={i} className="bro-offer">{inner}</div>;
            })}
          </div>
        </section>
      ) : null}

      {b.approach?.length ? (
        <section className="bro-sec">
          <h2>Our approach</h2>
          <ol className="bro-steps">
            {b.approach.map((a, i) => <li key={i}><span className="bro-step-n">{i + 1}</span><b>{a.title}</b><p>{a.text}</p></li>)}
          </ol>
        </section>
      ) : null}

      {strip.length >= 3 ? (
        <section className="bro-sec">
          <h2>Gallery</h2>
          <div className="bro-strip">{strip.map((m) => <img key={m.id} src={imageUrl(m, "card")!} alt="" />)}</div>
        </section>
      ) : null}

      {b.whyUs.length ? (
        <section className="bro-sec">
          <h2>Why choose us</h2>
          <div className="bro-why">
            {b.whyUs.map((w, i) => <div key={i}><span className="bro-num">{String(i + 1).padStart(2, "0")}</span><b>{w.title}</b><p>{w.text}</p></div>)}
          </div>
        </section>
      ) : null}

      <footer className="bro-cta">
        <div>
          <h2>{b.cta.title || "Get in touch"}</h2>
          {b.cta.text ? <p>{b.cta.text}</p> : null}
          <div className="bro-contact">
            {place ? <span>📍 {place}</span> : null}
            {host ? <span>🔗 {host}</span> : null}
            {biz.foundedYear ? <span>Since {biz.foundedYear}</span> : null}
            <span className="print-only">topsqill.tech/business/{biz.id}</span>
          </div>
        </div>
        <a href={enquireHref} className="bro-btn no-print">Send an enquiry →</a>
      </footer>
    </article>
  );
}

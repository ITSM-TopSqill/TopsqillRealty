/**
 * Reads a business's own website for "Fill with AI": the home page plus a few
 * about / products / contact pages, giving their text, photos and social links.
 * Only public pages are fetched (safeFetch blocks private addresses), a site
 * that refuses us is left alone, and nothing is saved.
 */
import { readPage, decode, type PageImage } from "../ai/page-reader";
import { safeFetch, cleanUrl } from "../common/safe-fetch";

export type Website = { url: string; title: string; description: string; text: string; images: PageImage[]; socialLinks: string[] };

/** The first web address in what the member typed: with http(s), www, or a bare domain. Email addresses don't count. */
export function findWebsite(input: string): string | null {
  const m = input.match(/(?<![@\w.-])(?:https?:\/\/[^\s<>"']+|(?:www\.)?[a-z0-9][a-z0-9-]*(?:\.[a-z0-9-]+)*\.(?:com|in|co|net|org|io|ai|shop|store|biz|info|tech|app|online|site)(?![a-z0-9-])(?:\/[^\s<>"']*)?)/i);
  if (!m) return null;
  const raw = m[0].replace(/[.,;:!?)\]]+$/, "");
  return /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
}

const WORTH_READING = /(about|company|who-we-are|contact|location|office|branch|store|outlet|product|service|menu|catalog|collection|gallery|work|portfolio)/i;
const SOCIAL = /^https?:\/\/(?:[\w-]+\.)?(instagram\.com|facebook\.com|linkedin\.com|youtube\.com|x\.com|twitter\.com)\/(?!sharer|share|intent|embed|watch|tr\b|plugins)[^?#\s]{2,}/i;
const MORE_PAGES = 3;

function linksOf(html: string, base: string): string[] {
  return [...html.matchAll(/<a\b[^>]*?\shref=["']([^"'#]+)["']/gi)].flatMap((m) => {
    try { return [new URL(decode(m[1].trim()), base).toString()]; } catch { return []; }
  });
}

/** Other pages on the same site that are likely to say what the business is, sells and where. */
export function pagesToRead(html: string, pageUrl: string): string[] {
  const host = new URL(pageUrl).hostname.replace(/^www\./, "");
  const home = pageUrl.replace(/\/+$/, "");
  // Where-we-are pages first: they list the branches.
  const where = (l: string) => (/(contact|location|office|branch|store|outlet)/i.test(new URL(l).pathname) ? 0 : 1);
  return [...new Set(linksOf(html, pageUrl))].filter((l) => {
    const u = new URL(l);
    return u.hostname.replace(/^www\./, "") === host && l.replace(/\/+$/, "") !== home
      && WORTH_READING.test(u.pathname) && !/\.(pdf|jpe?g|png|webp|zip|docx?)$/i.test(u.pathname);
  }).sort((a, b) => where(a) - where(b)).slice(0, MORE_PAGES);
}

/** The file name without what sites add when they make other sizes of the same picture. */
function pictureName(url: string) {
  const path = new URL(url).pathname;
  let name = decodeURIComponent(path.slice(path.lastIndexOf("/") + 1)).toLowerCase();
  name = name.replace(/(\.(jpe?g|png|webp|avif))+$/, "").replace(/(-scaled|-\d{2,4}x\d{2,4}|_\d{1,2}|@\dx)+$/, "");
  // Addresses like /image?id=4 name the picture in the query, not the path.
  return name.length > 4 ? name : url;
}

/** One of each picture, preferring the plain original to a resized copy. */
export function uniquePictures(images: PageImage[]): PageImage[] {
  const byName = new Map<string, PageImage>();
  for (const i of images) {
    const name = pictureName(i.url);
    const have = byName.get(name);
    if (!have || (have.url.includes("/styles/") && !i.url.includes("/styles/"))) byName.set(name, i);
  }
  return [...byName.values()];
}

async function page(url: string) {
  const res = await safeFetch(url, { maxBytes: 3_000_000, timeoutMs: 12_000 });
  if (!res.contentType.includes("html")) throw new Error("That link isn't a web page.");
  const html = res.body.toString("utf8");
  return { html, url: res.url, read: readPage(html, res.url) };
}

const PLACES = /(locations?|offices?|branch(es)?|our-stores?|store-locator|find-us|our-presence)(\/|$|\.)/i;

/**
 * Office and branch pages linked from pages already read, Indian ones first. Big sites keep the
 * street addresses a click or two further on than the contact page.
 */
export function placePages(pages: { html: string; url: string }[], read: Set<string>): string[] {
  const host = new URL(pages[0].url).hostname.replace(/^www\./, "");
  const found = new Set<string>();
  for (const p of pages) for (const l of linksOf(p.html, p.url)) {
    const u = new URL(l);
    if (u.hostname.replace(/^www\./, "") === host && PLACES.test(u.pathname) && !read.has(l)) found.add(l);
  }
  const indian = (l: string) => (/india|country=in\b|\/in\//i.test(l) ? 0 : 1);
  return [...found].sort((a, b) => indian(a) - indian(b));
}

/** The lines around every Indian pincode: the addresses, however long the page around them is. */
export function addressBlocks(text: string): string {
  const lines = text.split("\n");
  const keep = new Set<number>();
  lines.forEach((l, i) => {
    if (!/(?<![\d+\-.])(?<!\d\s)[1-9]\d{2}\s?\d{3}(?![\d\-])(?!\s\d)/.test(l) || l.length > 250) return;
    for (let j = Math.max(0, i - 6); j <= Math.min(lines.length - 1, i + 1); j++) keep.add(j);
  });
  // Phone and fax lines only take up room.
  return [...keep].sort((a, b) => a - b).map((i) => lines[i]).filter((l) => !/^\+?[\d\s()-]{8,}$|(telephone|fax) number/i.test(l)).join("\n");
}

export async function readWebsite(input: string): Promise<Website> {
  const home = await page(cleanUrl(input));
  const more = (await Promise.allSettled(pagesToRead(home.html, home.url).map(page)))
    .flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
  const all = [home, ...more];
  const read = new Set(all.map((p) => p.url));
  // Up to two more steps towards the addresses: locations page, then the Indian one linked from it.
  for (let step = 0; step < 2; step++) {
    const next = placePages(all, read)[0];
    if (!next) break;
    read.add(next);
    const p = await page(next).catch(() => null);
    if (p) { read.add(p.url); all.push(p); }
  }
  const addresses = [...new Set(all.map((p) => addressBlocks(p.read.text)).filter(Boolean))].join("\n").slice(0, 7000);
  const social = new Map<string, string>();
  for (const p of all) for (const l of linksOf(p.html, p.url)) {
    const m = l.match(SOCIAL);
    const site = m?.[1].toLowerCase();
    if (m && site && !social.has(site)) social.set(site, m[0]);
  }
  return {
    url: home.url, title: home.read.title, description: home.read.description,
    // Addresses first, then a share of every page, so a long home page can't crowd out the rest.
    text: [addresses && `Addresses on the site:\n${addresses}`, ...all.map((p, n) => p.read.text.slice(0, n ? 2500 : 6000))].filter(Boolean).join("\n\n"),
    images: uniquePictures(all.flatMap((p) => p.read.images)).slice(0, 24), socialLinks: [...social.values()].slice(0, 5),
  };
}

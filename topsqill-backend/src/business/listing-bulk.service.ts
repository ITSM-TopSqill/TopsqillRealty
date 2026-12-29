import { Injectable, Inject, NotFoundException, BadRequestException } from "@nestjs/common";
import { and, eq } from "drizzle-orm";
import { DB, DB_READ, type Database } from "../db/db.module";
import { businesses, businessListings } from "../db/schema";
import { newId } from "../common/ids";
import { ClaudeService } from "../ai/claude.service";
import { withVideo, videoDuration, audioTrack, videoFrames, transcribe, speechConfigured } from "./video-import";
import { FIELD_GROUP_SCHEMAS, fieldGroupForIndustry, type FieldDef, type FieldGroup } from "./listing-fields";

export type ImportKind = "csv" | "excel" | "pdf";
export type ImportItem = { name: string; description: string; fields: Record<string, unknown> };
export type PreviewRow = ImportItem & { row: number; issues: string[]; duplicate?: boolean };

/** The file is sent as base64 inside a JSON body, so keep it under the body limit. */
const MAX_BYTES = 1_200_000;
const MAX_ROWS = 300;
const MAX_PDF_CHARS = 30_000;
const MAX_VIDEO_BYTES = 15 * 1024 * 1024;
const MAX_VIDEO_SECONDS = 300;
const MAX_COMBINED_VIDEO_BYTES = 10 * 1024 * 1024;
const MAX_COMBINED_PHOTOS = 4;
const MAX_PHOTO_BYTES = 2 * 1024 * 1024;

/** Lower-case, letters and digits only, so "Price (INR)" matches "price_inr" and "PRICE INR". */
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

/** Parses CSV text into rows of cells. Handles quoted cells, commas and new lines inside quotes. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = "", q = false;
  const t = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) {
      if (c === '"' && t[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && t[i + 1] === "\n") i++;
      row.push(cell); cell = "";
      if (row.some((v) => v.trim())) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some((v) => v.trim())) rows.push(row);
  return rows;
}

function toNumber(raw: string): number | null {
  const n = Number(raw.replace(/[₹,\s]/g, "").replace(/^rs\.?/i, ""));
  return raw.trim() && Number.isFinite(n) ? n : null;
}

/** Turns one spreadsheet/PDF row (header -> cell text) into a listing draft, and says what still needs fixing. */
export function mapRow(group: FieldGroup, cells: Record<string, string>): { item: ImportItem; issues: string[] } {
  const byKey = new Map<string, string>();
  for (const [h, v] of Object.entries(cells)) byKey.set(norm(h), (v ?? "").toString().trim());
  const pick = (...names: string[]) => { for (const n of names) { const v = byKey.get(norm(n)); if (v) return v; } return ""; };

  const schema: FieldDef[] = FIELD_GROUP_SCHEMAS[group];
  const issues: string[] = [];
  const fields: Record<string, unknown> = {};
  for (const f of schema) {
    const raw = pick(f.key, f.label.replace(/\(.*?\)/g, "").trim());
    if (!raw) { if (f.required && f.key !== "priceType") issues.push(`${f.label} is missing`); continue; }
    if (f.type === "number") {
      const n = toNumber(raw);
      if (n === null) issues.push(`${f.label} is not a number ("${raw}")`); else fields[f.key] = n;
    } else if (f.type === "select" && f.options?.length) {
      const hit = f.options.find((o) => norm(o) === norm(raw) || norm(o.replace(/_/g, " ")) === norm(raw));
      if (!hit) issues.push(`${f.label} "${raw}" is not one of: ${f.options.join(", ")}`); else fields[f.key] = hit;
    } else fields[f.key] = raw.slice(0, 2000);
  }
  // A "Pricing" choice (fixed, starting from, quote on request) is required but spreadsheets rarely have it.
  // A row with a price is a fixed price; a row without one is a quote, and the preview shows the choice made.
  if (schema.some((f) => f.key === "priceType") && !fields.priceType) {
    fields.priceType = fields.priceInr !== undefined ? "fixed" : "quote_on_request";
  }
  // A fixed or starting-from price needs an amount.
  if ((fields.priceType === "fixed" || fields.priceType === "starting_from") && fields.priceInr === undefined && !issues.some((i) => /Price .*not a number/.test(i))) {
    issues.push("A price is needed for fixed or starting-from pricing");
  }
  const name = pick("name", "title", "product name", "product", "service name", "listing name", "item").slice(0, 160);
  if (!name) issues.push("Name is missing");
  const description = pick("description", "details", "about", "summary").slice(0, 2000);
  return { item: { name, description, fields }, issues };
}

@Injectable()
export class BusinessListingBulkService {
  constructor(@Inject(DB) private readonly db: Database, @Inject(DB_READ) private readonly read: Database, private readonly claude: ClaudeService) {}

  private async myBusiness(userId: string, businessId: string) {
    const [biz] = await this.read.select().from(businesses).where(and(eq(businesses.id, businessId), eq(businesses.ownerId, userId))).limit(1);
    if (!biz) throw new NotFoundException("That business profile could not be found.");
    return biz;
  }

  /** Names of listings this business already has, lower-cased, so a re-import doesn't copy them again. */
  private async existingNames(businessId: string) {
    const rows = await this.read.select({ name: businessListings.name }).from(businessListings).where(eq(businessListings.businessId, businessId));
    return new Set(rows.map((r) => r.name.trim().toLowerCase()));
  }

  /** Reads the file and shows what would be created. Saves nothing. */
  async preview(userId: string, businessId: string, kind: ImportKind, data: string) {
    const biz = await this.myBusiness(userId, businessId);
    const group = fieldGroupForIndustry(biz.industryId);
    const bytes = Buffer.from(data, "base64");
    if (!bytes.length) throw new BadRequestException("The file is empty.");
    if (bytes.length > MAX_BYTES) throw new BadRequestException("That file is larger than 1 MB. Split it into smaller files, or remove images from it.");

    let rows: PreviewRow[] = [];
    if (kind === "csv" || kind === "excel") {
      let table: string[][];
      if (kind === "csv") table = parseCsv(bytes.toString("utf8"));
      else {
        const { default: readXlsxFile } = await import("read-excel-file/node");
        try {
          table = (await readXlsxFile(bytes)) as unknown as string[][];
        } catch {
          throw new BadRequestException("We couldn't read this Excel file. Open it in Excel or Google Sheets, save it again as .xlsx, or export it as CSV and upload that.");
        }
        table = table.map((r) => r.map((c) => (c == null ? "" : String(c))));
      }
      if (table.length < 2) throw new BadRequestException("The file needs a header row and at least one listing row.");
      const headers = table[0].map((h) => h.trim());
      rows = table.slice(1, MAX_ROWS + 1).map((cells, i) => {
        const obj: Record<string, string> = {};
        headers.forEach((h, j) => { if (h) obj[h] = cells[j] ?? ""; });
        const { item, issues } = mapRow(group, obj);
        return { row: i + 2, ...item, issues };
      });
    } else {
      const { extractText, getDocumentProxy } = await import("unpdf");
      const pdf = await getDocumentProxy(new Uint8Array(bytes));
      const { text } = await extractText(pdf, { mergePages: true });
      const body = String(text ?? "").slice(0, MAX_PDF_CHARS);
      if (body.trim().length < 20) throw new BadRequestException("No readable text in this PDF. A scanned PDF needs to be typed or exported as text first.");
      const labels = FIELD_GROUP_SCHEMAS[group].map((f) => `"${f.key}" (${f.label}${f.options ? `; one of ${f.options.join(", ")}` : ""})`).join("; ");
      const prompt = `Extract every product or service listed in this catalogue text. Return JSON {"items":[{"name":string,"description":string,"fields":{...}}]}. Fields use these keys: ${labels}. Use only what the text says; leave a field out if it is not stated. Prices are plain numbers in INR. Do not invent anything.\n\nTEXT:\n${body}`;
      const { data: out } = await this.claude.json<{ items: { name?: string; description?: string; fields?: Record<string, unknown> }[] }>(
        prompt, () => ({ items: [] }), { userId, feature: "business-listing-import", maxTokens: 4000 });
      rows = (out.items ?? []).slice(0, MAX_ROWS).map((it, i) => {
        const cells: Record<string, string> = { name: String(it.name ?? ""), description: String(it.description ?? "") };
        for (const [k, v] of Object.entries(it.fields ?? {})) cells[k] = v == null ? "" : String(v);
        const { item, issues } = mapRow(group, cells);
        return { row: i + 1, ...item, issues };
      });
      if (!rows.length) throw new BadRequestException("No listings could be found in this PDF. Try a CSV or Excel file instead.");
    }
    if (!rows.length) throw new BadRequestException("No listing rows were found in this file.");
    const existing = await this.existingNames(biz.id);
    rows = rows.map((r) => ({ ...r, duplicate: !!r.name && existing.has(r.name.trim().toLowerCase()) }));
    const fresh = rows.filter((r) => !r.duplicate);
    return {
      group, total: rows.length, duplicates: rows.length - fresh.length,
      ready: fresh.filter((r) => !r.issues.length).length, rows, limitedTo: MAX_ROWS,
    };
  }

  /** Speech and frames from one video: the words spoken, and four pictures spread across it. */
  private async readVideo(bytes: Buffer): Promise<{ transcript: string; frames: Buffer[]; speechNote: string }> {
    let transcript = "";
    let speechNote = "";
    let frames: Buffer[];
    try {
      const read = await withVideo(bytes, async (w) => {
        const seconds = await videoDuration(w.input);
        if (seconds > MAX_VIDEO_SECONDS) throw new BadRequestException("That video is longer than 5 minutes. Trim it to the products you want listed.");
        const sound = await audioTrack(w.input, w.dir);
        let words = "";
        if (sound) {
          try { words = await transcribe(sound); } catch { speechNote = "The speech could not be read, so the listings use the pictures only."; }
        }
        return { words, frames: await videoFrames(w.input, w.dir, seconds, 4) };
      });
      transcript = read.words;
      frames = read.frames;
    } catch (e) {
      if (e instanceof BadRequestException) throw e;
      throw new BadRequestException("We couldn't read this video. Use an MP4 or MOV file under 5 minutes.");
    }
    return { transcript, frames, speechNote };
  }

  /** Drafts listings from pictures and spoken words together, with the AI. Nothing is saved here. */
  private async draftFromMedia(userId: string, biz: typeof businesses.$inferSelect, src: { transcript: string; pictures: Buffer[] }, note: string) {
    const group = fieldGroupForIndustry(biz.industryId);
    const labels = FIELD_GROUP_SCHEMAS[group].map((f) => `"${f.key}" (${f.label}${f.options ? `; one of ${f.options.join(", ")}` : ""})`).join("; ");
    const prompt = `Sources for a business's listings: the pictures below (photos the business provided, and/or frames from its video), and the words spoken in its video (a transcript, which may be imperfect; it may be empty). List every distinct product or service that the sources clearly show or name. Use the transcript for names and prices, and the pictures for what they look like and any price tag or label they show. Never invent a price: if no source says it, leave it out. Descriptions are for buyers: describe the product or service only, and never mention the video, the frames, the pictures, a test pattern, or the transcript. Return JSON {"items":[{"name":string,"description":string,"fields":{...}}]}. Fields use these keys: ${labels}.\n\nTRANSCRIPT:\n${src.transcript.slice(0, MAX_PDF_CHARS) || "(none)"}`;
    const images = src.pictures.map((f) => ({ base64: f.toString("base64"), mediaType: "image/jpeg" as const }));
    const { data: out } = await this.claude.json<{ items: { name?: string; description?: string; fields?: Record<string, unknown> }[] }>(
      prompt, () => ({ items: [] }), { userId, feature: "business-listing-import", maxTokens: 4000, images });
    const rows: PreviewRow[] = (out.items ?? []).slice(0, MAX_ROWS).map((it, i) => {
      const cells: Record<string, string> = { name: String(it.name ?? ""), description: String(it.description ?? "") };
      for (const [k, v] of Object.entries(it.fields ?? {})) cells[k] = v == null ? "" : String(v);
      const { item, issues } = mapRow(group, cells);
      return { row: i + 1, ...item, issues };
    });
    if (!rows.length) {
      throw new BadRequestException(note.includes("could not be read")
        ? `No listings could be found. ${note} Try again, or upload a CSV or PDF instead.`
        : "No listings could be found. Try clearer pictures, or a video that names the products.");
    }
    const existing = await this.existingNames(biz.id);
    const marked = rows.map((r) => ({ ...r, duplicate: !!r.name && existing.has(r.name.trim().toLowerCase()) }));
    const fresh = marked.filter((r) => !r.duplicate);
    return {
      group, total: marked.length, duplicates: marked.length - fresh.length,
      ready: fresh.filter((r) => !r.issues.length).length, rows: marked, limitedTo: MAX_ROWS, note,
    };
  }

  /** A short video the member made: its speech and four still frames become draft listings. */
  async previewVideo(userId: string, businessId: string, data: string) {
    const biz = await this.myBusiness(userId, businessId);
    if (!speechConfigured()) throw new BadRequestException("Video import is not switched on yet. Ask us to set up the speech service.");
    const bytes = Buffer.from(data, "base64");
    if (!bytes.length) throw new BadRequestException("The video is empty.");
    if (bytes.length > MAX_VIDEO_BYTES) throw new BadRequestException("That video is larger than 15 MB. Trim it, or export it at a lower quality.");
    const v = await this.readVideo(bytes);
    const note = [`Read ${v.frames.length} frames${v.transcript ? ` and ${v.transcript.split(/\s+/).length} words of speech` : " (no speech found)"}.`, v.speechNote].filter(Boolean).join(" ");
    return this.draftFromMedia(userId, biz, { transcript: v.transcript, pictures: v.frames }, note);
  }

  /**
   * A video and photos together: the photos are shown to the AI as they are, the video adds its speech
   * and frames, and the listings draw on both. Photos are resized here before they go to the AI.
   */
  async previewCombined(userId: string, businessId: string, input: { video?: string; videoBytes?: Buffer; photos: string[] }) {
    const biz = await this.myBusiness(userId, businessId);
    const photos = input.photos ?? [];
    const hasVideo = !!input.videoBytes || !!input.video;
    if (!photos.length && !hasVideo) throw new BadRequestException("Add a video, photos, or both.");
    if (photos.length > MAX_COMBINED_PHOTOS) throw new BadRequestException(`Add at most ${MAX_COMBINED_PHOTOS} photos.`);
    const sharp = (await import("sharp")).default;
    const pictures: Buffer[] = [];
    for (const data of photos) {
      const raw = Buffer.from(data, "base64");
      if (!raw.length) continue;
      if (raw.length > MAX_PHOTO_BYTES) throw new BadRequestException("One of the photos is larger than 2 MB. Use a smaller photo, or pick it again.");
      try {
        pictures.push(await sharp(raw).rotate().resize({ width: 1280, height: 1280, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 82 }).toBuffer());
      } catch {
        throw new BadRequestException("One of the photos could not be read. Use JPG, PNG or WebP.");
      }
    }
    const photoCount = pictures.length;
    let transcript = "";
    let videoPart = "";
    let speechNote = "";
    if (hasVideo) {
      if (!speechConfigured()) throw new BadRequestException("Video import is not switched on yet. Ask us to set up the speech service.");
      const bytes = input.videoBytes ?? Buffer.from(input.video ?? "", "base64");
      if (bytes.length > MAX_COMBINED_VIDEO_BYTES) throw new BadRequestException("That video is larger than 10 MB. Trim it, or export it at a lower quality.");
      const v = await this.readVideo(bytes);
      transcript = v.transcript;
      pictures.push(...v.frames);
      videoPart = `the video: ${v.frames.length} frames${transcript ? ` and ${transcript.split(/\s+/).length} words of speech` : " (no speech found)"}`;
      speechNote = v.speechNote;
    }
    if (pictures.length === 0) throw new BadRequestException("Those photos could not be read. Use JPG, PNG or WebP.");
    const parts = [photoCount ? `${photoCount} photo${photoCount === 1 ? "" : "s"}` : "", videoPart].filter(Boolean);
    const note = [parts.length ? `Read ${parts.join(", and ")}.` : "", speechNote].filter(Boolean).join(" ");
    return this.draftFromMedia(userId, biz, { transcript, pictures }, note);
  }

  /**
   * One listing from a chat message: the member's own words, a few of the photos they sent, and those
   * files attached. Always a draft, for them to check before publishing.
   */
  async draftFromChat(userId: string, businessId: string, details: string, mediaIds: string[], pictures: Buffer[]) {
    const biz = await this.myBusiness(userId, businessId);
    const group = fieldGroupForIndustry(biz.industryId);
    const labels = FIELD_GROUP_SCHEMAS[group].map((f) => `"${f.key}" (${f.label}${f.options ? `; one of ${f.options.join(", ")}` : ""})`).join("; ");
    const words = details.trim().slice(0, 4000);
    const prompt = `A business sent photos and a short message to list ONE product or service it sells. Write that listing from the message and the photos. The message is the seller's own words (it may be informal, or Hindi typed in English letters); write the name and description in clear English for buyers. Never invent a price or a fact: leave out what neither the message nor a photo says. Never mention the message or the photos. Return JSON {"name":string,"description":string,"fields":{...}}. Fields use these keys: ${labels}.\n\nMESSAGE:\n${words || "(none: go by the photos)"}`;
    const images = pictures.map((f) => ({ base64: f.toString("base64"), mediaType: "image/jpeg" as const }));
    const { data: out } = await this.claude.json<{ name?: string; description?: string; fields?: Record<string, unknown> }>(
      prompt, () => ({}), { userId, feature: "business-listing-import", maxTokens: 1000, images });
    const cells: Record<string, string> = {
      name: String(out.name ?? "").trim() || words.split("\n")[0].slice(0, 80) || "New listing",
      description: String(out.description ?? "").trim() || words,
    };
    for (const [k, v] of Object.entries(out.fields ?? {})) cells[k] = v == null ? "" : String(v);
    const { item, issues } = mapRow(group, cells);
    const [row] = await this.db.insert(businessListings).values({
      id: newId(), businessId: biz.id, ownerId: userId, name: item.name.slice(0, 160), fieldGroup: group,
      fields: item.fields as never, description: item.description.slice(0, 2000) || null,
      mediaIds: mediaIds.slice(0, 10), status: "draft",
    }).returning({ id: businessListings.id, name: businessListings.name });
    return { ...row, issues };
  }

  /** Saves the rows the member kept, as drafts. Drafts are never public until a photo is added and they are published. */
  async commit(userId: string, businessId: string, items: unknown[]) {
    const biz = await this.myBusiness(userId, businessId);
    const group = fieldGroupForIndustry(biz.industryId);
    if (!Array.isArray(items) || !items.length) throw new BadRequestException("Nothing to save.");
    if (items.length > MAX_ROWS) throw new BadRequestException(`Save at most ${MAX_ROWS} listings at a time.`);
    const taken = await this.existingNames(biz.id);
    let skipped = 0;
    const kept = items.filter((raw) => {
      const n = String((raw as Partial<ImportItem>)?.name ?? "").trim().toLowerCase();
      if (!n || taken.has(n)) { skipped++; return false; }
      taken.add(n);
      return true;
    });
    if (!kept.length) return { created: 0, skipped, status: "draft" as const };
    const values = kept.map((raw, i) => {
      const it = (raw ?? {}) as Partial<ImportItem>;
      const name = String(it.name ?? "").trim().slice(0, 160);
      if (!name) throw new BadRequestException(`Row ${i + 1} has no name. Give it a name, or remove the row.`);
      const fields = it.fields && typeof it.fields === "object" ? it.fields : {};
      const schema = FIELD_GROUP_SCHEMAS[group];
      const clean: Record<string, unknown> = {};
      for (const f of schema) if (fields[f.key] !== undefined && fields[f.key] !== "") clean[f.key] = fields[f.key];
      return {
        id: newId(), businessId: biz.id, ownerId: userId, name, fieldGroup: group,
        fields: clean as never, description: String(it.description ?? "").trim().slice(0, 2000) || null,
        mediaIds: [] as string[], status: "draft",
      };
    });
    await this.db.insert(businessListings).values(values);
    return { created: values.length, skipped, status: "draft" as const };
  }
}

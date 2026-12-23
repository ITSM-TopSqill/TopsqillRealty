import { mkdir, readFile, readdir, rm, stat, writeFile } from "fs/promises";
import { randomBytes } from "crypto";
import { tmpdir } from "os";
import { join } from "path";
import { BadRequestException, NotFoundException } from "@nestjs/common";

/**
 * Videos come from the browser in pieces. The web proxy in front of the API rejects request bodies
 * over about 4.5 MB, so a 10 MB video is sent as chunks of 1.5 MB, each on its own request. The pieces
 * are kept on this server until the member finishes, then joined back together and read.
 */
export const CHUNK_BYTES = 1_572_864; // 1.5 MB
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const TTL_MS = 60 * 60 * 1000;
const ROOT = join(tmpdir(), "topsqill-video-uploads");

type Meta = { userId: string; businessId: string; size: number; chunks: number; createdAt: number };

export const chunkCount = (size: number) => Math.ceil(size / CHUNK_BYTES);

const dirFor = (id: string) => {
  if (!/^[a-f0-9]{32}$/.test(id)) throw new NotFoundException("That upload was not found. Start the video again.");
  return join(ROOT, id);
};

async function readMeta(id: string, userId: string, businessId: string): Promise<Meta> {
  let meta: Meta;
  try {
    meta = JSON.parse(await readFile(join(dirFor(id), "meta.json"), "utf8")) as Meta;
  } catch {
    throw new NotFoundException("That upload has expired. Start the video again.");
  }
  if (meta.userId !== userId || meta.businessId !== businessId) throw new NotFoundException("That upload was not found. Start the video again.");
  return meta;
}

/** Deletes uploads nobody finished within the hour. */
async function sweep() {
  const now = Date.now();
  for (const name of await readdir(ROOT).catch(() => [] as string[])) {
    const dir = join(ROOT, name);
    const info = await stat(dir).catch(() => null);
    if (info && now - info.mtimeMs > TTL_MS) await rm(dir, { recursive: true, force: true });
  }
}

export async function startUpload(userId: string, businessId: string, size: number) {
  if (!Number.isInteger(size) || size <= 0) throw new BadRequestException("The video is empty.");
  if (size > MAX_UPLOAD_BYTES) throw new BadRequestException("That video is larger than 10 MB. Trim it, or export it at a lower quality.");
  await mkdir(ROOT, { recursive: true });
  await sweep();
  const id = randomBytes(16).toString("hex");
  const meta: Meta = { userId, businessId, size, chunks: chunkCount(size), createdAt: Date.now() };
  await mkdir(dirFor(id));
  await writeFile(join(dirFor(id), "meta.json"), JSON.stringify(meta));
  return { uploadId: id, chunks: meta.chunks, chunkBytes: CHUNK_BYTES };
}

export async function putChunk(userId: string, businessId: string, id: string, index: number, bytes: Buffer) {
  const meta = await readMeta(id, userId, businessId);
  if (!Number.isInteger(index) || index < 0 || index >= meta.chunks) throw new BadRequestException("That piece of the video does not belong to this upload.");
  const expected = index === meta.chunks - 1 ? meta.size - CHUNK_BYTES * (meta.chunks - 1) : CHUNK_BYTES;
  if (bytes.length !== expected) throw new BadRequestException("A piece of the video arrived the wrong size. Try the video again.");
  await writeFile(join(dirFor(id), `${index}.bin`), bytes);
  return { received: index };
}

/** Joins all pieces back into the video and deletes the pieces. */
export async function assembleUpload(userId: string, businessId: string, id: string): Promise<Buffer> {
  const meta = await readMeta(id, userId, businessId);
  const parts: Buffer[] = [];
  for (let i = 0; i < meta.chunks; i++) {
    const part = await readFile(join(dirFor(id), `${i}.bin`)).catch(() => null);
    if (!part) throw new BadRequestException("Some pieces of the video are missing. Try the video again.");
    parts.push(part);
  }
  const video = Buffer.concat(parts);
  if (video.length !== meta.size) throw new BadRequestException("The video did not arrive in full. Try again.");
  await rm(dirFor(id), { recursive: true, force: true });
  return video;
}

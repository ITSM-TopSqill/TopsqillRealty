import { and, eq, inArray, or } from "drizzle-orm";
import type { Database } from "../db/db.module";
import { posts, postLikes, postComments } from "../db/schema";

type Writer = Pick<Database, "select" | "delete">;
type Kind = (typeof posts.$inferSelect)["kind"];

/**
 * When a member deletes something they made (a listing, a job, a requirement…),
 * the wall posts announcing it go too - with their reposts, likes and comments -
 * so the wall never shows a card for something that no longer exists.
 */
export async function removePostsAbout(db: Writer, kind: Kind, refIds: string[]) {
  if (!refIds.length) return;
  const own = await db.select({ id: posts.id }).from(posts).where(and(eq(posts.kind, kind), inArray(posts.refId, refIds)));
  if (!own.length) return;
  const ids = own.map((p) => p.id);
  const reposts = await db.select({ id: posts.id }).from(posts).where(inArray(posts.repostOfId, ids));
  const all = [...ids, ...reposts.map((p) => p.id)];
  await db.delete(postLikes).where(inArray(postLikes.postId, all));
  await db.delete(postComments).where(inArray(postComments.postId, all));
  await db.delete(posts).where(or(inArray(posts.id, ids), inArray(posts.repostOfId, ids)));
}

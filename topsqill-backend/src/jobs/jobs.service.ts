import { postActivity, jobActivityText } from "../feed/activity";
import { removePostsAbout } from "../feed/remove-posts";
import { realtyBusinessFor } from "../business/realty-business";
import { Injectable, Inject, NotFoundException, ForbiddenException, ConflictException, BadRequestException } from "@nestjs/common";
import { and, desc, eq, lt, or, sql, inArray } from "drizzle-orm";
import { DB, DB_READ, type Database } from "../db/db.module";
import { jobs, jobApplications, users, businesses, media, savedItems } from "../db/schema";
import { isRealEstateSeller } from "../auth/roles";
import type { AuthUser } from "../auth/public.decorator";
import { ClaudeService } from "../ai/claude.service";
import { NotificationsService } from "../notifications/notifications.service";
import { MediaService } from "../media/media.service";
import { newId, encodeCursor, decodeCursor } from "../common/ids";

export { isUniqueViolation } from "../common/db-errors";
import { isUniqueViolation } from "../common/db-errors";

export const JOB_CATEGORIES = ["Sales", "Pre-sales", "Channel partners", "Marketing", "Leasing", "Site and engineering", "Operations"] as const;

@Injectable()
export class JobsService {
  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(DB_READ) private readonly read: Database,
    private readonly claude: ClaudeService,
    private readonly notifs: NotificationsService,
    private readonly mediaSvc: MediaService,
  ) {}

  /** Turns one line ("need 2 sales managers, 4+ years, 8 to 12 LPA") into a full job post. */
  async draft(userId: string, request: string, company: string, city: string) {
    const s = request.toLowerCase();
    const fallback = () => {
      const exp = Number(s.match(/(\d+)\s*\+?\s*(?:years|yrs)/)?.[1] ?? 1);
      const sal = s.match(/(\d+(?:\.\d+)?)\s*(?:-|to|–)\s*(\d+(?:\.\d+)?)\s*(?:lpa|lakh|lac)/);
      const title = /sales manager/.test(s) ? "Sales Manager" : /relationship/.test(s) ? "Relationship Manager"
        : /telecall/.test(s) ? "Telecaller" : /pre-?sales/.test(s) ? "Pre-sales Executive"
        : /channel/.test(s) ? "Channel Partner Manager" : /market/.test(s) ? "Digital Marketing Executive"
        : /leasing/.test(s) ? "Leasing Manager" : /engineer/.test(s) ? "Site Engineer" : "Sales Executive";
      const category = /market/.test(s) ? "Marketing" : /pre-?sales|telecall/.test(s) ? "Pre-sales"
        : /channel/.test(s) ? "Channel partners" : /leasing/.test(s) ? "Leasing" : /engineer|site/.test(s) ? "Site and engineering" : "Sales";
      return {
        title, category, employment: /intern/.test(s) ? "Internship" : "Full-time",
        workMode: category === "Sales" || category === "Leasing" ? "Field" : "On-site",
        openings: Number(s.match(/(?:need|hiring)\s+(\d+)/)?.[1] ?? 1),
        expMin: exp, expMax: exp + 4,
        salaryMin: sal ? Number(sal[1]) : 3, salaryMax: sal ? Number(sal[2]) : 7,
        incentives: /incentive|commission/.test(s) || category === "Sales",
        skills: ["Site visits", "Negotiation", "Client handling", "CRM", "Follow-ups"],
        summary: `${company} is hiring a ${title} in ${city}. Join a growing team with live inventory, a steady flow of qualified leads and clear growth for people who deliver.`,
        responsibilities: ["Own the funnel from enquiry to booking", "Run site visits and close deals", "Follow up with every lead the same day", "Keep the CRM updated"],
        requirements: [`${exp}+ years in real estate or a similar role`, "Confident in Hindi and English", "Comfortable with targets", "Own vehicle preferred for site visits"],
      };
    };
    const prompt = `Write a job post for an Indian real estate company. Return ONLY JSON {"title","category" one of ${JOB_CATEGORIES.join("|")},"employment","workMode" one of On-site|Field|Hybrid,"openings" number,"expMin" number,"expMax" number,"salaryMin" number in lakhs,"salaryMax" number in lakhs,"incentives" boolean,"skills":[5],"summary":"40-60 words","responsibilities":[4],"requirements":[4]}.
Use realistic Indian salary ranges. Company: ${company}. City: ${city}. Request: """${request}"""`;
    const { data, source } = await this.claude.json(prompt, fallback, { userId, feature: "jobs.draft", maxTokens: 1000 });
    return { ...fallback(), ...data, source };
  }

  /**
   * The business a job is posted under. Every job has one: business sellers pick one of their own;
   * a dealer or builder who doesn't pick gets their real estate business. Returns the business row, or null (admins only).
   */
  private async businessFor(user: Pick<AuthUser, "id" | "type" | "isAdmin">, businessId: string | null | undefined) {
    if (!businessId) {
      if (isRealEstateSeller(user)) businessId = await realtyBusinessFor(this.db, user.id, null, true);
      else if (user.isAdmin) return null;
      else throw new BadRequestException("Pick which of your businesses is hiring.");
      if (!businessId) return null;
    }
    const [b] = await this.read.select({ id: businesses.id, name: businesses.name, status: businesses.status })
      .from(businesses).where(and(eq(businesses.id, businessId), eq(businesses.ownerId, user.id))).limit(1);
    if (!b) throw new ForbiddenException("You can only post jobs for a business you own.");
    return b;
  }

  async create(user: Pick<AuthUser, "id" | "type" | "isAdmin">, input: Partial<typeof jobs.$inferInsert> & { company?: string }) {
    const userId = user.id;
    const biz = await this.businessFor(user, input.businessId);
    const [me] = await this.read.select({ name: users.name, agency: users.agency }).from(users).where(eq(users.id, userId)).limit(1);
    const id = newId();
    const [row] = await this.db.insert(jobs).values({
      ...input, id, ownerId: userId, businessId: biz?.id ?? null,
      company: biz?.name ?? input.company ?? me?.agency ?? me?.name ?? "Topsqill.ai member",
      salaryMin: input.salaryMin != null ? String(input.salaryMin) : null,
      salaryMax: input.salaryMax != null ? String(input.salaryMax) : null,
    } as typeof jobs.$inferInsert).returning();
    if (row.status === "open") await postActivity(this.db, { authorId: userId, kind: "job", refId: id, body: jobActivityText(row) });
    return row;
  }

  async update(user: Pick<AuthUser, "id" | "type" | "isAdmin">, id: string, patch: Record<string, unknown>) {
    const userId = user.id;
    const job = await this.get(id);
    if (job.ownerId !== userId) throw new ForbiddenException("You can only edit your own job posts.");
    const allowed = ["title", "category", "city", "company", "locality", "employment", "workMode", "openings", "expMin", "expMax",
      "salaryMin", "salaryMax", "incentives", "skills", "summary", "responsibilities", "requirements", "status"];
    const data: Record<string, unknown> = {};
    for (const k of allowed) if (patch[k] !== undefined) data[k] = patch[k];
    if (patch.businessId !== undefined) {
      const biz = await this.businessFor(user, patch.businessId as string | null);
      data.businessId = biz?.id ?? null;
      if (biz) data.company = biz.name;
    }
    if (!Object.keys(data).length) return job;
    for (const k of ["salaryMin", "salaryMax"]) if (k in data) data[k] = data[k] == null ? null : String(data[k]);
    const [row] = await this.db.update(jobs).set(data as Partial<typeof jobs.$inferInsert>).where(eq(jobs.id, id)).returning();
    return row;
  }

  /** The poster deletes the job for good, with its applications, saves and wall post. */
  async remove(userId: string, id: string) {
    const job = await this.get(id);
    if (job.ownerId !== userId) throw new ForbiddenException("You can only delete your own job posts.");
    await this.db.transaction(async (tx) => {
      await removePostsAbout(tx, "job", [id]);
      await tx.delete(jobApplications).where(eq(jobApplications.jobId, id));
      await tx.delete(savedItems).where(and(eq(savedItems.itemType, "job"), eq(savedItems.itemId, id)));
      await tx.delete(jobs).where(eq(jobs.id, id));
    });
    return { ok: true };
  }

  async list(q: { city?: string; category?: string; search?: string; cursor?: string; limit?: number; businessId?: string }) {
    const limit = Math.min(Math.max(q.limit ?? 20, 1), 50);
    const cur = decodeCursor(q.cursor);
    const where = [eq(jobs.status, "open")];
    if (q.city) where.push(eq(jobs.city, q.city));
    if (q.category) where.push(eq(jobs.category, q.category));
    if (q.search) where.push(sql`to_tsvector('simple', ${jobs.title} || ' ' || ${jobs.company} || ' ' || ${jobs.city}) @@ plainto_tsquery('simple', ${q.search})`);
    if (cur) where.push(or(lt(jobs.createdAt, new Date(cur.t)), and(eq(jobs.createdAt, new Date(cur.t)), lt(jobs.id, cur.id))!)!);

    if (q.businessId) where.push(eq(jobs.businessId, q.businessId));
    // A paused business's jobs leave the public board with it.
    where.push(sql`(${jobs.businessId} is null or exists (select 1 from businesses b where b.id = ${jobs.businessId} and b.status = 'active'))`);
    const rows = await this.read.select().from(jobs).where(and(...where))
      .orderBy(desc(jobs.createdAt), desc(jobs.id)).limit(limit + 1);
    const hasMore = rows.length > limit;
    const page = hasMore ? rows.slice(0, limit) : rows;
    return { items: page, nextCursor: hasMore && page.length ? encodeCursor(page[page.length - 1].createdAt, page[page.length - 1].id) : null };
  }

  async get(id: string) {
    const [row] = await this.read.select().from(jobs).where(eq(jobs.id, id)).limit(1);
    if (!row) throw new NotFoundException("That job is no longer available.");
    return row;
  }

  /** A job with the business that's hiring, for its public page. */
  async getWithBusiness(id: string) {
    const row = await this.get(id);
    if (!row.businessId) return { ...row, business: null };
    const [b] = await this.read.select({ id: businesses.id, name: businesses.name, status: businesses.status, mediaIds: businesses.mediaIds })
      .from(businesses).where(eq(businesses.id, row.businessId)).limit(1);
    if (!b) return { ...row, business: null };
    const [cover] = b.mediaIds.length ? await this.read.select().from(media).where(eq(media.id, b.mediaIds[0])).limit(1) : [];
    return { ...row, business: { id: b.id, name: b.name, status: b.status, cover: cover ? this.mediaSvc.publicView(cover) : null } };
  }

  /** My own job posts (any status), optionally just one business's - for the My Business dashboard. */
  async mine(userId: string, businessId?: string) {
    const where = [eq(jobs.ownerId, userId)];
    if (businessId === "realestate") where.push(sql`${jobs.businessId} is null`);
    else if (businessId) where.push(eq(jobs.businessId, businessId));
    const rows = await this.read.select().from(jobs).where(and(...where)).orderBy(desc(jobs.createdAt)).limit(200);
    return { items: rows };
  }

  /** How well the member fits the role, with reasons they can act on. */
  async fit(userId: string, jobId: string) {
    const [job, [me]] = await Promise.all([
      this.get(jobId),
      this.read.select().from(users).where(eq(users.id, userId)).limit(1),
    ]);
    const strengths: string[] = [];
    const gaps: string[] = [];
    let score = 50;
    if (me?.city && me.city === job.city) { score += 15; strengths.push(`You are based in ${job.city}, where the role is`); }
    else if (me?.city) gaps.push(`The role is in ${job.city}; you are in ${me.city}`);
    const years = me?.yearsExperience ?? 0;
    if (years >= job.expMin && years <= job.expMax + 3) { score += 15; strengths.push(`Your ${years} years fit the ${job.expMin} to ${job.expMax} year range`); }
    else if (years < job.expMin) gaps.push(`They want ${job.expMin}+ years; you have ${years}`);
    else { score += 8; strengths.push(`You bring more experience than asked`); }
    if (me?.type === "dealer" && /Sales|Pre-sales|Leasing|Channel/.test(job.category)) { score += 12; strengths.push("Your dealer background maps directly to this role"); }
    if (me?.reraVerified) { score += 5; strengths.push("Your RERA registration is verified"); }
    score = Math.min(96, score);
    return { score, strengths, gaps, tip: gaps.length ? "Mention how you would cover the gap in your note." : "Apply with a short note about your best deal." };
  }

  async apply(userId: string, jobId: string, input: { note?: string; phone?: string; email?: string; yearsExperience?: number; noticePeriod?: string }) {
    const job = await this.get(jobId);
    if (job.ownerId === userId) throw new ForbiddenException("You can’t apply to your own job post.");
    if (job.status !== "open") throw new BadRequestException("This job is no longer taking applications.");
    const { score } = await this.fit(userId, jobId);
    try {
      const [row] = await this.db.insert(jobApplications).values({
        id: newId(), jobId, userId, ...input, matchScore: score,
      }).returning();
      await this.db.update(jobs).set({ applicantCount: sql`${jobs.applicantCount} + 1` }).where(eq(jobs.id, jobId));
      const name = await this.notifs.nameOf(userId);
      await this.notifs.create({
        userId: job.ownerId, kind: "job", title: `${name} applied for ${job.title}`,
        body: `Match score ${score}%. ${input.note ? input.note.slice(0, 100) : ""}`.trim(), actorId: userId, targetType: "job", targetId: jobId,
      });
      return row;
    } catch (e) {
      if (isUniqueViolation(e)) throw new ConflictException("You have already applied to this job.");
      throw e;
    }
  }

  /** Applicants for the employer, best match first. */
  async applicants(userId: string, jobId: string) {
    const job = await this.get(jobId);
    if (job.ownerId !== userId) throw new ForbiddenException("Only the employer can see applicants.");
    const rows = await this.read.select({
      id: jobApplications.id, status: jobApplications.status, matchScore: jobApplications.matchScore,
      note: jobApplications.note, phone: jobApplications.phone, email: jobApplications.email,
      yearsExperience: jobApplications.yearsExperience, noticePeriod: jobApplications.noticePeriod,
      createdAt: jobApplications.createdAt,
      userId: users.id, name: users.name, headline: users.headline, city: users.city, avatarMediaId: users.avatarMediaId,
    }).from(jobApplications).innerJoin(users, eq(users.id, jobApplications.userId))
      .where(eq(jobApplications.jobId, jobId))
      .orderBy(desc(jobApplications.matchScore), desc(jobApplications.createdAt)).limit(200);
    return { items: rows };
  }

  async myApplications(userId: string) {
    const rows = await this.read.select({
      id: jobApplications.id, status: jobApplications.status, matchScore: jobApplications.matchScore, createdAt: jobApplications.createdAt,
      jobId: jobs.id, title: jobs.title, company: jobs.company, city: jobs.city,
    }).from(jobApplications).innerJoin(jobs, eq(jobs.id, jobApplications.jobId))
      .where(eq(jobApplications.userId, userId)).orderBy(desc(jobApplications.createdAt)).limit(50);
    return { items: rows };
  }

  async setApplicationStatus(userId: string, applicationId: string, status: "viewed" | "shortlisted" | "rejected" | "hired") {
    const [app] = await this.read.select({ jobId: jobApplications.jobId }).from(jobApplications).where(eq(jobApplications.id, applicationId)).limit(1);
    if (!app) throw new NotFoundException("That application could not be found.");
    const job = await this.get(app.jobId);
    if (job.ownerId !== userId) throw new ForbiddenException("Only the employer can update applications.");
    const [row] = await this.db.update(jobApplications).set({ status }).where(eq(jobApplications.id, applicationId)).returning();
    const said: Record<string, string> = {
      viewed: "viewed your application", shortlisted: "shortlisted you 🎉", rejected: "decided not to go ahead with your application", hired: "hired you 🎉",
    };
    await this.notifs.create({
      userId: row.userId, kind: "job", title: `${job.company} ${said[status]}`, body: job.title,
      actorId: userId, targetType: "job", targetId: job.id,
    });
    return row;
  }
}

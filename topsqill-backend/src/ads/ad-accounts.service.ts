import { Injectable, Inject, BadRequestException, NotFoundException, ServiceUnavailableException, Logger } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { queryOn, type Q } from "./db";
import { loadAds } from "./settings";
import { NotificationsService } from "../notifications/notifications.service";
import { metaAccountState, metaHome, metaOwnedAccounts } from "./meta";
import { metaCtx, advertiserOf, accountRow, pageRow, usesMain, ensureAccount, requestPage, checkPage, removePage, adoptAccount, refreshMetaAccounts, billingUrl, termsUrl, type Advertiser } from "./meta-accounts";

import { googleCtx, googleAccountRow, usesMainGoogle, ensureGoogleAccount, adoptGoogleAccount, unusedGoogleAccounts, refreshGoogleAccounts, managerOf, GOOGLE_ACCOUNTS_URL } from "./google-accounts";
import { googleClientState } from "./google";

export type AdPlatform = "meta" | "google";
type Row = Record<string, any>;

/** Each business's own Meta and Google ad accounts, and its Facebook Page: the member connects a Page; admins see to accounts and payment. */
@Injectable()
export class AdAccountsService {
  private readonly log = new Logger("ad-accounts");
  private readonly q: Q;
  constructor(@Inject("PG_POOLS") pools: { writePool: Pool }, private readonly notifs: NotificationsService) { this.q = queryOn(pools.writePool); }

  private notify = (n: { userId: string; title: string; body?: string; targetType: string; targetId: string }) => this.notifs.create({ ...n, kind: "system" });
  private async ctx() {
    const ctx = await metaCtx(await loadAds(this.q));
    if (!ctx) throw new ServiceUnavailableException("Facebook ads aren't set up on Topsqill yet.");
    return ctx;
  }
  private async google() {
    const ctx = await googleCtx(await loadAds(this.q));
    if (!ctx) throw new ServiceUnavailableException("Google Ads isn't set up on Topsqill yet.");
    return ctx;
  }
  /** Meta's and our own plain-word errors reach the person; nothing else does. */
  private async say<T>(work: Promise<T>): Promise<T> {
    try { return await work; } catch (e) { throw new BadRequestException((e as Error).message.slice(0, 300)); }
  }
  private async campaignOf(userId: string, id: string) {
    const [c] = await this.q("select id, business_id, owner_id from campaigns where id = $1 and owner_id = $2", [id, userId]);
    if (!c) throw new NotFoundException("Campaign not found.");
    return advertiserOf(this.q, c as { business_id: string | null; owner_id: string });
  }

  /** For the campaign page: the Page these ads show under, and the member's Pages to choose from. */
  async page(userId: string, campaignId: string) { return this.pageOf(await this.campaignOf(userId, campaignId)); }
  private async pageOf(a: Advertiser) {
    const [row, [fb]] = await Promise.all([pageRow(this.q, a.id), this.q("select page_id, page_name, pages from facebook_accounts where owner_id = $1", [a.ownerId])]);
    const pages = ((fb?.pages ?? []) as { id: string; name: string }[]);
    return {
      business: a.name,
      page: row ? { id: row.page_id as string, name: row.page_name as string | null, status: row.status as string, error: row.error as string | null, termsUrl: row.status === "terms" ? termsUrl(row.page_id) : null } : null,
      facebookConnected: !!fb,
      pages: pages.length ? pages : fb ? [{ id: fb.page_id as string, name: fb.page_name as string }] : [],
    };
  }

  async choosePage(userId: string, campaignId: string, pageId: string) {
    const a = await this.campaignOf(userId, campaignId);
    const ctx = await this.ctx();
    const cur = await pageRow(this.q, a.id);
    if (cur && cur.page_id !== pageId) await this.say(removePage(this.q, ctx, a.id));
    await this.say(requestPage(this.q, ctx, a, pageId, false, this.notify));
    // Topsqill's own businesses share the main account until they use another Page.
    if (await usesMain(this.q, a)) await this.say(ensureAccount(this.q, ctx, a, this.notify));
    return this.pageOf(a);
  }
  async recheckPage(userId: string, campaignId: string) {
    const a = await this.campaignOf(userId, campaignId);
    const row = await pageRow(this.q, a.id);
    if (row) await checkPage(this.q, await this.ctx(), row, this.notify);
    return this.pageOf(a);
  }
  async dropPage(userId: string, campaignId: string) {
    const a = await this.campaignOf(userId, campaignId);
    await this.say(removePage(this.q, await this.ctx(), a.id));
    return this.pageOf(a);
  }

  /** Called when a campaign is sent for review, so the account is waiting by the time it's approved. */
  async prepare(campaignId: string) {
    const [c] = await this.q("select business_id, owner_id, platforms from campaigns where id = $1", [campaignId]);
    if (!c) return;
    const s = await loadAds(this.q), on = (c.platforms ?? []) as string[];
    const a = await advertiserOf(this.q, c as { business_id: string | null; owner_id: string });
    const done = await Promise.allSettled([
      (async () => { const ctx = on.includes("meta") ? await metaCtx(s) : null; if (ctx && !(await usesMain(this.q, a))) await ensureAccount(this.q, ctx, a, this.notify); })(),
      (async () => { const ctx = on.includes("google") || on.includes("youtube") ? await googleCtx(s) : null; if (ctx && !(await usesMainGoogle(this.q, a))) await ensureGoogleAccount(this.q, ctx, a, this.notify); })(),
    ]);
    const failed = done.find((x) => x.status === "rejected");
    if (failed) throw (failed as PromiseRejectedResult).reason;
  }

  // ---- Admin ----

  async adminList() {
    const s = await loadAds(this.q);
    const ctx = await metaCtx(s);
    const rows = await this.q<Row>(`
      select x.id, x.name, x.owner_name as "ownerName", x.house, m.ad_account_id as "accountId", m.status, m.error, m.billing, m.billing_checked_at as "billingCheckedAt",
             p.page_id as "pageId", p.page_name as "pageName", p.status as "pageStatus", p.error as "pageError",
             g.customer_id as "googleId", g.status as "googleStatus", g.error as "googleError", g.billing as "googleBilling",
             exists (select 1 from campaigns c where coalesce(c.business_id, c.owner_id) = x.id and c.status <> 'draft' and c.platforms ?| array['google','youtube']) as "wantsGoogle",
             exists (select 1 from campaigns c where coalesce(c.business_id, c.owner_id) = x.id and c.status <> 'draft' and c.platforms ? 'meta') as "wantsMeta",
             (select count(*)::int from campaigns c where coalesce(c.business_id, c.owner_id) = x.id and c.status in ('review','scheduled')) as waiting,
             (select count(*)::int from campaigns c where coalesce(c.business_id, c.owner_id) = x.id and c.status in ('active','paused')) as running
        from (select b.id, b.name, u.name as owner_name, u.is_admin as house from businesses b join users u on u.id = b.owner_id
              union all select u.id, u.name, u.name, u.is_admin from users u where exists (select 1 from campaigns c where c.owner_id = u.id and c.business_id is null and c.status <> 'draft')) x
        left join meta_ad_accounts m on m.advertiser_id = x.id left join meta_ad_pages p on p.advertiser_id = x.id left join google_ad_accounts g on g.advertiser_id = x.id
       where m.id is not null or g.id is not null or p.advertiser_id is not null or x.house or exists (select 1 from campaigns c where coalesce(c.business_id, c.owner_id) = x.id and c.status <> 'draft')
       order by waiting desc, running desc, x.name limit 300`);
    const spares = await this.q<Row>(`select id, ad_account_id as "accountId", name, billing from meta_ad_accounts where advertiser_id is null and ad_account_id is not null order by created_at`);
    const google = this.adminGoogle(s);
    let main: Row | null = null, unused: Row[] = [], problem: string | null = ctx ? null : "Meta isn't set up yet (Admin → Ads & wallets).";
    if (ctx) {
      try {
        const h = await metaHome(ctx);
        const [m, owned] = await Promise.all([metaAccountState(ctx, ctx.adAccountId), metaOwnedAccounts(ctx, h.businessId)]);
        main = { accountId: m.id, name: m.name, billing: m.billing, active: m.active, billingUrl: billingUrl(m.id) };
        const taken = new Set((await this.q("select ad_account_id from meta_ad_accounts where ad_account_id is not null")).map((r) => r.ad_account_id));
        // Only never-used rupee accounts are offered.
        unused = owned.filter((x) => x.id !== ctx.adAccountId && !taken.has(x.id) && x.currency === "INR" && x.active && x.spentPaise === 0).map((x) => ({ accountId: x.id, name: x.name, billing: x.billing }));
      } catch (e) { problem = (e as Error).message; }
    }
    const link = (r: Row) => ({ ...r, billingUrl: r.accountId ? billingUrl(r.accountId) : null });
    return { main, problem, businesses: rows.map(link), spares: spares.map(link), unused, google: await google };
  }
  /** The Google side of the page: never holds up the Meta side. */
  private async adminGoogle(s: Awaited<ReturnType<typeof loadAds>>) {
    const spares = await this.q<Row>(`select customer_id as "accountId", name, billing from google_ad_accounts where advertiser_id is null and customer_id is not null order by created_at`);
    const ctx = await googleCtx(s);
    let main: Row | null = null, unused: Row[] = [], problem: string | null = ctx ? null : "Google Ads isn't set up yet (Admin → Ads & wallets).";
    if (ctx) {
      try {
        await managerOf(ctx);
        const [m, u] = await Promise.all([googleClientState(ctx), unusedGoogleAccounts(this.q, ctx)]);
        main = { accountId: ctx.customerId, name: "Google Ads", billing: m.billing, active: m.active, billingUrl: GOOGLE_ACCOUNTS_URL };
        unused = u;
      } catch (e) { problem = (e as Error).message; }
    }
    return { main, problem, spares: spares.map((x) => ({ ...x, billingUrl: GOOGLE_ACCOUNTS_URL })), unused, manageUrl: GOOGLE_ACCOUNTS_URL };
  }

  private async advertiserById(id: string): Promise<Advertiser> {
    const [b] = await this.q("select id, owner_id from businesses where id = $1", [id]);
    const [u] = b ? [null] : await this.q("select id from users where id = $1", [id]);
    if (!b && !u) throw new NotFoundException("Business not found.");
    return advertiserOf(this.q, { business_id: b?.id ?? null, owner_id: b?.owner_id ?? id });
  }
  private audit(adminId: string, action: string, target: string, meta: unknown) {
    return this.q("insert into audit_log (id, actor_id, action, target_type, target_id, meta) values ($1,$2,$3,'ad-account',$4,$5)", [randomUUID(), adminId, action, target, JSON.stringify(meta)]).catch(() => null);
  }

  /** Gives a business its own account: a spare, a new one, or the one named. */
  async assign(adminId: string, advertiserId: string, accountId?: string, platform: AdPlatform = "meta") {
    const a = await this.advertiserById(advertiserId);
    if (platform === "google") {
      const g = await this.google();
      if (accountId) await this.say(adoptGoogleAccount(this.q, g, accountId, a, this.notify)); else await this.say(ensureGoogleAccount(this.q, g, a, this.notify));
      await this.audit(adminId, "ad-account.assigned", a.id, { platform, accountId: (await googleAccountRow(this.q, a.id))?.customer_id });
      return this.adminList();
    }
    const ctx = await this.ctx();
    if (accountId) await this.say(adoptAccount(this.q, ctx, accountId, a, this.notify)); else await this.say(ensureAccount(this.q, ctx, a, this.notify));
    await this.audit(adminId, "ad-account.assigned", a.id, { accountId: (await accountRow(this.q, a.id))?.ad_account_id });
    return this.adminList();
  }
  async addSpare(adminId: string, accountId: string, platform: AdPlatform = "meta") {
    if (platform === "google") await this.say(adoptGoogleAccount(this.q, await this.google(), accountId));
    else await this.say(adoptAccount(this.q, await this.ctx(), accountId));
    await this.audit(adminId, "ad-account.spare", accountId, { platform });
    return this.adminList();
  }
  async setPage(adminId: string, advertiserId: string, pageId: string) {
    const a = await this.advertiserById(advertiserId);
    const ctx = await this.ctx();
    const cur = await pageRow(this.q, a.id);
    if (cur && cur.page_id !== pageId) await this.say(removePage(this.q, ctx, a.id));
    await this.say(requestPage(this.q, ctx, a, pageId, true, this.notify));
    if (await usesMain(this.q, a)) await this.say(ensureAccount(this.q, ctx, a, this.notify));
    await this.audit(adminId, "ad-page.requested", a.id, { pageId });
    return this.adminList();
  }
  async refresh() {
    await Promise.all([refreshMetaAccounts(this.q, this.notify, true), refreshGoogleAccounts(this.q, this.notify, true)]);
    return this.adminList();
  }
}

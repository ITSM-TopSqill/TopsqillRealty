import { api } from "./api";

export type CompanyInfo = {
  company: { name: string; address: string; email: string; phone: string; gstin: string; supportHours: string; grievanceName: string };
  pricing: { feePct: number; gstPct: number; minTopupInr: number; minCampaignInr: number; dailyMinInr: { meta: number; google: number; youtube: number; linkedin: number } };
};

const FALLBACK: CompanyInfo = {
  company: { name: "Topsqill", address: "", email: "", phone: "", gstin: "", supportHours: "Monday to Saturday, 10 am to 7 pm IST", grievanceName: "" },
  pricing: { feePct: 0, gstPct: 18, minTopupInr: 2000, minCampaignInr: 5000, dailyMinInr: { meta: 300, google: 300, youtube: 500, linkedin: 1000 } },
};

/** Company details and ad prices, as set in Admin → Ads (reused for 5 minutes). */
export async function companyInfo(): Promise<CompanyInfo> {
  return api<CompanyInfo>("/v1/company", { revalidate: 300 }).catch(() => FALLBACK);
}

export const inr = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;

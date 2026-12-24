/** How long a requirement stays open, when its poster doesn't choose: urgent ones end sooner. */
const BY_TIMELINE: Record<string, number> = {
  "Immediately": 15, "Within 1 month": 45, "1 to 3 months": 90, "3 to 6 months": 180, "Just exploring": 30,
};
export const EXPIRY_CHOICES = [7, 15, 30, 45, 60, 90, 180];
export const PROPERTY_DAYS = 90;

export const openDays = (timeline?: string | null, chosen?: number) => chosen ?? BY_TIMELINE[timeline ?? ""] ?? 30;
export const expiryDate = (days: number, from = new Date()) => new Date(from.getTime() + days * 86_400_000);
export const isExpired = (row: { expiresAt?: Date | string | null }, now = new Date()) => !!row.expiresAt && new Date(row.expiresAt) <= now;

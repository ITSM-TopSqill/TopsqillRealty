import { api } from "@/lib/api";
import { getToken } from "@/lib/session";
import { AdAccounts, type AdAccountsData } from "@/components/admin/AdAccounts";

export const metadata = { title: "Ad accounts" };

/** Each business's own Meta and Google ad accounts, whether it can pay, and the Page its ads show under. */
export default async function AdAccountsPage() {
  const token = await getToken();
  const d = await api<AdAccountsData>("/v1/admin/ad-accounts", { token }).catch(() => null);
  return (
    <>
      <h1 style={{ fontSize: 26, marginBottom: 4 }}>Ad accounts</h1>
      <p className="muted small" style={{ marginBottom: 16 }}>Meta and Google want each business&apos;s ads in its own ad account. Topsqill sets them up inside your accounts; you only add payment.</p>
      {d ? <AdAccounts initial={d} /> : <p className="error">Couldn&apos;t load the ad accounts.</p>}
    </>
  );
}

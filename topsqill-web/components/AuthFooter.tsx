import Link from "next/link";

/** Under the sign-in and join cards: these pages have no site footer, and visitors (and Google's review) need the legal links. */
export function AuthFooter() {
  return (
    <footer className="small muted" style={{ marginTop: 16, textAlign: "center", lineHeight: 1.7 }}>
      <Link href="/privacy">Privacy policy</Link> · <Link href="/terms">Terms</Link> · <Link href="/pricing">Pricing</Link> · <Link href="/contact">Contact us</Link>
      <br />YouTube features on Topsqill use YouTube API Services.
    </footer>
  );
}

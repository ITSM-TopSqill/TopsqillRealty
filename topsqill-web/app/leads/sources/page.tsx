import { redirect } from "next/navigation";

/** Lead sources moved into My Business, under the real estate group. */
export default function LeadSourcesRedirect() {
  redirect("/my-business/real-estate/sources");
}

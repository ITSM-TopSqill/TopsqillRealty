import { redirect } from "next/navigation";

/** "Your businesses" moved into My Business. */
export default function BusinessListRedirect() {
  redirect("/my-business");
}

/**
 * Mirrors the server's objectiveForGoal (src/campaigns/advanced.ts): what the Facebook/Instagram ads do when the
 * member hasn't chosen in Advanced settings. A plain module, so server pages and client components can both use it.
 */
export function objectiveForGoal(goal: string | null | undefined): "leads" | "traffic" | "awareness" {
  const g = (goal ?? "").toLowerCase();
  if (/reach|awareness|engagement|brand|seen/.test(g)) return "awareness";
  if (/visit|traffic|website|conversion|sales|purchase|install|app |app$|shop|order/.test(g)) return "traffic";
  return "leads";
}

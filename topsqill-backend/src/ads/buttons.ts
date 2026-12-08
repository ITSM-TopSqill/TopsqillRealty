/**
 * The ad buttons Meta really shows, by the name it shows them under. Lead-form ads accept only
 * some of them; link ads (visits, reach) accept the rest too. Members pick from these, so the
 * button they choose is the button people see.
 */
export const LEAD_FORM_BUTTONS: [string, string][] = [
  ["Learn more", "LEARN_MORE"], ["Book now", "BOOK_TRAVEL"], ["Get quote", "GET_QUOTE"], ["Apply now", "APPLY_NOW"],
  ["Sign up", "SIGN_UP"], ["Get offer", "GET_OFFER"], ["Subscribe", "SUBSCRIBE"], ["Download", "DOWNLOAD"],
];
export const LINK_ONLY_BUTTONS: [string, string][] = [
  ["Contact us", "CONTACT_US"], ["Shop now", "SHOP_NOW"], ["Order now", "ORDER_NOW"], ["Request time", "REQUEST_TIME"],
];

/** Older Topsqill button names (saved on existing campaigns) and industry wording, to Meta's button. */
export const LEGACY_BUTTONS: Record<string, string> = {
  "Book a site visit": "REQUEST_TIME", "Get the price sheet": "GET_QUOTE", "Call now": "CONTACT_US", "WhatsApp us": "CONTACT_US", "Get a quote": "GET_QUOTE",
  "Book an appointment": "REQUEST_TIME", "Book a visit": "REQUEST_TIME", "Book a demo": "REQUEST_TIME", "Book a test drive": "REQUEST_TIME",
  "Check eligibility": "APPLY_NOW", "Enquire now": "LEARN_MORE",
};
/** Nearest lead-form button for one that only works on link ads. */
const LEAD_FORM_FALLBACK: Record<string, string> = { REQUEST_TIME: "BOOK_TRAVEL", ORDER_NOW: "LEARN_MORE", CONTACT_US: "LEARN_MORE", SHOP_NOW: "LEARN_MORE" };

const ALL = new Map<string, string>([...LEAD_FORM_BUTTONS, ...LINK_ONLY_BUTTONS]);
const LEAD_TYPES = new Set(LEAD_FORM_BUTTONS.map(([, t]) => t));

/** Meta's call-to-action type for a saved button name. */
export function ctaType(label: string | null | undefined, leadForm: boolean) {
  const t = ALL.get(label ?? "") ?? LEGACY_BUTTONS[label ?? ""] ?? "LEARN_MORE";
  if (!leadForm || LEAD_TYPES.has(t)) return t;
  return LEAD_FORM_FALLBACK[t] ?? "LEARN_MORE";
}

/** The name Meta shows for that button. */
export function buttonLabel(label: string | null | undefined, leadForm: boolean) {
  const t = ctaType(label, leadForm);
  return [...ALL].find(([, v]) => v === t)?.[0] ?? "Learn more";
}

/** The buttons a campaign can use, the one suiting its industry first. */
export function buttonsFor(leadForm: boolean, suggested?: string | null) {
  const list = (leadForm ? LEAD_FORM_BUTTONS : [...LEAD_FORM_BUTTONS, ...LINK_ONLY_BUTTONS]).map(([l]) => l);
  const first = suggested ? buttonLabel(suggested, leadForm) : null;
  return first ? [first, ...list.filter((l) => l !== first)] : list;
}

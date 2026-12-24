import { INDUSTRIES } from "./industries";

/** Everyday words for each kind of business, used when AI is off or unsure. */
const WORDS: [RegExp, string][] = [
  [/dent|tooth|teeth|braces|root canal/i, "dental"],
  [/doctor|clinic|hospital|ayurved|neuro|skin|physio|diagnos|blood test|surgeon|paediatric|pediatric|gynae/i, "hospitals_clinics"],
  [/gym|fitness|yoga|zumba/i, "fitness_wellness"],
  [/cater|food|restaurant|cafe|cake|tiffin|bakery/i, "restaurants_cafes"],
  [/hotel|resort|banquet|stay/i, "hotels_resorts"],
  [/travel|tour|flight|holiday|visa/i, "travel_tourism"],
  [/plumb|electric(al|ian)|clean|pest|repair|carpent|paint/i, "trade_services"],
  [/interior|renovat|modular|kitchen design/i, "home_improvement"],
  [/guard|security|garden|landscap/i, "security_landscaping"],
  [/tuition|coaching|class(es)? for|online course|learn /i, "coaching_edtech"],
  [/school|college|admission/i, "schools_colleges"],
  [/website|app develop|software|it support|cyber|cloud|digital marketing|seo/i, "it_digital_services"],
  [/lawyer|legal|consultant|advocate/i, "consulting_legal"],
  [/\bca\b|account|gst|tax|bookkeep/i, "accounting"],
  [/insur/i, "insurance"],
  [/loan|invest|wealth|mutual fund/i, "financial_advisory"],
  [/car\b|bike|scooter|vehicle purchase/i, "automobile_dealership"],
  [/taxi|cab|rental car|truck|packers|movers|transport/i, "vehicle_rentals_logistics"],
  [/wedding|event|dj\b|photograph|party/i, "events_entertainment"],
  [/salon|makeup|beauty|stylist/i, "influencer_fashion_lifestyle"],
  [/hire|recruit|staff|manpower/i, "recruitment"],
  [/furniture|sofa|table|chair/i, "furniture"],
  [/cement|steel|tiles|building material/i, "building_materials"],
  [/construct|contractor|builder for/i, "construction"],
];

export function guessIndustries(text: string): string[] {
  return [...new Set(WORDS.filter(([re]) => re.test(text)).map(([, id]) => id))].slice(0, 3);
}

export function understandPrompt(text: string) {
  return `Someone in India typed what they need:\n"""${text.slice(0, 600)}"""\n\n` +
    `Which kind of business should serve them? Kinds:\n${INDUSTRIES.filter((i) => i.sector !== "realty").map((i) => `${i.id}: ${i.label}`).join("\n")}\n\n` +
    `Reply with JSON only: {"realEstate": false, "industryId": "", "alternatives": [], "need": "the service or product in a few words", "speciality": "one word such as ayurveda, neurosurgeon, braces, or empty", "area": "locality or pincode if stated", "city": "", "timeline": "", "maxBudgetInr": 0}. ` +
    `"realEstate" is true only for buying or renting property. "industryId" is from the list; if two or three kinds are equally likely, leave it "" and list them in "alternatives". "timeline" is one of "Immediately", "Within 1 month", "1 to 3 months", "3 to 6 months", "Just exploring" or "". Never invent a place or budget that isn't stated.`;
}

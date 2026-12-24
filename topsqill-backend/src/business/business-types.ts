/**
 * What a seller picks at sign-up: a business sector, then a business type within it.
 * Every type points at one industry in industries.ts, so ad objectives, listing
 * fields and compliance rules keep coming from that one taxonomy. To add a type,
 * add it to the line of the industry it belongs to.
 */
import { INDUSTRIES, type Sector } from "./industries";

export const SECTOR_LABELS: Record<Sector, string> = {
  realty: "Real Estate", ecommerce: "E-commerce & Retail", education: "Education & Training",
  healthcare: "Healthcare & Wellness", finance: "Financial Services", automotive: "Automotive & Transportation",
  hospitality: "Hospitality, Food & Travel", technology: "Technology & Digital Services",
  b2b: "B2B & Professional Services", entertainment: "Entertainment & Lifestyle",
  home_services: "Home & Local Services", property: "Property & Infrastructure", other: "Other",
};

/** industry id -> the business types that fall under it. */
const TYPES_BY_INDUSTRY: Record<string, string[]> = {
  real_estate_agency: ["Real estate agent / broker", "Channel partner", "Property consultancy"],
  real_estate_developer: ["Builder", "Developer", "Plotted development company"],
  real_estate_owner: ["Property owner / landlord", "Co-working space", "PG / co-living operator"],

  ecommerce_general: ["Online store / D2C brand", "Grocery & supermarket", "General retail store", "Books & stationery", "Toys & baby products", "Sports goods", "Pet supplies"],
  fashion_apparel: ["Clothing store", "Boutique", "Footwear", "Bags & accessories", "Textile & fabric shop"],
  electronics: ["Electronics store", "Mobile phone shop", "Computer & accessories", "Home appliances"],
  jewellery: ["Jewellery store", "Imitation jewellery", "Watches & eyewear"],
  furniture: ["Furniture store", "Home decor", "Mattress & furnishing"],
  wholesale_distribution: ["Wholesaler", "Distributor", "Importer / exporter"],

  schools_colleges: ["Play school / preschool", "School", "College", "University"],
  coaching_edtech: ["Coaching centre", "Tuition classes", "Online course / EdTech", "Language classes", "Music, dance & art classes", "Study abroad consultant"],
  corporate_training: ["Corporate training", "Professional certification institute", "Skill development centre", "Computer training institute"],

  hospitals_clinics: ["Multispeciality hospital", "General physician", "Ayurveda", "Homeopathy", "Neurosurgeon", "Neurologist", "Cardiologist", "Orthopaedic", "Gynaecologist", "Paediatrician", "Dermatologist", "ENT specialist", "Eye care / ophthalmologist", "Psychiatrist / psychologist", "Urologist", "Oncologist", "Physiotherapy", "IVF & fertility centre", "Diagnostic / pathology lab", "Pharmacy", "Veterinary clinic", "Home healthcare / nursing"],
  dental: ["Dentist", "Orthodontist", "Dental clinic / chain"],
  fitness_wellness: ["Gym / fitness centre", "Yoga studio", "Wellness centre / spa", "Nutritionist / dietitian", "Health supplement brand"],
  healthtech: ["Health app / telemedicine", "Medical equipment & devices"],

  banking_fintech: ["Bank / NBFC", "Loan agent (DSA)", "Payments / FinTech app"],
  insurance: ["Insurance company", "Insurance agent / broker"],
  financial_advisory: ["Financial advisor", "Mutual fund distributor", "Stock broker", "Wealth management"],
  accounting: ["Chartered accountant", "Tax consultant / GST services", "Bookkeeping services", "Company secretary"],

  automobile_dealership: ["Car dealership", "Two-wheeler dealership", "Used vehicle dealer", "Auto spare parts & accessories", "Car service & repair", "Car wash & detailing"],
  ev: ["Electric vehicle dealer", "EV charging & batteries"],
  vehicle_rentals_logistics: ["Car / bike rental", "Taxi & cab service", "Logistics & transport", "Packers and movers", "Courier service", "Driving school"],

  hotels_resorts: ["Hotel", "Resort", "Homestay / guest house", "Banquet hall"],
  restaurants_cafes: ["Restaurant", "Cafe", "Bakery & cakes", "Sweet shop", "Cloud kitchen", "Catering service", "Tiffin service", "Food delivery", "Bar / pub"],
  travel_tourism: ["Travel agency", "Tour operator", "Visa & passport services", "Airline"],

  saas: ["SaaS product", "Software company"],
  mobile_apps: ["Mobile app"],
  it_digital_services: ["IT services", "Web & app development", "Digital marketing agency", "Cybersecurity", "Cloud services", "Graphic design & branding"],

  consulting_legal: ["Business consultant", "Lawyer / law firm", "Trademark & compliance services"],
  recruitment: ["Recruitment agency", "Manpower / staffing supplier"],
  manufacturing_industrial: ["Manufacturer", "Industrial supplier", "Machinery & tools", "Packaging supplier"],
  enterprise_business_services: ["Printing & advertising", "Office supplies & services", "Business process outsourcing", "Facility management"],

  events_entertainment: ["Event organiser", "Wedding planner", "Photographer / videographer", "DJ, band & artists", "Sports academy / venue", "Cinema / theatre"],
  gaming: ["Gaming company", "Gaming zone / cafe"],
  influencer_fashion_lifestyle: ["Salon / parlour", "Makeup artist", "Fashion designer", "Influencer / content creator", "Tattoo studio"],

  home_improvement: ["Interior designer", "Modular kitchen & wardrobes", "Painting contractor", "Home renovation"],
  trade_services: ["Plumber", "Electrician", "Carpenter", "Cleaning service", "Pest control", "AC & appliance repair", "Laundry & dry cleaning"],
  security_landscaping: ["Security services", "CCTV installation", "Landscaping & gardening"],

  construction: ["Construction company", "Civil contractor", "Fabrication & structural works"],
  architecture_interiors: ["Architect", "Structural consultant", "Interior design firm"],
  building_materials: ["Cement, steel & aggregates", "Tiles, marble & sanitaryware", "Hardware & paints", "Glass, doors & windows"],

  agriculture_energy: ["Farming / agri products", "Nursery & seeds", "Solar & renewable energy"],
  telecom: ["Telecom / broadband provider"],
  ngo_nonprofit: ["NGO / non-profit"],
  subscriptions_marketplaces: ["Subscription business", "Marketplace"],
  other: ["Other"],
};

export type BusinessType = { name: string; industryId: string };

/** Sectors in display order, each with its types. Every sector ends with "Other". */
export function businessTypesBySector() {
  return (Object.keys(SECTOR_LABELS) as Sector[]).map((sector) => {
    const types: BusinessType[] = INDUSTRIES.filter((i) => i.sector === sector)
      .flatMap((i) => (TYPES_BY_INDUSTRY[i.id] ?? []).map((name) => ({ name, industryId: i.id })));
    if (!types.some((t) => t.name === "Other")) {
      types.push({ name: "Other", industryId: INDUSTRIES.find((i) => i.sector === sector)!.id });
    }
    return { id: sector, label: SECTOR_LABELS[sector], types };
  });
}

/** The matching type, or null when the sector and type don't go together. */
export function findBusinessType(sector?: string | null, type?: string | null): BusinessType | null {
  return businessTypesBySector().find((s) => s.id === sector)?.types.find((t) => t.name === type) ?? null;
}

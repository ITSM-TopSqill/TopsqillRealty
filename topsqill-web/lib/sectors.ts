/** The sectors a buyer/seller picks from when browsing or posting business-wide - shared between
 * /listings and /requirements so the two stay in lockstep. "realty" is a real sector like the rest:
 * a real estate business lists properties (the property form and search) instead of generic listings. */
export const REALTY_SECTOR = "realty";
export const SECTORS: { id: string; label: string }[] = [
  { id: REALTY_SECTOR, label: "Real Estate" },
  { id: "ecommerce", label: "E-commerce & Retail" },
  { id: "education", label: "Education & Training" },
  { id: "healthcare", label: "Healthcare & Wellness" },
  { id: "finance", label: "Financial Services" },
  { id: "automotive", label: "Automotive & Transportation" },
  { id: "hospitality", label: "Hospitality, Food & Travel" },
  { id: "technology", label: "Technology & Digital Services" },
  { id: "b2b", label: "B2B & Professional Services" },
  { id: "entertainment", label: "Entertainment & Lifestyle" },
  { id: "home_services", label: "Home & Local Services" },
  { id: "property", label: "Property & Infrastructure" },
  { id: "other", label: "Other" },
];

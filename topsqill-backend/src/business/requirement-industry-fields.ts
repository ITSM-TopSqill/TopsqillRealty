/**
 * What to ask a buyer, for each kind of business. The first field is always what
 * they need, in their words; the rest are the details a business of that kind
 * would otherwise have to ask for. City, area, budget, timing and notes are
 * asked for every kind and are not repeated here.
 */
export type ReqField = {
  key: string; label: string; type: "text" | "textarea" | "number" | "select" | "multi" | "date";
  required?: boolean; options?: string[]; placeholder?: string;
};

const need = (label: string, placeholder: string): ReqField => ({ key: "need", label, type: "text", required: true, placeholder });
const t = (key: string, label: string, placeholder?: string): ReqField => ({ key, label, type: "text", placeholder });
const n = (key: string, label: string): ReqField => ({ key, label, type: "number" });
const d = (key: string, label: string): ReqField => ({ key, label, type: "date" });
const a = (key: string, label: string, placeholder?: string): ReqField => ({ key, label, type: "textarea", placeholder });
/** Options are written "A|B|C". */
const s = (key: string, label: string, options: string): ReqField => ({ key, label, type: "select", options: options.split("|") });
const m = (key: string, label: string, options: string): ReqField => ({ key, label, type: "multi", options: options.split("|") });

const YES_NO = "Yes|No";
const TIME_OF_DAY = "Morning|Afternoon|Evening|Any time";
const FOR_WHOM = "Myself|Family member|Child|Senior citizen";

export const INDUSTRY_REQUIREMENT_FIELDS: Record<string, ReqField[]> = {
  construction: [need("What needs building", "e.g. Two-floor house, boundary wall"),
    s("workType", "Type of work", "New construction|Renovation|Extension|Repair|Commercial fit-out"), n("plotArea", "Plot or built-up area (sq ft)"), n("floors", "Number of floors"),
    s("materials", "Materials", "Contractor supplies|I supply|To discuss"), s("approvals", "Plans and approvals ready", "Yes|No|Need help"), a("details", "Describe the work")],
  architecture_interiors: [need("What you want designed", "e.g. 3 BHK interiors, office layout"),
    s("spaceType", "Space", "Home|Office|Shop|Restaurant|Clinic|Other"), n("area", "Carpet area (sq ft)"), m("rooms", "Rooms or areas", "Living room|Kitchen|Bedroom|Bathroom|Office cabins|Reception|Whole space"),
    s("style", "Style", "Modern|Contemporary|Traditional|Minimal|Not sure"), s("scope", "You need", "Design only|Design and execution|Consultation"), t("possession", "Possession or start date")],
  building_materials: [need("Material you need", "e.g. Cement, TMT steel, floor tiles"),
    n("quantity", "Quantity"), s("unit", "Unit", "Bags|Tonnes|Sq ft|Pieces|Cubic metres|Litres"), t("brand", "Preferred brand or grade"),
    s("buyerType", "You are", "Home builder|Contractor|Dealer|Company"), s("delivery", "Delivery to site", YES_NO), s("frequency", "Order", "One time|Regular supply")],

  ecommerce_general: [need("Product you're looking for", "e.g. Return gifts, organic honey"),
    n("quantity", "Quantity"), t("variant", "Size, colour or model"), s("purpose", "For", "Personal use|Gifting|Resale|Office"), s("delivery", "Delivery", "Home delivery|Pickup|Either"), a("features", "Must-have features")],
  fashion_apparel: [need("Clothing or accessory", "e.g. Wedding lehenga, school uniforms"),
    s("forWhom", "For", "Women|Men|Kids|Unisex"), t("size", "Sizes"), n("quantity", "Quantity"), t("colour", "Colour or fabric"),
    s("stitching", "Stitching", "Ready-made|Custom stitched|Either"), t("occasion", "Occasion")],
  electronics: [need("Device or appliance", "e.g. Split AC, laptop for video editing"),
    n("quantity", "Quantity"), t("brand", "Preferred brand"), a("specs", "Specifications", "e.g. 16 GB RAM, 1.5 ton, 5 star"),
    s("condition", "Condition", "New|Refurbished|Used|Any"), s("installation", "Installation needed", YES_NO), s("warranty", "Warranty needed", YES_NO)],
  jewellery: [need("Jewellery you want", "e.g. Bridal set, engagement ring"),
    s("metal", "Metal", "Gold|Silver|Platinum|Diamond|Artificial|Not sure"), s("purity", "Purity", "24K|22K|18K|14K|Not sure"), t("weight", "Approximate weight"),
    s("design", "Design", "Ready designs|Custom made|Either"), t("occasion", "Occasion"), s("exchange", "Exchanging old gold", YES_NO)],
  furniture: [need("Furniture you need", "e.g. 6-seater dining table, office chairs"),
    n("quantity", "Quantity"), s("material", "Material", "Solid wood|Engineered wood|Metal|Upholstered|Any"), t("size", "Size or dimensions"), t("colour", "Colour or finish"),
    s("make", "Type", "Ready-made|Custom made|Either"), s("condition", "Condition", "New|Used|Rental")],
  wholesale_distribution: [need("Goods you want in bulk", "e.g. FMCG items, packaging material"),
    n("quantity", "Quantity per order"), t("unit", "Unit", "e.g. cartons, kg"), s("frequency", "Order frequency", "One time|Weekly|Monthly|Quarterly"),
    s("buyerType", "You are", "Retailer|Distributor|Company|Exporter"), s("gstInvoice", "GST invoice needed", YES_NO), s("payment", "Payment terms", "Advance|On delivery|Credit")],

  schools_colleges: [need("Admission or course wanted", "e.g. Class 5 admission, B.Com"),
    s("level", "Level", "Pre-school|Primary|Secondary|Senior secondary|Undergraduate|Postgraduate"), t("board", "Board or university", "e.g. CBSE, ICSE, IB"),
    n("studentAge", "Student's age"), s("medium", "Medium", "English|Hindi|Regional"), m("facilities", "Facilities wanted", "Transport|Hostel|Meals|Sports|Day care"), t("session", "Academic year")],
  coaching_edtech: [need("Subject or exam", "e.g. JEE coaching, spoken English"),
    s("mode", "Mode", "Online|Offline|Hybrid|Home tutor"), s("level", "Student level", "School|College|Working professional|Beginner"), s("batch", "Batch", "One to one|Small group|Regular batch"),
    s("timing", "Preferred time", TIME_OF_DAY), n("hoursPerWeek", "Hours a week"), t("goal", "Goal")],
  corporate_training: [need("Training or certification", "e.g. PMP, sales training for a team"),
    n("people", "Number of people"), s("mode", "Mode", "Online|On-site|Public batch"), s("duration", "Duration", "1 day|2 to 5 days|1 to 4 weeks|Longer"),
    s("certificate", "Certificate required", YES_NO), t("level", "Current skill level"), a("outcomes", "What should they be able to do")],

  hospitals_clinics: [need("Treatment, test or doctor needed", "e.g. Skin specialist, full body check-up"),
    s("patient", "For", FOR_WHOM), n("age", "Patient's age"), s("visit", "Visit", "Clinic visit|Home visit|Video consultation"),
    s("preferredTime", "Preferred time", TIME_OF_DAY), s("urgency", "Urgency", "Emergency|This week|Routine"), t("insurance", "Insurance provider"), a("symptoms", "Symptoms or history", "Only what you're comfortable sharing")],
  dental: [need("Dental treatment needed", "e.g. Tooth pain, braces, cleaning"),
    m("treatment", "Treatment", "Check-up|Cleaning|Filling|Root canal|Braces or aligners|Extraction|Implant|Whitening|Not sure"),
    s("patient", "For", FOR_WHOM), n("age", "Patient's age"), s("pain", "In pain now", YES_NO), s("preferredTime", "Preferred time", TIME_OF_DAY), t("insurance", "Insurance provider")],
  fitness_wellness: [need("What you're looking for", "e.g. Gym near home, yoga trainer"),
    s("kind", "Type", "Gym|Yoga|Zumba or dance|Personal trainer|Physiotherapy|Diet plan"), t("goal", "Goal", "e.g. weight loss, strength"), s("where", "Where", "At their centre|At my home|Online"),
    s("timing", "Preferred time", TIME_OF_DAY), s("trainerGender", "Trainer preference", "Any|Female|Male"), s("plan", "Plan", "Trial|Monthly|Quarterly|Yearly")],
  healthtech: [need("Product or solution needed", "e.g. Clinic management software"),
    s("buyerType", "You are", "Hospital|Clinic|Lab|Pharmacy|Individual"), n("users", "Number of users"), a("features", "Features needed"), t("currentSystem", "What you use now"), s("demo", "Want a demo", YES_NO)],

  banking_fintech: [need("Financial service needed", "e.g. Home loan, business account"),
    s("product", "Product", "Home loan|Personal loan|Business loan|Car loan|Account|Credit card|Payments"), n("amount", "Amount needed (₹)"), s("employment", "You are", "Salaried|Self-employed|Business owner|Student"),
    n("monthlyIncome", "Monthly income (₹)"), t("tenure", "Repayment period")],
  insurance: [need("Cover you want", "e.g. Family health insurance"),
    s("type", "Insurance type", "Health|Life|Motor|Home|Travel|Business"), n("members", "People to cover"), n("eldestAge", "Age of eldest member"), n("sumInsured", "Cover amount (₹)"),
    s("existing", "Existing policy", "None|Renewing|Porting")],
  financial_advisory: [need("Advice you want", "e.g. Retirement planning"),
    s("goal", "Goal", "Wealth creation|Retirement|Child's education|Tax saving|Debt planning"), s("horizon", "Horizon", "Under 3 years|3 to 7 years|Over 7 years"),
    n("monthlyInvest", "You can invest monthly (₹)"), s("risk", "Risk comfort", "Low|Medium|High")],
  accounting: [need("Accounting help needed", "e.g. GST filing, company registration"),
    m("services", "Services", "Income tax return|GST|Bookkeeping|Audit|Company registration|Payroll"), s("entity", "You are", "Individual|Proprietor|Partnership|Private limited|LLP"),
    t("turnover", "Annual turnover"), s("frequency", "Needed", "One time|Monthly|Yearly")],

  automobile_dealership: [need("Vehicle you want", "e.g. Compact SUV, scooter"),
    s("vehicleType", "Type", "Hatchback|Sedan|SUV|MUV|Two-wheeler|Commercial vehicle"), t("model", "Preferred brand or model"), s("condition", "Condition", "New|Used|Certified pre-owned|Any"),
    s("fuel", "Fuel", "Petrol|Diesel|CNG|Electric|Hybrid|Any"), s("transmission", "Transmission", "Manual|Automatic|Any"), s("finance", "Need a loan", YES_NO), s("exchange", "Exchanging a vehicle", YES_NO), s("testDrive", "Want a test drive", YES_NO)],
  ev: [need("Electric vehicle or service", "e.g. E-scooter, home charger"),
    s("vehicleType", "Type", "Scooter|Motorcycle|Car|Three-wheeler|Charger|Fleet"), n("dailyKm", "Kilometres a day"), s("charging", "Home charging available", YES_NO), n("quantity", "Quantity"), s("finance", "Need a loan", YES_NO)],
  vehicle_rentals_logistics: [need("Transport or rental needed", "e.g. House shifting, taxi to airport"),
    s("service", "Service", "Self-drive rental|Cab with driver|Packers and movers|Goods transport|Employee transport"), t("from", "Pickup point"), t("to", "Drop point"), d("date", "Date"),
    n("passengers", "Passengers"), t("load", "Goods or load size"), s("trip", "Trip", "One way|Round trip|Monthly contract")],

  hotels_resorts: [need("Stay or venue needed", "e.g. 2 rooms in Goa, banquet hall"),
    d("checkIn", "Check-in or event date"), n("nights", "Nights"), n("guests", "Guests"), n("rooms", "Rooms"), s("category", "Category", "Budget|3 star|4 star|5 star|Any"),
    m("amenities", "Must have", "Breakfast|Pool|Parking|Banquet hall|Pet friendly|Wi-Fi")],
  restaurants_cafes: [need("Food or catering needed", "e.g. Birthday cake, caterer for a wedding"),
    s("service", "Service", "Catering|Party booking|Bulk order|Tiffin service|Cake or bakery"), n("guests", "Number of people"), d("date", "Date"),
    m("cuisine", "Cuisine", "North Indian|South Indian|Chinese|Continental|Desserts|Snacks"), s("diet", "Food", "Vegetarian|Non-vegetarian|Both|Jain|Vegan"), s("serving", "Serving staff", YES_NO)],
  travel_tourism: [need("Trip or booking needed", "e.g. 5-day Kerala package"),
    t("from", "Travelling from"), t("to", "Destination"), d("date", "Start date"), n("days", "Days"), n("adults", "Adults"), n("children", "Children"),
    m("include", "Include", "Flights|Train|Hotel|Local transport|Sightseeing|Visa|Meals"), s("tripType", "Trip", "Family|Honeymoon|Friends|Business|Pilgrimage")],

  saas: [need("Software you need", "e.g. CRM for a sales team"),
    n("users", "Number of users"), a("features", "Must-have features"), t("currentTool", "Tool you use now"), t("integrations", "Must connect with"), s("billing", "Billing", "Monthly|Yearly|One time"), s("demo", "Want a demo", YES_NO)],
  mobile_apps: [need("App you need", "e.g. Delivery app for my shop"),
    m("platform", "Platform", "Android|iOS|Web"), s("stage", "Stage", "Idea only|Designs ready|Existing app"), a("features", "Main features"), s("support", "Ongoing support", YES_NO), t("reference", "An app you like")],
  it_digital_services: [need("IT or digital work needed", "e.g. Company website, cloud migration"),
    m("services", "Services", "Website|App development|Digital marketing|SEO|Cloud|Cybersecurity|IT support|Data and AI"), s("engagement", "Engagement", "One project|Monthly retainer|Hire developers"),
    t("companySize", "Your company size"), t("tech", "Preferred technology"), a("scope", "Describe the work")],

  consulting_legal: [need("Legal or consulting help", "e.g. Property agreement review"),
    s("area", "Area", "Property|Business and contracts|Family|Criminal|Labour|Intellectual property|Strategy consulting"), s("clientType", "You are", "Individual|Startup|Company"),
    s("meeting", "Meet", "In person|Online|Either"), s("urgency", "Urgency", "Urgent|This month|Flexible"), a("matter", "Brief background", "Avoid names and sensitive details")],
  recruitment: [need("Role you want to fill", "e.g. Sales executives, accountant"),
    n("openings", "Openings"), s("experience", "Experience", "Fresher|1 to 3 years|3 to 7 years|7+ years"), s("jobType", "Job type", "Full time|Part time|Contract|Internship"), t("skills", "Key skills"), t("salary", "Salary offered")],
  manufacturing_industrial: [need("Part, product or job work", "e.g. CNC machined parts"),
    n("quantity", "Quantity"), t("unit", "Unit"), t("material", "Material or grade"), a("specs", "Specifications"), s("drawing", "Drawing or sample available", YES_NO), s("certification", "Certification", "ISO|BIS|CE|None needed"), s("frequency", "Order", "One time|Repeat")],
  enterprise_business_services: [need("Business service needed", "e.g. Office housekeeping, payroll outsourcing"),
    n("employees", "Employees at your company"), s("contract", "Contract", "One time|Monthly|Annual"), n("sites", "Number of locations"), a("scope", "Scope of work")],

  events_entertainment: [need("Event or service needed", "e.g. Wedding photographer, DJ for a party"),
    s("eventType", "Event", "Wedding|Birthday|Corporate|Concert|Festival|Sports"), m("services", "Services", "Planning|Decoration|Photography|Video|DJ or music|Anchor|Catering|Venue"),
    d("date", "Event date"), n("guests", "Guests"), t("venue", "Venue, if booked"), n("hours", "Hours")],
  gaming: [need("What you need", "e.g. Game development, tournament organiser"),
    s("service", "Service", "Game development|Tournament|Gaming zone booking|Hardware"), m("platform", "Platform", "Mobile|PC|Console|VR"), n("players", "Players"), d("date", "Date")],
  influencer_fashion_lifestyle: [need("Beauty, style or creator service", "e.g. Bridal makeup, influencer for a launch"),
    s("service", "Service", "Makeup|Hair|Salon|Styling|Influencer promotion|Modelling"), d("date", "Date"), n("people", "Number of people"), s("where", "Where", "At their studio|At my venue|Online"), t("platform", "Social platform, for promotions")],

  home_improvement: [need("Home work needed", "e.g. Modular kitchen, waterproofing"),
    s("work", "Work", "Modular kitchen|Wardrobes|Painting|Flooring|False ceiling|Waterproofing|Full renovation"), s("home", "Home type", "1 BHK|2 BHK|3 BHK|4+ BHK|Villa|Office"), n("area", "Area (sq ft)"),
    s("occupied", "Living there now", YES_NO), d("start", "Start date"), a("details", "Describe the work")],
  trade_services: [need("Service needed", "e.g. Leaking tap, AC not cooling"),
    s("service", "Service", "Plumbing|Electrical|Cleaning|Pest control|AC repair|Appliance repair|Carpentry|Painting"), s("property", "At", "Home|Office|Shop"), s("urgency", "Urgency", "Emergency|Today|This week|Flexible"),
    s("preferredTime", "Preferred time", TIME_OF_DAY), s("frequency", "Needed", "One time|Monthly contract|Annual contract"), a("problem", "Describe the problem")],
  security_landscaping: [need("Service needed", "e.g. Night guard, garden maintenance"),
    s("service", "Service", "Security guards|CCTV|Garden maintenance|Landscaping"), s("site", "Site", "Home|Society|Office|Factory|Event"), n("people", "Guards or staff needed"), s("shift", "Shift", "Day|Night|24 hours"), s("contract", "Contract", "One time|Monthly|Annual"), n("area", "Area (sq ft)")],

  agriculture_energy: [need("What you need", "e.g. Rooftop solar, drip irrigation"),
    s("category", "Category", "Solar|Irrigation|Seeds and inputs|Machinery|Produce supply|Biogas"), t("capacity", "Capacity or land size", "e.g. 5 kW, 2 acres"), n("quantity", "Quantity"), s("subsidy", "Want help with subsidy", YES_NO), n("monthlyBill", "Monthly electricity bill (₹)")],
  telecom: [need("Connection or service needed", "e.g. Office broadband"),
    s("service", "Service", "Broadband|Leased line|Mobile plans|Intercom|Networking"), t("speed", "Speed needed"), n("connections", "Connections"), s("use", "For", "Home|Office"), s("provider", "Switching from another provider", YES_NO)],
  ngo_nonprofit: [need("How can they help", "e.g. Donation pickup, volunteers for a drive"),
    s("kind", "Type", "Donation|Volunteering|CSR partnership|Help needed|Awareness campaign"), t("cause", "Cause"), n("people", "People involved"), d("date", "Date")],
  subscriptions_marketplaces: [need("Subscription or marketplace service", "e.g. Daily milk delivery"),
    s("frequency", "Frequency", "Daily|Weekly|Monthly|Yearly"), n("quantity", "Quantity"), s("delivery", "Delivery", YES_NO), s("trial", "Want a trial first", YES_NO)],
  other: [need("What you need", "Say it in a few words"), a("details", "Describe it in detail"), n("quantity", "Quantity")],
};

export const requirementFieldsForIndustry = (id?: string | null): ReqField[] | null => (id ? INDUSTRY_REQUIREMENT_FIELDS[id] ?? null : null);

/** Keeps only this kind's fields, with real option values; the need itself must be there. */
export function cleanIndustryFields(industryId: string, fields: Record<string, unknown>): { clean: Record<string, unknown>; problems: string[] } {
  const clean: Record<string, unknown> = {};
  const problems: string[] = [];
  for (const f of requirementFieldsForIndustry(industryId) ?? []) {
    const raw = fields?.[f.key];
    const text = Array.isArray(raw) ? raw.join(", ") : raw == null ? "" : String(raw).trim();
    if (!text) { if (f.required) problems.push(`"${f.label}" is required.`); continue; }
    if (f.type === "number") {
      const num = Number(text);
      if (Number.isFinite(num) && num >= 0) clean[f.key] = num; else problems.push(`"${f.label}" must be a number.`);
    } else if (f.type === "select") {
      if (f.options!.includes(text)) clean[f.key] = text; else problems.push(`"${f.label}" has a choice that isn't on the list.`);
    } else if (f.type === "multi") {
      const picked = text.split(",").map((x) => x.trim()).filter(Boolean);
      if (picked.every((x) => f.options!.includes(x))) clean[f.key] = [...new Set(picked)].join(", "); else problems.push(`"${f.label}" has a choice that isn't on the list.`);
    } else clean[f.key] = text.slice(0, f.type === "textarea" ? 1000 : 160);
  }
  return { clean, problems };
}

/** Label and value for each detail filled in, for the requirement's own page. */
export function requirementDetails(industryId: string | null | undefined, fields: Record<string, unknown>) {
  return (requirementFieldsForIndustry(industryId) ?? [])
    .filter((f) => f.key !== "need" && fields?.[f.key] !== undefined)
    .map((f) => ({ label: f.label, value: String(fields[f.key]) }));
}

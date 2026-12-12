/**
 * Location eligibility: can a candidate based in one country take a given posting?
 *
 * Deterministic and offline: country names, common aliases, regions (EU, APAC, LATAM…) and major
 * cities. It reads the posting's location text (plus a per-source default, e.g. Arbeitnow lists
 * German cities without the country) and returns one of:
 *   local              the job is in the candidate's country
 *   remote             remote, open to the candidate's country (worldwide, their region, or no limit stated)
 *   remote_restricted  remote, but limited to other countries/regions ("US only", "Europe")
 *   abroad             on-site or hybrid in another country
 *   unknown            no usable location
 */

export type Eligibility = "local" | "remote" | "remote_restricted" | "abroad" | "unknown";
export type EligibilityInfo = { status: Eligibility; eligible: boolean; label: string };

type Country = { code: string; name: string; aliases: string[]; cities: string[] };

const C: Country[] = [
  {
    code: "IN",
    name: "India",
    aliases: ["india", "bharat"],
    cities: ["bengaluru", "bangalore", "mumbai", "bombay", "delhi", "new delhi", "ncr", "delhi ncr", "gurugram", "gurgaon", "noida", "greater noida", "hyderabad", "chennai", "madras", "pune", "kolkata", "calcutta", "ahmedabad", "jaipur", "kochi", "cochin", "trivandrum", "thiruvananthapuram", "coimbatore", "indore", "chandigarh", "mohali", "lucknow", "bhubaneswar", "nagpur", "vadodara", "surat", "visakhapatnam", "mysuru", "mysore", "mangalore", "goa", "faridabad", "ghaziabad", "navi mumbai", "thane", "gandhinagar", "kanpur", "gorakhpur", "jodhpur", "karnataka", "maharashtra", "telangana", "tamil nadu", "haryana", "uttar pradesh", "kerala", "gujarat", "west bengal", "rajasthan"],
  },
  { code: "US", name: "the US", aliases: ["united states", "usa", "u.s.", "u.s.a", "us", "america"], cities: ["new york", "nyc", "san francisco", "sf", "seattle", "austin", "boston", "chicago", "los angeles", "denver", "atlanta", "miami", "dallas", "houston", "san jose", "palo alto", "mountain view", "washington dc", "portland", "philadelphia", "san diego", "california", "texas", "new jersey", "virginia", "colorado", "utah", "salt lake city", "pittsburgh", "raleigh", "minneapolis", "phoenix", "nashville"] },
  { code: "CA", name: "Canada", aliases: ["canada"], cities: ["toronto", "vancouver", "montreal", "ottawa", "calgary", "waterloo", "ontario", "quebec", "british columbia"] },
  { code: "GB", name: "the UK", aliases: ["united kingdom", "uk", "u.k.", "great britain", "england", "scotland", "wales"], cities: ["london", "manchester", "edinburgh", "glasgow", "bristol", "cambridge", "oxford", "leeds", "birmingham", "belfast"] },
  { code: "IE", name: "Ireland", aliases: ["ireland"], cities: ["dublin", "cork", "galway"] },
  { code: "DE", name: "Germany", aliases: ["germany", "deutschland"], cities: ["berlin", "munich", "münchen", "muenchen", "hamburg", "frankfurt", "cologne", "köln", "koeln", "stuttgart", "düsseldorf", "duesseldorf", "dusseldorf", "leipzig", "dresden", "hannover", "hanover", "nürnberg", "nuremberg", "bremen", "essen", "dortmund", "bonn", "karlsruhe", "mannheim", "heidelberg", "münster", "muenster", "oldenburg", "kiel", "freiburg", "augsburg", "aachen", "potsdam", "regensburg", "wiesbaden", "mainz", "bochum", "würzburg", "ulm", "darmstadt", "bavaria", "bayern", "nrw", "baden-württemberg", "hessen", "sachsen"] },
  { code: "NL", name: "the Netherlands", aliases: ["netherlands", "holland", "nederland"], cities: ["amsterdam", "rotterdam", "utrecht", "the hague", "den haag", "eindhoven", "groningen", "leiden", "delft"] },
  { code: "FR", name: "France", aliases: ["france"], cities: ["paris", "lyon", "marseille", "toulouse", "nantes", "lille", "bordeaux", "nice"] },
  { code: "ES", name: "Spain", aliases: ["spain", "españa"], cities: ["madrid", "barcelona", "valencia", "seville", "malaga"] },
  { code: "PT", name: "Portugal", aliases: ["portugal"], cities: ["lisbon", "lisboa", "porto"] },
  { code: "IT", name: "Italy", aliases: ["italy", "italia"], cities: ["milan", "milano", "rome", "roma", "turin", "torino"] },
  { code: "CH", name: "Switzerland", aliases: ["switzerland", "schweiz"], cities: ["zurich", "zürich", "geneva", "basel", "bern", "lausanne"] },
  { code: "AT", name: "Austria", aliases: ["austria", "österreich"], cities: ["vienna", "wien", "graz", "linz", "salzburg"] },
  { code: "PL", name: "Poland", aliases: ["poland", "polska"], cities: ["warsaw", "warszawa", "krakow", "kraków", "wroclaw", "wrocław", "gdansk", "poznan"] },
  { code: "SE", name: "Sweden", aliases: ["sweden"], cities: ["stockholm", "gothenburg", "malmö", "malmo"] },
  { code: "DK", name: "Denmark", aliases: ["denmark"], cities: ["copenhagen", "aarhus"] },
  { code: "NO", name: "Norway", aliases: ["norway"], cities: ["oslo", "bergen"] },
  { code: "FI", name: "Finland", aliases: ["finland"], cities: ["helsinki", "espoo", "tampere"] },
  { code: "BE", name: "Belgium", aliases: ["belgium"], cities: ["brussels", "antwerp", "ghent"] },
  { code: "CZ", name: "Czechia", aliases: ["czech republic", "czechia"], cities: ["prague", "brno"] },
  { code: "RO", name: "Romania", aliases: ["romania"], cities: ["bucharest", "cluj"] },
  { code: "GR", name: "Greece", aliases: ["greece"], cities: ["athens", "thessaloniki"] },
  { code: "TR", name: "Turkey", aliases: ["turkey", "türkiye", "turkiye"], cities: ["istanbul", "ankara", "izmir"] },
  { code: "IL", name: "Israel", aliases: ["israel"], cities: ["tel aviv", "jerusalem", "haifa"] },
  { code: "AE", name: "the UAE", aliases: ["united arab emirates", "uae"], cities: ["dubai", "abu dhabi"] },
  { code: "SA", name: "Saudi Arabia", aliases: ["saudi arabia", "ksa"], cities: ["riyadh", "jeddah"] },
  { code: "QA", name: "Qatar", aliases: ["qatar"], cities: ["doha"] },
  { code: "KW", name: "Kuwait", aliases: ["kuwait"], cities: ["kuwait city"] },
  { code: "OM", name: "Oman", aliases: ["oman"], cities: ["muscat"] },
  { code: "BH", name: "Bahrain", aliases: ["bahrain"], cities: ["manama"] },
  { code: "BT", name: "Bhutan", aliases: ["bhutan"], cities: ["thimphu"] },
  { code: "SG", name: "Singapore", aliases: ["singapore"], cities: [] },
  { code: "MY", name: "Malaysia", aliases: ["malaysia"], cities: ["kuala lumpur", "penang"] },
  { code: "ID", name: "Indonesia", aliases: ["indonesia"], cities: ["jakarta", "bali"] },
  { code: "PH", name: "the Philippines", aliases: ["philippines"], cities: ["manila", "cebu"] },
  { code: "VN", name: "Vietnam", aliases: ["vietnam", "viet nam"], cities: ["ho chi minh", "hanoi"] },
  { code: "TH", name: "Thailand", aliases: ["thailand"], cities: ["bangkok"] },
  { code: "JP", name: "Japan", aliases: ["japan"], cities: ["tokyo", "osaka", "kyoto"] },
  { code: "KR", name: "South Korea", aliases: ["south korea", "korea"], cities: ["seoul"] },
  { code: "CN", name: "China", aliases: ["china"], cities: ["beijing", "shanghai", "shenzhen", "guangzhou", "hangzhou"] },
  { code: "HK", name: "Hong Kong", aliases: ["hong kong"], cities: [] },
  { code: "TW", name: "Taiwan", aliases: ["taiwan"], cities: ["taipei"] },
  { code: "AU", name: "Australia", aliases: ["australia"], cities: ["sydney", "melbourne", "brisbane", "perth", "adelaide", "canberra"] },
  { code: "NZ", name: "New Zealand", aliases: ["new zealand"], cities: ["auckland", "wellington"] },
  { code: "BR", name: "Brazil", aliases: ["brazil", "brasil"], cities: ["são paulo", "sao paulo", "rio de janeiro", "belo horizonte", "curitiba"] },
  { code: "MX", name: "Mexico", aliases: ["mexico", "méxico"], cities: ["mexico city", "guadalajara", "monterrey"] },
  { code: "AR", name: "Argentina", aliases: ["argentina"], cities: ["buenos aires"] },
  { code: "CO", name: "Colombia", aliases: ["colombia"], cities: ["bogota", "bogotá", "medellin", "medellín"] },
  { code: "CL", name: "Chile", aliases: ["chile"], cities: ["santiago"] },
  { code: "ZA", name: "South Africa", aliases: ["south africa"], cities: ["cape town", "johannesburg"] },
  { code: "NG", name: "Nigeria", aliases: ["nigeria"], cities: ["lagos", "abuja"] },
  { code: "KE", name: "Kenya", aliases: ["kenya"], cities: ["nairobi"] },
  { code: "EG", name: "Egypt", aliases: ["egypt"], cities: ["cairo"] },
  { code: "PK", name: "Pakistan", aliases: ["pakistan"], cities: ["karachi", "lahore", "islamabad"] },
  { code: "BD", name: "Bangladesh", aliases: ["bangladesh"], cities: ["dhaka"] },
  { code: "LK", name: "Sri Lanka", aliases: ["sri lanka"], cities: ["colombo"] },
  { code: "NP", name: "Nepal", aliases: ["nepal"], cities: ["kathmandu"] },
  { code: "UA", name: "Ukraine", aliases: ["ukraine"], cities: ["kyiv", "kiev", "lviv"] },
  { code: "EE", name: "Estonia", aliases: ["estonia"], cities: ["tallinn"] },
  { code: "LT", name: "Lithuania", aliases: ["lithuania"], cities: ["vilnius"] },
  { code: "HU", name: "Hungary", aliases: ["hungary"], cities: ["budapest"] },
  { code: "RS", name: "Serbia", aliases: ["serbia"], cities: ["belgrade"] },
  { code: "BG", name: "Bulgaria", aliases: ["bulgaria"], cities: ["sofia"] },
  { code: "HR", name: "Croatia", aliases: ["croatia"], cities: ["zagreb"] },
  { code: "CY", name: "Cyprus", aliases: ["cyprus"], cities: ["limassol", "nicosia"] },
  { code: "MT", name: "Malta", aliases: ["malta"], cities: ["valletta"] },
  { code: "LU", name: "Luxembourg", aliases: ["luxembourg"], cities: [] },
];

const EU = ["DE", "NL", "FR", "ES", "PT", "IT", "AT", "PL", "SE", "DK", "FI", "BE", "CZ", "RO", "GR", "IE", "EE", "LT", "HU", "BG", "HR", "CY", "MT", "LU"];
const EUROPE = [...EU, "GB", "CH", "NO", "UA", "RS", "TR"];
const APAC = ["IN", "BT", "SG", "MY", "ID", "PH", "VN", "TH", "JP", "KR", "CN", "HK", "TW", "AU", "NZ", "PK", "BD", "LK", "NP"];
const ASIA = APAC.filter((c) => c !== "AU" && c !== "NZ").concat(["AE", "SA", "IL"]);
const REGIONS: { re: RegExp; countries: string[]; name?: string }[] = [
  { re: /\b(eu|european union|europe|european|eea|cet|cest)\b/, countries: EUROPE, name: "Europe" },
  { name: "EMEA", re: /\bemea\b/, countries: [...EUROPE, "AE", "SA", "IL", "EG", "ZA", "NG", "KE"] },
  { name: "DACH", re: /\b(dach)\b/, countries: ["DE", "AT", "CH"] },
  { name: "APAC", re: /\b(apac|asia[- ]pacific|asia)\b/, countries: [...APAC, ...ASIA] },
  { re: /\b(south asia|ist|indian standard time)\b/, countries: ["IN", "PK", "BD", "LK", "NP", "BT"] },
  { name: "LATAM", re: /\b(latam|latin america|south america|central america)\b/, countries: ["BR", "MX", "AR", "CO", "CL"] },
  { name: "North America", re: /\b(north america|americas|est|pst|cst|mst|us time ?zones?|usa time ?zones?)\b/, countries: ["US", "CA", "MX"] },
  { name: "Gulf", re: /\b(middle east|mena|gcc|gulf)\b/, countries: ["AE", "SA", "QA", "KW", "OM", "BH", "IL", "EG", "TR"] },
  { name: "Africa", re: /\b(africa)\b/, countries: ["ZA", "NG", "KE", "EG"] },
];
const WORLDWIDE = /\b(worldwide|world ?wide|anywhere|global(ly)?|international|any (country|location|time ?zone)|all countries|fully remote)\b/;

/** Per-source default country when a posting only names a city we don't know. */
const SOURCE_COUNTRY: Record<string, string> = { arbeitnow: "DE" };

const byCode = new Map(C.map((c) => [c.code, c]));
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// Long names first so "new delhi" wins over "delhi", "navi mumbai" over "mumbai". Short aliases
// (US, UK, UAE, NYC…) only count in capitals, so "us" in a sentence is ignored.
const TERMS: { re: RegExp; code: string; city: boolean }[] = C.flatMap((c) => [
  ...c.aliases.map((a) => ({ a, code: c.code, city: false })),
  ...c.cities.map((a) => ({ a, code: c.code, city: true })),
])
  .sort((x, y) => y.a.length - x.a.length)
  .map(({ a, code, city }) => {
    const short = a.replace(/\./g, "").length <= 3;
    const word = short ? esc(a.toUpperCase()) : esc(a);
    return { re: new RegExp(`(^|[^\\p{L}])${word}(?=$|[^\\p{L}])`, short ? "u" : "iu"), code, city };
  });

export function countryName(code: string): string {
  return byCode.get(code)?.name ?? code;
}
/** Short form for pills: "India", "Germany", "US". */
export function countryShort(code: string): string {
  return countryName(code).replace(/^the /, "");
}

/** Countries named in a free-text location. Short aliases ("US", "UK") must be uppercase in the source. */
export function countriesIn(text: string): Set<string> {
  const found = new Set<string>();
  if (!text) return found;
  for (const t of TERMS) if (t.re.test(text)) found.add(t.code);
  return found;
}

function regionsIn(text: string): Set<string> & { names: string[] } {
  const lower = text.toLowerCase();
  const out = Object.assign(new Set<string>(), { names: [] as string[] });
  for (const r of REGIONS)
    if (r.re.test(lower)) {
      r.countries.forEach((c) => out.add(c));
      if (r.name) out.names.push(r.name);
    }
  return out;
}

/** Decide whether a candidate in `home` can take the posting, and how to label it. */
export function eligibility(home: string, p: { location: string; remote: boolean; source: string; country?: string | null }): EligibilityInfo {
  const text = (p.location ?? "").trim();
  const lower = text.toLowerCase();
  const named = countriesIn(text);
  if (p.country && byCode.has(p.country.toUpperCase())) named.add(p.country.toUpperCase());
  const regions = regionsIn(text);
  const worldwide = WORLDWIDE.test(lower);
  const homeName = countryShort(home);

  if (named.has(home)) return { status: p.remote ? "remote" : "local", eligible: true, label: p.remote ? `Remote · ${homeName}` : homeName };
  if (p.remote) {
    if (worldwide || regions.has(home)) return { status: "remote", eligible: true, label: worldwide ? "Remote · worldwide" : `Remote · open to ${homeName}` };
    if (named.size || regions.size) {
      const where = named.size ? [...named].slice(0, 2).map(countryShort).join(", ") : regions.names.slice(0, 2).join(", ") || "other regions";
      return { status: "remote_restricted", eligible: false, label: `Remote · ${where} only` };
    }
    // A source-default country (Arbeitnow → Germany) usually means "remote within that country".
    const def = SOURCE_COUNTRY[p.source];
    if (def && def !== home) {
      if (lower && lower !== "remote") return { status: "remote_restricted", eligible: false, label: `Remote · ${countryShort(def)} only` };
      // e.g. Arbeitnow "Remote" with no region: often residence-restricted, so rank below confirmed ones.
      return { status: "unknown", eligible: true, label: "Remote · region not stated" };
    }
    return { status: "remote", eligible: true, label: "Remote" };
  }
  if (worldwide) return { status: "remote", eligible: true, label: "Remote · worldwide" };
  const where = named.size ? [...named][0]! : regions.size ? null : (lower ? SOURCE_COUNTRY[p.source] : undefined) ?? null;
  if (where && where !== home) return { status: "abroad", eligible: false, label: `On-site · ${countryShort(where)}` };
  if (regions.size && !regions.has(home)) return { status: "abroad", eligible: false, label: `On-site · ${regions.names[0] ?? "abroad"}` };
  return { status: "unknown", eligible: true, label: "" };
}

/** Sort weight: lower first. Eligible-and-known, then unknown, then outside the home country. */
export function eligibilityTier(status: Eligibility): number {
  return status === "local" || status === "remote" ? 0 : status === "unknown" ? 1 : 2;
}

/**
 * The candidate's home country from resume text: the country (or its cities) named most often near
 * the top (contact details), else anywhere. Null when the resume names none.
 */
export function homeFromResume(text: string): string | null {
  if (!text) return null;
  const head = text.slice(0, 700);
  const score = new Map<string, number>();
  const add = (chunk: string, w: number) => {
    for (const t of TERMS) if (t.re.test(chunk)) score.set(t.code, (score.get(t.code) ?? 0) + w * (t.city ? 1 : 1.5));
  };
  add(head, 3);
  add(text.slice(0, 6000), 1);
  if (/(\+91|\b91[-\s]?\d{10}\b)/.test(head)) score.set("IN", (score.get("IN") ?? 0) + 4);
  if (/\+1[\s-(]\d{3}/.test(head)) score.set("US", (score.get("US") ?? 0) + 2);
  if (/\+44\s?\d/.test(head)) score.set("GB", (score.get("GB") ?? 0) + 3);
  if (/\+49\s?\d/.test(head)) score.set("DE", (score.get("DE") ?? 0) + 3);
  const best = [...score.entries()].sort((a, b) => b[1] - a[1])[0];
  return best && best[1] >= 3 ? best[0] : null;
}

/** IANA time zone → country, for users without a location in their resume. */
const TZ: Record<string, string> = {
  "Asia/Calcutta": "IN", "Asia/Kolkata": "IN", "America/New_York": "US", "America/Chicago": "US", "America/Denver": "US", "America/Los_Angeles": "US", "America/Phoenix": "US",
  "America/Toronto": "CA", "America/Vancouver": "CA", "Europe/London": "GB", "Europe/Dublin": "IE", "Europe/Berlin": "DE", "Europe/Amsterdam": "NL", "Europe/Paris": "FR",
  "Europe/Madrid": "ES", "Europe/Lisbon": "PT", "Europe/Rome": "IT", "Europe/Zurich": "CH", "Europe/Vienna": "AT", "Europe/Warsaw": "PL", "Europe/Stockholm": "SE",
  "Europe/Copenhagen": "DK", "Europe/Oslo": "NO", "Europe/Helsinki": "FI", "Europe/Brussels": "BE", "Europe/Prague": "CZ", "Europe/Istanbul": "TR", "Asia/Dubai": "AE",
  "Asia/Singapore": "SG", "Asia/Tokyo": "JP", "Asia/Seoul": "KR", "Asia/Shanghai": "CN", "Asia/Hong_Kong": "HK", "Australia/Sydney": "AU", "Australia/Melbourne": "AU",
  "Pacific/Auckland": "NZ", "America/Sao_Paulo": "BR", "America/Mexico_City": "MX", "Africa/Lagos": "NG", "Africa/Johannesburg": "ZA", "Asia/Karachi": "PK", "Asia/Dhaka": "BD",
  "Asia/Colombo": "LK", "Asia/Kathmandu": "NP", "Asia/Manila": "PH", "Asia/Jakarta": "ID", "Asia/Kuala_Lumpur": "MY", "Asia/Bangkok": "TH",
};
export function homeFromTimeZone(tz: string | undefined): string | null {
  return tz ? (TZ[tz] ?? null) : null;
}

/** Is the user asking to see jobs abroad / open to relocating? (Explicit place names count too.) */
const RELOCATE =
  /\b(relocat\w*|abroad|overseas|outside (of )?(my|the|this)? ?(country|india|region)|any (country|location|where)|anywhere|worldwide|international(ly)?|visa sponsor\w*|willing to move|open to move|move to|all (jobs|postings|countries|locations)|every (country|location)|global(ly)?)\b/i;
export function wantsAbroad(message: string, home: string | null): boolean {
  if (RELOCATE.test(message)) return true;
  if (!home) return false;
  const named = countriesIn(message);
  return [...named].some((c) => c !== home);
}

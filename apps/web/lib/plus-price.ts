import { getHomeChoice, timeZone } from "./home";

/**
 * What ChatGPT Plus roughly costs where the viewer is, in their currency (checked 13 Dec 2026):
 * India ₹1,999 incl. GST; UK £20 incl. VAT; euro countries about €23 incl. VAT; US $20 before sales tax.
 * Elsewhere OpenAI bills about US$20 plus local tax, so we say that rather than guess a converted figure.
 * Update these when OpenAI changes its prices.
 */
const EURO = new Set(["DE", "FR", "NL", "IE", "ES", "PT", "IT", "AT", "BE", "FI", "GR", "LU", "SK", "SI", "EE", "LV", "LT", "MT", "CY", "HR"]);

function countryFromTimeZone(tz: string | undefined): string | null {
  if (!tz) return null;
  if (/^Asia\/(Kolkata|Calcutta)$/.test(tz)) return "IN";
  if (tz === "Europe/London") return "GB";
  const eu: Record<string, string> = {
    "Europe/Berlin": "DE", "Europe/Paris": "FR", "Europe/Amsterdam": "NL", "Europe/Dublin": "IE", "Europe/Madrid": "ES", "Europe/Lisbon": "PT",
    "Europe/Rome": "IT", "Europe/Vienna": "AT", "Europe/Brussels": "BE", "Europe/Helsinki": "FI", "Europe/Athens": "GR",
  };
  if (eu[tz]) return eu[tz]!;
  if (/^America\/(New_York|Chicago|Denver|Los_Angeles|Phoenix|Anchorage|Detroit|Indiana|Boise)/.test(tz) || tz === "Pacific/Honolulu") return "US";
  return null;
}

export function viewerCountry(): string | null {
  return getHomeChoice() ?? countryFromTimeZone(timeZone());
}

export function chatGptPlusPrice(country = viewerCountry()): string {
  if (country === "IN") return "₹1,999 a month";
  if (country === "GB") return "£20 a month";
  if (country && EURO.has(country)) return "about €23 a month";
  if (country === "US") return "$20 a month plus tax";
  return "about US$20 a month plus local tax";
}

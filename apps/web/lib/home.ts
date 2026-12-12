/**
 * The user's own choice of where they work from (overrides resume / time-zone detection).
 * Kept per browser; sent to the API as x-home-country.
 */
const KEY = "hirelens.homeCountry";

export const COUNTRIES: [string, string][] = [
  ["IN", "India"], ["US", "United States"], ["GB", "United Kingdom"], ["CA", "Canada"], ["DE", "Germany"], ["NL", "Netherlands"],
  ["FR", "France"], ["IE", "Ireland"], ["ES", "Spain"], ["PT", "Portugal"], ["IT", "Italy"], ["PL", "Poland"], ["CH", "Switzerland"],
  ["SE", "Sweden"], ["AE", "UAE"], ["SG", "Singapore"], ["AU", "Australia"], ["NZ", "New Zealand"], ["JP", "Japan"], ["BR", "Brazil"],
  ["MX", "Mexico"], ["ZA", "South Africa"], ["NG", "Nigeria"], ["PK", "Pakistan"], ["BD", "Bangladesh"], ["PH", "Philippines"],
];

export function getHomeChoice(): string | null {
  try {
    return window.localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export function setHomeChoice(code: string | null) {
  try {
    if (code) window.localStorage.setItem(KEY, code);
    else window.localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}

export function timeZone(): string | undefined {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    return undefined;
  }
}

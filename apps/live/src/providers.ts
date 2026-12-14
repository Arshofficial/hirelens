import { chromium, type Browser } from "playwright-core";

/**
 * Where a Live Apply browser runs, tried in order (LIVE_PROVIDERS, default "local,browserless,cloudflare"):
 *  - local:       Chromium inside this service
 *  - browserless: Browserless cloud (BROWSERLESS_TOKEN; free plan caps sessions at 2 minutes)
 *  - cloudflare:  Cloudflare Browser Run over CDP (CF_ACCOUNT_ID + CF_BROWSER_TOKEN; free plan 10 min/day)
 * Each session gets its own browser; if one fails to start or drops mid-session, the next one takes over.
 */
export type ProviderName = "local" | "browserless" | "cloudflare";
export type Provider = { name: ProviderName; open: () => Promise<Browser> };

let local: Browser | null = null;
async function localBrowser(): Promise<Browser> {
  if (local?.isConnected()) return local;
  local = await chromium.launch({
    headless: true,
    executablePath: process.env.CHROMIUM_PATH || undefined,
    channel: process.env.CHROMIUM_PATH ? undefined : process.env.LIVE_CHROME_CHANNEL || undefined,
    args: ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu", "--no-zygote", "--disable-extensions", "--mute-audio"],
  });
  return local;
}

export function providersFromEnv(env: NodeJS.ProcessEnv = process.env): Provider[] {
  const wanted = (env.LIVE_PROVIDERS ?? "local,browserless,cloudflare").split(",").map((s) => s.trim());
  const out: Provider[] = [];
  for (const name of wanted) {
    if (name === "local") out.push({ name, open: localBrowser });
    if (name === "browserless" && env.BROWSERLESS_TOKEN) {
      const region = env.BROWSERLESS_REGION || "production-lon";
      out.push({ name, open: () => chromium.connectOverCDP(`wss://${region}.browserless.io?token=${encodeURIComponent(env.BROWSERLESS_TOKEN!)}`, { timeout: 30_000 }) });
    }
    if (name === "cloudflare" && env.CF_ACCOUNT_ID && env.CF_BROWSER_TOKEN) {
      const url = `wss://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(env.CF_ACCOUNT_ID)}/browser-run/devtools/browser?keep_alive=600000`;
      out.push({ name, open: () => chromium.connectOverCDP(url, { headers: { Authorization: `Bearer ${env.CF_BROWSER_TOKEN}` }, timeout: 30_000 }) });
    }
  }
  return out;
}

/** Open a browser on the first provider that works, starting after `skip` (already-failed) providers. */
export async function openBrowser(providers: Provider[], skip: Set<ProviderName> = new Set()): Promise<{ browser: Browser; provider: ProviderName }> {
  const errors: string[] = [];
  for (const p of providers) {
    if (skip.has(p.name)) continue;
    try {
      return { browser: await p.open(), provider: p.name };
    } catch (e) {
      errors.push(`${p.name}: ${(e as Error).message.slice(0, 120)}`);
    }
  }
  throw new Error(`No browser available (${errors.join("; ") || "none configured"})`);
}

export const isShared = (p: ProviderName) => p === "local"; // the local browser is shared; remote ones belong to one session

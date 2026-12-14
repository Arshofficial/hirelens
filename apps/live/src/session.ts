import { randomBytes } from "node:crypto";
import type { Browser, BrowserContext, CDPSession, Frame, Page } from "playwright-core";
import type { WebSocket } from "ws";
import { fillPage, type FillData } from "./fill.js";
import { isAllowedUrl } from "./guard.js";
import { isShared, openBrowser, type Provider, type ProviderName } from "./providers.js";

export type ResumeFile = { name: string; mimeType: string; buffer: Buffer };
export type SessionInput = {
  url: string;
  viewport: { width: number; height: number; mobile: boolean };
  fill: FillData;
  resume?: ResumeFile;
};
type ClientMsg =
  | { t: "tap"; x: number; y: number }
  | { t: "scroll"; dy: number }
  | { t: "text"; value: string }
  | { t: "key"; key: "Enter" | "Backspace" | "Tab" | "Escape" }
  | { t: "back" }
  | { t: "refill" };

const MOBILE_UA = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36";
const DESKTOP_UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36";

/**
 * One Live Apply session: a fresh browser context (nothing kept afterwards), the employer's page,
 * a JPEG screencast to the user's screen, and the user's taps/typing sent back. It never submits.
 */
export class LiveSession {
  readonly id = randomBytes(12).toString("hex");
  readonly token = randomBytes(24).toString("base64url");
  readonly createdAt = Date.now();
  lastActive = Date.now();
  private ctx!: BrowserContext;
  private page!: Page;
  private cdp: CDPSession | null = null;
  private ws: WebSocket | null = null;
  private filled = new Set<string>();
  private resumeAttached = false;
  closed = false;
  /** Test-phase clock: each browser gets `segmentMs`, then a backup takes over, up to `maxMs` in all. */
  segmentMs = 2 * 60_000;
  maxMs = 5 * 60_000;
  private segmentEndsAt = 0;
  private segTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly input: SessionInput,
    private readonly onClose: (id: string) => void,
    private readonly allow: (url: string) => Promise<boolean> = isAllowedUrl,
  ) {}

  /** The page the user currently sees (for tests and diagnostics). */
  get currentPage(): Page {
    return this.page;
  }

  private browser: Browser | null = null;
  provider: ProviderName | null = null;
  private failed = new Set<ProviderName>();
  private providers: Provider[] = [];
  private lastUrl = "";

  /** Open the page on the first working browser provider. */
  async start(providers: Provider[] | Browser) {
    if (!Array.isArray(providers)) {
      this.browser = providers; // tests: a ready browser
      this.provider = "local";
    } else {
      this.providers = providers;
      const got = await openBrowser(providers, this.failed);
      this.browser = got.browser;
      this.provider = got.provider;
    }
    this.lastUrl = this.input.url;
    await this.openOn(this.browser);
  }

  private async openOn(browser: Browser) {
    const { width, height, mobile } = this.input.viewport;
    this.ctx = await browser.newContext({
      viewport: { width, height },
      deviceScaleFactor: 1,
      isMobile: mobile,
      hasTouch: mobile,
      userAgent: mobile ? MOBILE_UA : DESKTOP_UA,
      acceptDownloads: false,
      serviceWorkers: "block",
      locale: "en-US",
    });
    // Dev runners (tsx/esbuild) wrap functions in a __name() helper; give the page a no-op one so fillPage runs.
    await this.ctx.addInitScript("globalThis.__name ??= (f) => f;");
    // Public internet only.
    await this.ctx.route("**/*", async (route) => ((await this.allow(route.request().url())) ? route.continue() : route.abort("blockedbyclient")));
    this.ctx.on("page", (p) => void this.adopt(p)); // a site opening its form in a new tab
    // A remote browser that drops (session cap, outage): carry on with the next provider.
    browser.on("disconnected", () => {
      if (browser === this.browser) void this.failover(); // ignore the one we left on purpose
    });
    this.startSegment();
    const page = await this.ctx.newPage();
    await this.adopt(page);
    await page.goto(this.lastUrl, { waitUntil: "domcontentloaded", timeout: 45_000 }).catch(() => undefined);
    await this.autofill();
  }

  private failingOver = false;
  private get endsAt() {
    return this.createdAt + this.maxMs;
  }

  private startSegment() {
    if (this.segTimer) clearTimeout(this.segTimer);
    this.segmentEndsAt = Math.min(Date.now() + this.segmentMs, this.endsAt);
    if (this.segmentEndsAt < this.endsAt) this.segTimer = setTimeout(() => void this.rotate(), this.segmentEndsAt - Date.now());
    this.clock();
  }

  private clock() {
    this.send({ t: "clock", segmentEndsAt: this.segmentEndsAt, endsAt: this.endsAt, provider: this.provider });
  }

  /** This browser's 2 minutes are up: move to a backup (page reopens and refills), or stay put if none is free. */
  private async rotate() {
    if (this.closed || this.failingOver) return;
    const next = this.providers.filter((p) => p.name !== this.provider && !this.failed.has(p.name));
    if (!next.length) {
      this.segmentEndsAt = this.endsAt; // no backup: keep this browser until the session ends
      this.send({ t: "notice", text: "No backup browser free — you can keep going on this one until the time runs out." });
      this.clock();
      return;
    }
    this.failingOver = true;
    const old = { browser: this.browser, provider: this.provider, ctx: this.ctx };
    try {
      this.send({ t: "notice", text: "2 minutes up — moving you to the backup browser. The page will reload and refill." });
      if (this.provider) this.failed.add(this.provider);
      const got = await openBrowser(next, new Set());
      this.browser = got.browser;
      this.provider = got.provider;
      this.resumeAttached = false;
      await this.openOn(got.browser);
      await old.ctx.close().catch(() => undefined);
      if (old.browser && old.provider && !isShared(old.provider)) await old.browser.close().catch(() => undefined);
      this.send({ t: "notice", text: "Back on the backup. Check any fields you had typed yourself." });
    } catch {
      this.browser = old.browser;
      this.provider = old.provider;
      this.ctx = old.ctx;
      this.segmentEndsAt = this.endsAt;
      this.send({ t: "notice", text: "Backup is busy — you can keep going on this browser until the time runs out." });
      this.clock();
    } finally {
      this.failingOver = false;
    }
  }

  private async failover() {
    if (this.closed || this.failingOver || !this.providers.length) return;
    this.failingOver = true;
    try {
      if (this.provider) this.failed.add(this.provider);
      this.send({ t: "notice", text: "Switching to a backup browser… the page will reload and refill." });
      const got = await openBrowser(this.providers, this.failed);
      this.browser = got.browser;
      this.provider = got.provider;
      this.resumeAttached = false;
      await this.openOn(got.browser);
      this.send({ t: "notice", text: "Back on. Check the fields you had typed yourself." });
    } catch {
      void this.close("all browsers are busy right now");
    } finally {
      this.failingOver = false;
    }
  }

  private async adopt(page: Page) {
    if (this.closed) return;
    this.page = page;
    page.on("framenavigated", (f) => {
      if (f !== page.mainFrame()) return;
      this.lastUrl = f.url();
      setTimeout(() => void this.autofill(), 1200); // next page of a multi-page form
    });
    page.on("load", () => void this.autofill());
    page.on("close", () => {
      if (this.page === page && !this.closed) {
        const others = this.ctx.pages().filter((p) => !p.isClosed());
        if (others.length) void this.adopt(others[others.length - 1]!);
      }
    });
    page.on("dialog", (d) => void d.dismiss().catch(() => undefined)); // alerts would freeze the stream
    await this.restartScreencast();
  }

  private async restartScreencast() {
    if (this.closed) return;
    await this.cdp?.detach().catch(() => undefined);
    const cdp = await this.ctx.newCDPSession(this.page).catch(() => null); // page gone (e.g. browser dropped)
    if (!cdp) return;
    this.cdp = cdp;
    cdp.on("Page.screencastFrame", (f: { data: string; sessionId: number }) => {
      void cdp.send("Page.screencastFrameAck", { sessionId: f.sessionId }).catch(() => undefined);
      if (this.ws?.readyState === 1) this.ws.send(Buffer.from(f.data, "base64"), { binary: true });
    });
    const { width, height } = this.input.viewport;
    await cdp.send("Page.startScreencast", { format: "jpeg", quality: 60, maxWidth: width, maxHeight: height, everyNthFrame: 1 }).catch(() => undefined);
  }

  /** Fill empty fields in every frame and attach the resume to an empty upload field. */
  async autofill() {
    if (this.closed || !this.page || this.page.isClosed()) return;
    for (const frame of this.page.frames()) {
      const r = await frame.evaluate(fillPage, this.input.fill).catch((e: unknown) => {
        if (process.env.LIVE_DEBUG) console.error("fill_failed", e);
        return null;
      });
      r?.filled.forEach((f) => this.filled.add(f));
    }
    if (this.input.resume && !this.resumeAttached) this.resumeAttached = await this.attachResume();
    this.status();
  }

  private async attachResume(): Promise<boolean> {
    for (const frame of this.page.frames()) {
      if (await this.attachIn(frame)) return true;
    }
    return false;
  }

  private async attachIn(frame: Frame): Promise<boolean> {
    const inputs = frame.locator('input[type="file"]');
    const n = await inputs.count().catch(() => 0);
    if (!n) return false;
    // Prefer the field labelled resume/CV; skip cover-letter-only uploads.
    let pick = -1;
    for (let i = 0; i < n; i++) {
      const label = await inputs
        .nth(i)
        .evaluate((el) => `${el.getAttribute("name") ?? ""} ${el.id} ${el.getAttribute("aria-label") ?? ""} ${el.closest("label, div, fieldset")?.textContent?.slice(0, 200) ?? ""}`.toLowerCase())
        .catch(() => "");
      if (/resume|cv\b|curriculum/.test(label)) {
        pick = i;
        break;
      }
      if (pick < 0 && !/cover/.test(label)) pick = i;
    }
    if (pick < 0) return false;
    const r = this.input.resume!;
    return inputs
      .nth(pick)
      .setInputFiles({ name: r.name, mimeType: r.mimeType, buffer: r.buffer })
      .then(() => true)
      .catch(() => false);
  }

  private status() {
    this.send({ t: "status", url: this.page.url(), filled: [...this.filled], resume: this.resumeAttached, provider: this.provider });
    this.clock();
  }

  private send(msg: Record<string, unknown>) {
    if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(msg));
  }

  attach(ws: WebSocket) {
    this.ws?.close(4000, "Opened elsewhere");
    this.ws = ws;
    this.lastActive = Date.now();
    ws.on("message", (raw, binary) => {
      if (binary) return;
      this.lastActive = Date.now();
      let msg: ClientMsg;
      try {
        msg = JSON.parse(String(raw)) as ClientMsg;
      } catch {
        return;
      }
      void this.handle(msg).catch(() => undefined);
    });
    ws.on("close", () => {
      if (this.ws === ws) this.ws = null;
    });
    void this.restartScreencast()
      .then(() => this.status())
      .catch(() => undefined);
  }

  private async handle(m: ClientMsg) {
    const p = this.page;
    const { width, height } = this.input.viewport;
    if (m.t === "tap") {
      const x = Math.max(0, Math.min(width - 1, m.x));
      const y = Math.max(0, Math.min(height - 1, m.y));
      if (this.input.viewport.mobile) await p.touchscreen.tap(x, y);
      else await p.mouse.click(x, y);
      // Tell the phone what got focus, so it can open its own keyboard for it.
      const focus = await p
        .evaluate(() => {
          let el = document.activeElement as HTMLElement | null;
          while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement as HTMLElement;
          if (!el || !(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el.isContentEditable)) return null;
          if (el instanceof HTMLInputElement && ["checkbox", "radio", "file", "submit", "button", "range", "color"].includes(el.type)) return null;
          const v = el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement ? el.value : (el.textContent ?? "");
          return { value: v, multiline: el instanceof HTMLTextAreaElement || el.isContentEditable, secret: el instanceof HTMLInputElement && el.type === "password" };
        })
        .catch(() => null);
      this.send({ t: "focus", field: focus });
    } else if (m.t === "scroll") {
      await p.mouse.move(width / 2, height / 2);
      await p.mouse.wheel(0, Math.max(-2000, Math.min(2000, m.dy)));
    } else if (m.t === "text") {
      const value = String(m.value).slice(0, 5000);
      await p.evaluate((v) => {
        const el = document.activeElement as HTMLInputElement | HTMLTextAreaElement | HTMLElement | null;
        if (!el) return;
        if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
          const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
          Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(el, v);
          el.dispatchEvent(new Event("input", { bubbles: true }));
          el.dispatchEvent(new Event("change", { bubbles: true }));
        } else if (el.isContentEditable) el.textContent = v;
      }, value);
    } else if (m.t === "key") {
      if (["Enter", "Backspace", "Tab", "Escape"].includes(m.key)) await p.keyboard.press(m.key);
    } else if (m.t === "back") {
      await p.goBack({ timeout: 15_000 }).catch(() => undefined);
    } else if (m.t === "refill") {
      this.resumeAttached = false;
      await this.autofill();
    }
  }

  async close(reason = "ended") {
    if (this.closed) return;
    this.closed = true;
    if (this.segTimer) clearTimeout(this.segTimer);
    this.send({ t: "ended", reason });
    this.ws?.close(1000, reason);
    await this.ctx?.close().catch(() => undefined); // cookies and sign-ins go with it
    if (this.browser && this.provider && !isShared(this.provider)) await this.browser.close().catch(() => undefined);
    this.onClose(this.id);
  }
}

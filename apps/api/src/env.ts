import { z } from "zod";

const bool = z
  .enum(["true", "false", "1", "0"])
  .transform((v) => v === "true" || v === "1");

const EnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().default(8787),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
  // CORS: comma-separated list of allowed web origins.
  WEB_ORIGINS: z.string().default("http://localhost:3000"),

  // Postgres. Use the Supabase *session pooler* URI in production.
  // `pglite://memory` or `pglite://./.data/pg` runs an embedded Postgres (dev, tests, e2e).
  DATABASE_URL: z.string().min(1).default("pglite://./.data/pg"),
  DB_POOL_MAX: z.coerce.number().int().min(1).max(20).default(5),

  // Supabase (auth + storage). Optional in local dev with AUTH_MODE=dev.
  SUPABASE_URL: z.url().optional(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().optional(),
  SUPABASE_JWT_SECRET: z.string().optional(), // only for legacy HS256 projects
  AUTH_MODE: z.enum(["supabase", "dev"]).default("supabase"),
  ADMIN_EMAILS: z.string().default(""),

  // LLM provider adapter
  LLM_PROVIDER: z.enum(["gemini", "openai", "groq", "openrouter", "mock"]).default("gemini"),
  GEMINI_API_KEY: z.string().optional(),
  GEMINI_GENERATION_MODEL: z.string().default("gemini-3.5-flash"),
  GEMINI_EMBEDDING_MODEL: z.string().default("gemini-embedding-001"),
  OPENAI_API_KEY: z.string().optional(),
  OPENAI_BASE_URL: z.url().default("https://api.openai.com/v1"),
  OPENAI_GENERATION_MODEL: z.string().default("gpt-4o-mini"),
  OPENAI_EMBEDDING_MODEL: z.string().default("text-embedding-3-small"),
  GROQ_API_KEY: z.string().optional(),
  GROQ_GENERATION_MODEL: z.string().default("llama-3.3-70b-versatile"),
  // Fallback chain for generation, tried in order when a call fails. "auto" = every provider with a key
  // (Gemini Flash-Lite, Groq, OpenRouter, OpenAI). Or an explicit list: "gemini:gemini-3.5-flash-lite,groq".
  LLM_FALLBACKS: z.string().default("auto"),
  GEMINI_FALLBACK_MODEL: z.string().default("gemini-3.5-flash-lite"),
  OPENROUTER_API_KEY: z.string().optional(),
  OPENROUTER_MODEL: z.string().default("meta-llama/llama-3.3-70b-instruct:free"),
  // Groq has no embeddings endpoint: embeddings fall back to EMBEDDING_PROVIDER.
  EMBEDDING_PROVIDER: z.enum(["gemini", "openai", "mock"]).optional(),
  EMBEDDING_DIM: z.coerce.number().int().default(768),
  // Whole call (all models together); each model but the last gets at most LLM_ATTEMPT_MS of it.
  LLM_TIMEOUT_MS: z.coerce.number().int().default(90_000),
  LLM_ATTEMPT_MS: z.coerce.number().int().default(40_000),

  // Ops guardrails
  CACHE_TTL_HOURS: z.coerce.number().int().min(0).default(168),
  RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(1).default(120),
  LLM_RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(1).default(6),
  DAILY_TOKEN_BUDGET: z.coerce.number().int().min(1000).default(200_000),
  /** All users together, per UTC day: protects the shared free-tier AI quota from a few heavy accounts. */
  GLOBAL_DAILY_TOKEN_BUDGET: z.coerce.number().int().min(10_000).default(5_000_000),
  DEMO_DAILY_TOKEN_BUDGET: z.coerce.number().int().min(1000).default(50_000),
  /** Per-user storage caps, so one account can't fill the free database or file storage. */
  MAX_DOCUMENTS_PER_USER: z.coerce.number().int().min(10).default(300),
  MAX_UPLOADS_PER_USER: z.coerce.number().int().min(1).default(25),
  MAX_CHATS_PER_USER: z.coerce.number().int().min(10).default(300),
  MAX_UPLOAD_BYTES: z.coerce.number().int().default(5 * 1024 * 1024),

  // Worker (runs in-process on the same free Render service)
  WORKER_ENABLED: bool.default(true),
  WORKER_POLL_MS: z.coerce.number().int().min(200).default(2_000),
  JOB_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(10).default(5),
  JOB_BACKOFF_BASE_MS: z.coerce.number().int().min(100).default(5_000),

  // Job pool (public vacancies). Sources: sample,arbeitnow,remotive,greenhouse,lever,ashby,adzuna
  POOL_ENABLED: bool.default(true),
  POOL_CATCHUP_MS: z.coerce.number().int().min(10_000).default(60_000),
  POOL_TICK_MS: z.coerce.number().int().min(10_000).default(300_000),
  POOL_SOURCES_PER_TICK: z.coerce.number().int().min(1).max(10).default(4),
  JOB_SOURCES: z.string().default("arbeitnow,remotive"),
  GREENHOUSE_BOARDS: z.string().default(""),
  LEVER_COMPANIES: z.string().default(""),
  ASHBY_ORGS: z.string().default(""),
  ADZUNA_APP_ID: z.string().optional(),
  ADZUNA_APP_KEY: z.string().optional(),
  ADZUNA_COUNTRY: z.string().default("in"),
  // Adzuna countries to pull ("all" = every country Adzuna covers); one free key covers them all.
  ADZUNA_COUNTRIES: z.string().optional(),
  // Jooble (free key on request, jooble.org/api/about): one search per location, refreshed twice a day.
  JOOBLE_API_KEY: z.string().optional(),
  JOOBLE_LOCATIONS: z
    .string()
    // Only places that returned jobs on 13 Dec 2026: each call is precious on a free key.
    .default("India,United States,United Kingdom,Canada,Australia,Germany,Brazil"),
  JOOBLE_KEYWORDS: z.string().default("software developer"),
  /** Hard stops for keyed free APIs. Adzuna free key: 250/day, 1,000/week, 2,500/month. Jooble: small fixed total. */
  ADZUNA_MAX_PER_DAY: z.coerce.number().int().min(0).default(240),
  ADZUNA_MAX_PER_WEEK: z.coerce.number().int().min(0).default(950),
  ADZUNA_MAX_PER_MONTH: z.coerce.number().int().min(0).default(2400),
  JOOBLE_MAX_CALLS: z.coerce.number().int().min(0).default(450),
  // Jobicy remote-job regions (free, no key).
  JOBICY_GEOS: z.string().default("apac,emea,latam,usa,canada,uk,europe,anywhere"),
  /** Himalayas search per country (ISO code); each also returns worldwide-friendly remote jobs. */
  HIMALAYAS_COUNTRIES: z.string().default("IN"),
  // Small, frequent embedding batches stay inside free-tier per-minute limits (e.g. Gemini ~30k tokens/min).
  POOL_EMBED_BATCH: z.coerce.number().int().min(0).max(100).default(20),
  POOL_EMBED_MS: z.coerce.number().int().min(2_000).default(15_000),
  // Pool postings embedded per UTC day. Gemini's free tier allows 1,000 embed requests/day in total;
  // the rest is kept for users' resumes and job descriptions.
  POOL_EMBED_DAILY_LIMIT: z.coerce.number().int().min(0).default(400),
  POOL_MAX_AGE_DAYS: z.coerce.number().int().min(1).default(45),
  POOL_MAX_ROWS: z.coerce.number().int().min(100).default(20_000), // ignored: no row cap, age-only pruning
  // Free Supabase disk is 2 GB; WAL and indexes need room. Fetching pauses (nothing is deleted) above this.
  // Keep full job descriptions as gzip files in a separate storage bucket (database keeps a summary + skills).
  JOB_TEXT_STORE: bool.default(true),
  // Optional Terabox store for job texts (dedicated account; values from a logged-in browser session, never committed).
  TERABOX_NDUS: z.string().optional(),
  TERABOX_JSTOKEN: z.string().optional(),
  TERABOX_BDSTOKEN: z.string().optional(),
  TERABOX_BASE: z.string().optional(),
  TERABOX_UPLOAD_HOST: z.string().optional(),
  POOL_PAUSE_AT_DB_MB: z.coerce.number().int().min(0).default(1300),
  POOL_DAILY_TOKEN_BUDGET: z.coerce.number().int().min(1000).default(1_500_000),
  // Shared secret for POST /internal/pool/tick (called by Supabase pg_cron + pg_net every 2 min).
  CRON_SECRET: z.string().min(16).optional(),
  /** New Apply-with-AI jobs a user can start per rolling 24 hours (server-enforced). */
  // Vic, the WhatsApp assistant (WhatsApp Cloud API). Off until the token and number are set.
  // Payments (Razorpay). Keys come from the Razorpay dashboard; set them in Render, never in code.
  RAZORPAY_KEY_ID: z.string().optional(),
  RAZORPAY_KEY_SECRET: z.string().optional(),
  RAZORPAY_WEBHOOK_SECRET: z.string().optional(),
  /** Lemon Squeezy (merchant of record): hosted checkout for passes, for every country. Takes over from Razorpay when set. */
  LEMONSQUEEZY_API_KEY: z.string().optional(),
  LEMONSQUEEZY_STORE_ID: z.string().optional(),
  LEMONSQUEEZY_VARIANT_MONTH: z.string().optional(),
  LEMONSQUEEZY_VARIANT_YEAR: z.string().optional(),
  LEMONSQUEEZY_WEBHOOK_SECRET: z.string().optional(),
  /** Enforce the free limit (FREE_KITS Apply with AI kits, then a pass). Off until payments are live. */
  PAYWALL: bool.default(false),
  FREE_KITS: z.coerce.number().int().min(0).default(3),
  /** International cards approved on the Razorpay account: sell outside India too. */
  INTL_PAYMENTS: bool.default(false),
  /** Referral earnings are paid out once they reach this (rupees). */
  REFERRAL_MIN_PAYOUT_INR: z.coerce.number().int().min(0).default(100),
  WHATSAPP_TOKEN: z.string().optional(),
  WHATSAPP_PHONE_NUMBER_ID: z.string().optional(),
  WHATSAPP_APP_SECRET: z.string().optional(),
  WHATSAPP_VERIFY_TOKEN: z.string().optional(),
  WHATSAPP_GRAPH_VERSION: z.string().default("v27.0"),
  VIC_SIGNUP_CAP: z.coerce.number().int().min(0).default(100),
  VIC_DAILY_TOKEN_BUDGET: z.coerce.number().int().min(1000).default(300_000),
  VIC_MAX_MESSAGES_PER_DAY: z.coerce.number().int().min(1).default(30),
  APPLY_AI_DAILY_LIMIT: z.coerce.number().int().min(1).default(20),
  /** Public base URL of this API, for links handed to the user's own AI (Apply with AI). Derived from the request when unset. */
  PUBLIC_API_URL: z.url().optional(),
  // Live Apply: the cloud browser service and the secret shared with it (unset = feature off).
  LIVE_URL: z.url().optional(),
  LIVE_SECRET: z.string().min(16).optional(),

  DEMO_USER_ID: z.uuid().default("00000000-0000-4000-8000-00000000d3e0"),
  // Local file storage root when SUPABASE_URL is not set.
  LOCAL_STORAGE_DIR: z.string().default("./.data/uploads"),
});

export type Env = z.infer<typeof EnvSchema>;

export function loadEnv(source: Record<string, string | undefined> = process.env): Env {
  const parsed = EnvSchema.safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`Invalid environment: ${issues}`);
  }
  const env = parsed.data;
  if (env.NODE_ENV === "production") {
    if (env.AUTH_MODE === "dev") throw new Error("AUTH_MODE=dev is not allowed in production");
    if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY)
      throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required in production");
  }
  return env;
}

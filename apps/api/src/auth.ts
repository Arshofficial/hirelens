import { createRemoteJWKSet, jwtVerify, type JWTPayload } from "jose";
import { DEMO_HEADER } from "@hirelens/shared";
import type { Env } from "./env.js";
import { AppError } from "./lib/errors.js";
import { sha256 } from "./lib/text.js";

export type Principal = {
  userId: string;
  email: string | null;
  demo: boolean;
  isAdmin: boolean;
  /** Key for rate limits and token budgets. Demo visitors are keyed by hashed IP. */
  subject: string;
  budget: number;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function createAuthenticator(env: Env) {
  const jwks = env.SUPABASE_URL ? createRemoteJWKSet(new URL(`${env.SUPABASE_URL}/auth/v1/.well-known/jwks.json`)) : null;
  const hsSecret = env.SUPABASE_JWT_SECRET ? new TextEncoder().encode(env.SUPABASE_JWT_SECRET) : null;
  const admins = new Set(env.ADMIN_EMAILS.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean));

  async function verify(token: string): Promise<JWTPayload> {
    const opts = { audience: "authenticated" };
    // Supabase signs with asymmetric keys (JWKS) on new projects; legacy projects use an HS256 secret.
    if (hsSecret) {
      try {
        return (await jwtVerify(token, hsSecret, opts)).payload;
      } catch {
        /* fall through to JWKS */
      }
    }
    if (!jwks) throw new AppError("UNAUTHORIZED", "Auth is not configured");
    return (await jwtVerify(token, jwks, opts)).payload;
  }

  return async function authenticate(headers: Headers, ip: string): Promise<Principal> {
    const authz = headers.get("authorization");
    if (authz?.startsWith("Bearer ")) {
      const token = authz.slice(7).trim();
      let sub: string | undefined;
      let email: string | null = null;
      if (env.AUTH_MODE === "dev" && token.startsWith("dev:")) {
        // Local development only (refused in production by loadEnv): "dev:<uuid>:<email>"
        const [, id, mail] = token.split(":");
        sub = id;
        email = mail ?? null;
      } else {
        try {
          const payload = await verify(token);
          sub = payload.sub;
          email = typeof payload.email === "string" ? payload.email : null;
        } catch (e) {
          if (e instanceof AppError) throw e;
          throw new AppError("UNAUTHORIZED", "Invalid or expired session");
        }
      }
      if (!sub || !UUID.test(sub)) throw new AppError("UNAUTHORIZED", "Invalid session subject");
      return {
        userId: sub,
        email,
        demo: false,
        isAdmin: Boolean(email && admins.has(email.toLowerCase())),
        subject: sub,
        budget: env.DAILY_TOKEN_BUDGET,
      };
    }
    if (headers.get(DEMO_HEADER) === "1") {
      return {
        userId: env.DEMO_USER_ID,
        email: null,
        demo: true,
        isAdmin: false,
        subject: `demo:${sha256(ip).slice(0, 16)}`,
        budget: env.DEMO_DAILY_TOKEN_BUDGET,
      };
    }
    throw new AppError("UNAUTHORIZED", "Sign in, or open the demo");
  };
}

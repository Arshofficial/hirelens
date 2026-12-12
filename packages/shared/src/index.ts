import { z } from "zod";

// ---------- one typed error format ----------
export const ErrorCode = z.enum([
  "BAD_REQUEST",
  "UNAUTHORIZED",
  "FORBIDDEN",
  "NOT_FOUND",
  "CONFLICT",
  "RATE_LIMITED",
  "BUDGET_EXCEEDED",
  "DEMO_READ_ONLY",
  "PAYLOAD_TOO_LARGE",
  "UNSUPPORTED_MEDIA",
  "UPSTREAM_ERROR",
  "INTERNAL",
]);
export type ErrorCode = z.infer<typeof ErrorCode>;

export const ApiErrorBody = z.object({
  error: z.object({
    code: ErrorCode,
    message: z.string(),
    requestId: z.string(),
    details: z.unknown().optional(),
  }),
});
export type ApiErrorBody = z.infer<typeof ApiErrorBody>;

// ---------- inputs ----------
export const Uuid = z.uuid();

export const CreateJdInput = z
  .object({
    kind: z.literal("jd"),
    title: z.string().trim().min(1).max(200),
    text: z.string().trim().min(40).max(30_000).optional(),
    url: z.url().max(2_000).optional(),
  })
  .refine((v) => Boolean(v.text) !== Boolean(v.url), {
    message: "Provide exactly one of text or url",
  });
export type CreateJdInput = z.infer<typeof CreateJdInput>;

export const UploadResumeFields = z.object({
  kind: z.literal("resume"),
  title: z.string().trim().min(1).max(200),
});

export const CreateMatchInput = z.object({ resumeId: Uuid, jdId: Uuid });
export type CreateMatchInput = z.infer<typeof CreateMatchInput>;

export const ChatInput = z.object({
  message: z.string().trim().min(1).max(2_000),
  threadId: Uuid.optional(),
  documentIds: z.array(Uuid).max(10).optional(),
});
export type ChatInput = z.infer<typeof ChatInput>;

export const ApplicationStatus = z.enum([
  "analysed",
  "applied",
  "interviewing",
  "offer",
  "rejected",
  "withdrawn",
]);
export type ApplicationStatus = z.infer<typeof ApplicationStatus>;

export const CreateApplicationInput = z.object({
  reportId: Uuid,
  company: z.string().trim().min(1).max(120),
  role: z.string().trim().min(1).max(120),
});
export const UpdateApplicationInput = z
  .object({
    status: ApplicationStatus.optional(),
    notes: z.string().max(2_000).optional(),
  })
  .refine((v) => v.status !== undefined || v.notes !== undefined, {
    message: "Nothing to update",
  });

export const MetricsQuery = z.object({
  days: z.coerce.number().int().min(1).max(90).default(14),
  scope: z.enum(["me", "global"]).default("me"),
});

export const IdParam = z.object({ id: Uuid });

// ---------- LLM structured outputs ----------
export const Evidence = z.object({
  chunkId: z.string().min(1),
  quote: z.string().min(3).max(400),
});
export type Evidence = z.infer<typeof Evidence>;

export const Requirement = z.object({
  requirement: z.string().min(2).max(300),
  status: z.enum(["met", "partial", "missing"]),
  evidence: z.array(Evidence).max(4),
});
export type Requirement = z.infer<typeof Requirement>;

export const MatchReport = z.object({
  score: z.number().int().min(0).max(100),
  summary: z.string().min(1).max(800),
  mustHave: z.array(Requirement).max(25),
  niceToHave: z.array(Requirement).max(25),
  missingKeywords: z.array(z.string().min(1).max(60)).max(30),
});
export type MatchReport = z.infer<typeof MatchReport>;

export const TailorBullet = z.object({
  text: z.string().min(10).max(300),
  sourceChunkId: z.string().min(1),
  sourceQuote: z.string().min(3).max(400),
  targetsRequirement: z.string().max(300),
});
export type TailorBullet = z.infer<typeof TailorBullet>;

export const TailorOutput = z.object({
  bullets: z.array(TailorBullet).max(10),
});
export type TailorOutput = z.infer<typeof TailorOutput>;

// ---------- responses (what the UI reads) ----------
export type DocumentDto = {
  id: string;
  kind: "resume" | "jd";
  title: string;
  source: "upload" | "paste" | "url";
  status: "pending" | "ready" | "failed";
  error: string | null;
  injectionFlags: number;
  isDemo: boolean;
  createdAt: string;
};

export type JobDto = {
  id: string;
  type: "ingest" | "match";
  status: "queued" | "running" | "succeeded" | "failed" | "dead";
  attempts: number;
  lastError: string | null;
  result: Record<string, unknown> | null;
};

export type CitedChunk = { chunkId: string; documentId: string; documentTitle: string; ord: number; content: string };

export type MatchReportDto = {
  id: string;
  resumeId: string;
  jdId: string;
  resumeTitle: string;
  jdTitle: string;
  score: number;
  report: MatchReport;
  citations: { total: number; valid: number };
  chunks: CitedChunk[];
  model: string;
  createdAt: string;
};

export type TailorResultDto = {
  id: string;
  bullets: (TailorBullet & { chunk: CitedChunk })[];
  refused: { text: string; reason: string }[];
};

export type ApplicationDto = {
  id: string;
  company: string;
  role: string;
  status: ApplicationStatus;
  score: number | null;
  reportId: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
};

export type MetricsDto = {
  scope: "me" | "global";
  days: number;
  totals: {
    calls: number;
    inputTokens: number;
    outputTokens: number;
    costUsd: number;
    cacheHitRate: number | null;
    p50LatencyMs: number | null;
    p95LatencyMs: number | null;
    failedCalls: number;
    failedJobs: number;
    deadJobs: number;
    analyses: number;
    costPerAnalysisUsd: number | null;
  };
  daily: { day: string; calls: number; tokens: number; costUsd: number; p95LatencyMs: number | null }[];
  evals: {
    createdAt: string;
    model: string;
    nCases: number;
    scoreAgreement: number | null;
    citationValidity: number | null;
    hallucinatedBulletRate: number | null;
    passed: boolean;
  }[];
};

export type MeDto = {
  userId: string;
  demo: boolean;
  isAdmin: boolean;
  budget: { dailyTokens: number; usedToday: number };
};

export const DEMO_HEADER = "x-hirelens-demo";

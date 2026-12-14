import { isDailyQuotaError } from "../lib/quota.js";
import type { Deps } from "../deps.js";
import { toVector } from "../db/index.js";
import { chunkText } from "../lib/chunk.js";
import { AppError } from "../lib/errors.js";
import { fetchJobDescription } from "../lib/fetchUrl.js";
import { stripInjections } from "../lib/guard.js";
import { extractText } from "../lib/parse.js";
import { extractResumeStyle } from "../lib/resume-style.js";
import type { CallCtx } from "../llm/service.js";

type DocRow = {
  id: string;
  user_id: string;
  kind: "resume" | "jd";
  source: "upload" | "paste" | "url";
  storage_path: string | null;
  source_url: string | null;
  mime_type: string | null;
  raw_text: string | null;
};

/** Ingest job: parse → strip injections → chunk → embed → store. Idempotent (re-run replaces chunks). */
export async function runIngest(deps: Deps, job: { user_id: string; payload: Record<string, unknown> }, ctx: CallCtx) {
  const documentId = String(job.payload.documentId);
  const [doc] = await deps.db.query<DocRow>("select * from public.documents where id = $1 and user_id = $2", [documentId, job.user_id]);
  if (!doc) throw new AppError("NOT_FOUND", "Document was deleted before ingestion");

  let text: string;
  let style: unknown = null;
  if (doc.source === "upload") {
    const bytes = await deps.storage.get(doc.storage_path!);
    text = await extractText(bytes, doc.mime_type!);
    if (doc.kind === "resume") style = await extractResumeStyle(bytes, doc.mime_type!);
  } else if (doc.source === "url") {
    text = await fetchJobDescription(doc.source_url!);
  } else {
    text = doc.raw_text ?? "";
  }
  if (text.trim().length < 40) throw new AppError("BAD_REQUEST", "Not enough readable text in this document (is it a scanned image?)");

  const guarded = stripInjections(text);
  const chunks = chunkText(guarded.text).slice(0, 80);
  // Embeddings power ranking and chat search, not the match itself. If the AI provider's free daily
  // quota is used up, store the chunks without vectors (the document is still usable) and let the
  // pool's embed loop fill them in after the quota resets.
  let vectors: (number[] | null)[];
  try {
    vectors = await deps.llm.embed(chunks.map((c) => c.content), "document", ctx);
  } catch (e) {
    if (!isDailyQuotaError(e)) throw e;
    deps.log.warn({ documentId: doc.id }, "ingest_without_embeddings_quota");
    vectors = chunks.map(() => null);
  }

  await deps.db.tx(async (q) => {
    await q.query("delete from public.chunks where document_id = $1", [doc.id]);
    for (let i = 0; i < chunks.length; i++) {
      const c = chunks[i]!;
      await q.query(
        "insert into public.chunks (document_id, user_id, ord, content, token_count, embedding, embedding_model) values ($1,$2,$3,$4,$5,$6::vector,$7)",
        [doc.id, doc.user_id, c.ord, c.content, c.tokenCount, vectors[i] ? toVector(vectors[i]!) : null, vectors[i] ? deps.llm.embedder.embeddingModel : null],
      );
    }
    await q.query(
      "update public.documents set raw_text = $2, status = 'ready', error = null, injection_flags = $3, style = coalesce($4::jsonb, style), updated_at = now() where id = $1",
      [doc.id, guarded.text, guarded.flagged.length, style ? JSON.stringify(style) : null],
    );
  });
  if (guarded.flagged.length) deps.log.warn({ documentId: doc.id, flagged: guarded.flagged.length }, "prompt_injection_stripped");
  return { documentId: doc.id, chunks: chunks.length, injectionFlags: guarded.flagged.length };
}

export async function markDocumentFailed(deps: Deps, documentId: string, error: string) {
  await deps.db.query("update public.documents set status = 'failed', error = $2, updated_at = now() where id = $1", [documentId, error.slice(0, 500)]);
}

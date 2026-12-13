import { isDailyQuotaError } from "../lib/quota.js";
import type { CitedChunk } from "@hirelens/shared";
import type { Deps } from "../deps.js";
import { toVector } from "../db/index.js";
import type { ChatHint } from "../llm/mock.js";
import type { CallCtx } from "../llm/service.js";
import { CHAT_SYSTEM, chatPrompt } from "./prompts.js";

const TOP_K = 6;

/** pgvector cosine search over the user's chunks (optionally limited to some documents). */
export async function retrieve(deps: Deps, userId: string, question: string, ctx: CallCtx, documentIds?: string[]) {
  let qv: number[] | undefined;
  try {
    [qv] = await deps.llm.embed([question], "query", ctx);
  } catch (e) {
    // Daily embedding quota used up: answer from a keyword search instead of failing.
    if (!isDailyQuotaError(e)) throw e;
    return deps.db.asUser(userId, (q) =>
      q.query<{ id: string; document_id: string; ord: number; content: string; title: string; distance: number }>(
        `select c.id, c.document_id, c.ord, c.content, d.title,
                1 - ts_rank(to_tsvector('english', c.content), websearch_to_tsquery('english', $1)) as distance
           from public.chunks c join public.documents d on d.id = c.document_id
          where c.user_id = $2 and d.status = 'ready' and d.source <> 'tailored' and ($3::uuid[] is null or c.document_id = any($3::uuid[]))
          order by ts_rank(to_tsvector('english', c.content), websearch_to_tsquery('english', $1)) desc, c.ord
          limit $4`,
        [question, userId, documentIds?.length ? documentIds : null, TOP_K],
      ),
    );
  }
  return deps.db.asUser(userId, (q) =>
    q.query<{ id: string; document_id: string; ord: number; content: string; title: string; distance: number }>(
      `select c.id, c.document_id, c.ord, c.content, d.title, (c.embedding <=> $1::vector) as distance
         from public.chunks c join public.documents d on d.id = c.document_id
        where c.user_id = $2 and d.status = 'ready' and d.source <> 'tailored' and ($3::uuid[] is null or c.document_id = any($3::uuid[]))
        order by c.embedding <=> $1::vector
        limit $4`,
      [toVector(qv!), userId, documentIds?.length ? documentIds : null, TOP_K],
    ),
  );
}

export type ChatEvents = {
  onSources: (sources: (CitedChunk & { label: string })[]) => Promise<void>;
  onDelta: (text: string) => Promise<void>;
};

/** RAG chat: retrieve → stream answer with [S#] citations → persist both turns. */
export async function streamChat(
  deps: Deps,
  args: { userId: string; threadId: string; message: string; documentIds?: string[]; ctx: CallCtx; persist: boolean },
  ev: ChatEvents,
) {
  const rows = await retrieve(deps, args.userId, args.message, args.ctx, args.documentIds);
  const sources = rows.map((r, i) => ({
    label: `S${i + 1}`,
    chunkId: r.id,
    documentId: r.document_id,
    documentTitle: r.title,
    ord: r.ord,
    content: r.content,
  }));
  await ev.onSources(sources);

  let answer = "";
  if (!sources.length) {
    answer = "I don't have a resume or job description from you yet. Attach your resume with the + button and I'll answer from it, with citations.";
    await ev.onDelta(answer);
  } else {
    const hint: ChatHint = { task: "chat", sources: sources.map((s) => ({ label: s.label, content: s.content })), question: args.message };
    for await (const delta of deps.llm.stream({
      ctx: args.ctx,
      purpose: "chat",
      system: CHAT_SYSTEM,
      prompt: chatPrompt(sources.map((s) => ({ label: s.label, title: s.documentTitle, content: s.content })), args.message),
      hint,
    })) {
      answer += delta;
      await ev.onDelta(delta);
    }
  }

  const cited = new Set([...answer.matchAll(/\[S(\d+)\]/g)].map((m) => `S${m[1]}`));
  const citations = sources.filter((s) => cited.has(s.label));
  if (args.persist) {
    await deps.db.asUser(args.userId, async (q) => {
      await q.query("insert into public.chat_messages (user_id, thread_id, role, content) values ($1,$2,'user',$3)", [args.userId, args.threadId, args.message]);
      await q.query("insert into public.chat_messages (user_id, thread_id, role, content, citations) values ($1,$2,'assistant',$3,$4)", [
        args.userId,
        args.threadId,
        answer,
        JSON.stringify(citations),
      ]);
    });
  }
  return { answer, citations };
}

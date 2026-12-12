"use client";

import { useRef, useState } from "react";
import { Loader2, Send } from "lucide-react";
import type { CitedChunk } from "@hirelens/shared";
import { AppShell } from "@/components/app-shell";
import { Citation } from "@/components/citation";
import { RequireSession } from "@/components/require-session";
import { EmptyState, ErrorState } from "@/components/states";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ApiError, apiStream } from "@/lib/api";
import { useSession } from "@/lib/session";

type Source = CitedChunk & { label: string };
type Msg = { role: "user" | "assistant"; text: string; sources?: Source[]; error?: ApiError };

export default function ChatPage() {
  return (
    <AppShell>
      <RequireSession>
        <Chat />
      </RequireSession>
    </AppShell>
  );
}

const SUGGESTIONS = ["Which cloud platforms have I deployed to?", "What testing experience do I have?", "What does the frontend job require that I'm missing?"];

function Chat() {
  const { auth } = useSession();
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const threadId = useRef<string | undefined>(undefined);

  async function send(text: string) {
    if (!text.trim() || busy) return;
    setInput("");
    setBusy(true);
    setMessages((m) => [...m, { role: "user", text }, { role: "assistant", text: "" }]);
    const patch = (fn: (m: Msg) => Msg) => setMessages((all) => [...all.slice(0, -1), fn(all[all.length - 1]!)]);
    try {
      await apiStream(auth, "/v1/chat", { message: text, threadId: threadId.current }, (event, data) => {
        if (event === "meta") threadId.current = (data as { threadId: string }).threadId;
        if (event === "sources") patch((m) => ({ ...m, sources: data as Source[] }));
        if (event === "delta") patch((m) => ({ ...m, text: m.text + (data as { text: string }).text }));
        if (event === "error") {
          const e = data as { code: "UPSTREAM_ERROR"; message: string; requestId: string };
          patch((m) => ({ ...m, error: new ApiError(e.code, e.message, 0, e.requestId) }));
        }
      });
    } catch (e) {
      patch((m) => ({ ...m, error: e as ApiError }));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Chat with your documents</h1>
        <p className="text-muted-foreground">Answers cite the exact chunks they come from. Click a citation to see it.</p>
      </div>
      <Card>
        <CardContent className="pt-5">
          <div role="log" aria-live="polite" aria-label="Conversation" className="min-h-64 space-y-4">
            {!messages.length && (
              <EmptyState
                title="Ask anything about your resume or job descriptions"
                body="Retrieval runs over your own chunks with pgvector; the model may only answer from them."
                action={
                  <div className="mt-2 flex flex-wrap justify-center gap-2">
                    {SUGGESTIONS.map((s) => (
                      <Button key={s} variant="outline" size="sm" onClick={() => send(s)}>
                        {s}
                      </Button>
                    ))}
                  </div>
                }
              />
            )}
            {messages.map((m, i) => (
              <div key={i} className={m.role === "user" ? "ml-auto max-w-[80%] rounded-lg bg-primary px-3 py-2 text-primary-foreground" : "max-w-[90%]"}>
                <span className="sr-only">{m.role === "user" ? "You said:" : "HireLens answered:"}</span>
                {m.role === "assistant" ? <Answer msg={m} streaming={busy && i === messages.length - 1} /> : m.text}
              </div>
            ))}
          </div>
          <form
            className="mt-4 flex items-end gap-2 border-t pt-4"
            onSubmit={(e) => {
              e.preventDefault();
              void send(input);
            }}
          >
            <div className="flex-1 space-y-1.5">
              <Label htmlFor="chat-input" className="sr-only">
                Your question
              </Label>
              <Input id="chat-input" placeholder="Ask about your documents…" maxLength={2000} value={input} onChange={(e) => setInput(e.target.value)} disabled={busy} />
            </div>
            <Button type="submit" disabled={busy || !input.trim()} aria-label="Send">
              {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Send aria-hidden="true" />}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}

function Answer({ msg, streaming }: { msg: Msg; streaming: boolean }) {
  const byLabel = new Map((msg.sources ?? []).map((s) => [s.label, s]));
  const parts = msg.text.split(/(\[S\d+\])/g);
  return (
    <div className="space-y-2">
      {msg.text ? (
        <p className="leading-relaxed" data-testid="answer">
          {parts.map((p, i) => {
            const m = p.match(/^\[(S\d+)\]$/);
            return m ? <Citation key={i} label={m[1]!} chunk={byLabel.get(m[1]!)} /> : <span key={i}>{p}</span>;
          })}
        </p>
      ) : streaming && !msg.error ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" aria-hidden="true" /> Searching your documents…
        </p>
      ) : null}
      {msg.error && <ErrorState error={msg.error} />}
    </div>
  );
}

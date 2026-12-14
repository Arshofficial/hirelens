import type { ChatSummaryDto } from "@hirelens/shared";
import { ApiError, api, type Auth } from "./api";
import { pending as pendingOutbox } from "./outbox";
/**
 * Conversation history: saved to the account on the server (so it follows the user across
 * devices), with this browser's localStorage as a per-identity cache for instant loads.
 */
/** `named`: the user renamed it, so the title no longer follows the first message. */
export type StoredChat<M> = { id: string; title: string; updatedAt: number; messages: M[]; named?: boolean };

const KEY = "hirelens.chats.v1";
const MAX_CHATS = 50;

function key(identity: string) {
  return `${KEY}:${identity}`;
}

export function listChats<M>(identity: string): StoredChat<M>[] {
  try {
    const raw = window.localStorage.getItem(key(identity));
    const chats = raw ? (JSON.parse(raw) as StoredChat<M>[]) : [];
    return chats.sort((a, b) => b.updatedAt - a.updatedAt);
  } catch {
    return [];
  }
}

function write<M>(identity: string, chats: StoredChat<M>[]) {
  try {
    window.localStorage.setItem(key(identity), JSON.stringify(chats.slice(0, MAX_CHATS)));
  } catch {
    /* storage full or blocked: history is a convenience, not required */
  }
}

export function saveChat<M>(identity: string, chat: StoredChat<M>) {
  if (!chat.messages.length) return;
  const others = listChats<M>(identity).filter((c) => c.id !== chat.id);
  write(identity, [{ ...chat, messages: chat.messages.slice(-60) }, ...others]);
}

export function deleteChat(identity: string, id: string) {
  write(identity, listChats(identity).filter((c) => c.id !== id));
}

export function clearChats(identity: string) {
  write(identity, []);
}

export function titleFrom(text: string) {
  const t = text.replace(/\s+/g, " ").trim();
  return t.length > 42 ? `${t.slice(0, 40)}…` : t || "New chat";
}

// ---------- account sync: the server is the source of truth, localStorage a fast cache ----------

export async function fetchChatList(auth: Auth): Promise<{ chats: ChatSummaryDto[]; deleted: string[] }> {
  const r = await api<{ chats: ChatSummaryDto[]; deleted?: string[] }>(auth, "/v1/chats");
  return { chats: r.chats, deleted: r.deleted ?? [] };
}

export async function fetchChat<M>(auth: Auth, id: string): Promise<StoredChat<M>> {
  const { chat } = await api<{ chat: { id: string; title: string; messages: M[]; updatedAt: string } }>(auth, `/v1/chats/${id}`);
  return { id: chat.id, title: chat.title, messages: chat.messages, updatedAt: Date.parse(chat.updatedAt) };
}

/** True when the server says this chat was deleted (on any device): drop it, never re-upload it. */
export function isDeletedChat(e: unknown): boolean {
  return e instanceof ApiError && e.status === 409 && Boolean((e.details as { deleted?: boolean } | undefined)?.deleted);
}

export async function pushChat<M>(auth: Auth, chat: StoredChat<M>): Promise<void> {
  if (!chat.messages.length) return;
  await api(auth, `/v1/chats/${chat.id}`, { method: "PUT", body: { title: chat.title, messages: chat.messages.slice(-60) }, queue: true });
}

export async function removeChat(auth: Auth, id: string): Promise<void> {
  await api(auth, `/v1/chats/${id}`, { method: "DELETE", queue: true });
}

/**
 * Bring this device in line with the account: drop chats deleted anywhere, upload chats only this
 * device has (unless the server says they were deleted), and return the list newest first.
 */
export async function syncChats<M>(auth: Auth, identity: string): Promise<{ chats: { id: string; title: string }[]; deleted: string[] }> {
  const { chats: remote, deleted } = await fetchChatList(auth);
  // Deletions made offline and not yet sent count as deleted too, so the server's old copy can't bring them back.
  const gone = new Set([...deleted, ...pendingChatDeletes()]);
  const remoteIds = new Set(remote.map((c) => c.id));
  // Cached copies of chats deleted elsewhere: remove them here too.
  write(identity, listChats<M>(identity).filter((c) => !gone.has(c.id)));
  const localOnly = listChats<M>(identity).filter((c) => !remoteIds.has(c.id));
  const kept: StoredChat<M>[] = [];
  await Promise.all(
    localOnly.map((c) =>
      pushChat(auth, c)
        .then(() => kept.push(c))
        .catch((e) => {
          if (isDeletedChat(e)) deleteChat(identity, c.id);
          else kept.push(c); // offline or a passing error: keep it and try again next time
        }),
    ),
  );
  const merged = [
    ...remote.filter((c) => !gone.has(c.id)).map((c) => ({ id: c.id, title: c.title, at: Date.parse(c.updatedAt) })),
    ...kept.map((c) => ({ id: c.id, title: c.title, at: c.updatedAt })),
  ];
  return { chats: merged.sort((a, b) => b.at - a.at).map(({ id, title }) => ({ id, title })), deleted: [...gone] };
}

function pendingChatDeletes(): string[] {
  return pendingOutbox()
    .filter((x) => x.method === "DELETE" && x.path.startsWith("/v1/chats/"))
    .map((x) => decodeURIComponent(x.path.slice("/v1/chats/".length)));
}

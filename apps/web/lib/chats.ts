import type { ChatSummaryDto } from "@hirelens/shared";
import { api, type Auth } from "./api";
/**
 * Conversation history: saved to the account on the server (so it follows the user across
 * devices), with this browser's localStorage as a per-identity cache for instant loads.
 */
export type StoredChat<M> = { id: string; title: string; updatedAt: number; messages: M[] };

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

export async function fetchChatList(auth: Auth): Promise<ChatSummaryDto[]> {
  return (await api<{ chats: ChatSummaryDto[] }>(auth, "/v1/chats")).chats;
}

export async function fetchChat<M>(auth: Auth, id: string): Promise<StoredChat<M>> {
  const { chat } = await api<{ chat: { id: string; title: string; messages: M[]; updatedAt: string } }>(auth, `/v1/chats/${id}`);
  return { id: chat.id, title: chat.title, messages: chat.messages, updatedAt: Date.parse(chat.updatedAt) };
}

export async function pushChat<M>(auth: Auth, chat: StoredChat<M>): Promise<void> {
  if (!chat.messages.length) return;
  await api(auth, `/v1/chats/${chat.id}`, { method: "PUT", body: { title: chat.title, messages: chat.messages.slice(-60) } });
}

export async function removeChat(auth: Auth, id: string): Promise<void> {
  await api(auth, `/v1/chats/${id}`, { method: "DELETE" });
}

/**
 * Merge the account's chats with this browser's cache. Chats that only exist locally (from before
 * history was saved to the account) are uploaded once. Returns the merged summaries, newest first.
 */
export async function syncChats<M>(auth: Auth, identity: string): Promise<{ id: string; title: string }[]> {
  const remote = await fetchChatList(auth);
  const remoteIds = new Set(remote.map((c) => c.id));
  const localOnly = listChats<M>(identity).filter((c) => !remoteIds.has(c.id));
  await Promise.all(localOnly.map((c) => pushChat(auth, c).catch(() => undefined)));
  const merged = [
    ...remote.map((c) => ({ id: c.id, title: c.title, at: Date.parse(c.updatedAt) })),
    ...localOnly.map((c) => ({ id: c.id, title: c.title, at: c.updatedAt })),
  ];
  return merged.sort((a, b) => b.at - a.at).map(({ id, title }) => ({ id, title }));
}

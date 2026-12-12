/**
 * Conversation history kept in this browser (localStorage), per identity.
 * Server-side history is a possible follow-up; job results are cheap to re-run.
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

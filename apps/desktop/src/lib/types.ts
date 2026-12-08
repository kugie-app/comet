// Mirrors the Rust types in src-tauri (serde camelCase).

export type Account = {
  id: string;
  name: string;
  domain: string;
  color: number;
  position: number;
  historyId: string | null;
  syncedAt: number | null;
  syncState: "new" | "initial" | "ready" | "error";
  syncError: string | null;
};

export type ClientStatus = {
  configured: boolean;
  clientIdHint: string | null;
};

export type CmdError = {
  kind: "revoked" | "no_client" | "not_connected" | "oauth" | "offline" | "invalid" | "store" | "error";
  message: string;
};

export function isCmdError(e: unknown): e is CmdError {
  return typeof e === "object" && e !== null && "kind" in e && "message" in e;
}

export function errorMessage(e: unknown): string {
  if (isCmdError(e)) return e.message;
  if (e instanceof Error) return e.message;
  return String(e);
}

export type StackKind = "newsletters" | "notifications" | "receipts" | "social" | "updates";
export type ThreadKind = "person" | StackKind;

export type Thread = {
  accountId: string;
  id: string;
  subject: string;
  snippet: string;
  lastDate: number;
  messageCount: number;
  participants: string[];
  lastFromEmail: string;
  lastFromName: string;
  unread: boolean;
  starred: boolean;
  inInbox: boolean;
  category: string | null;
  kind: ThreadKind;
  kindSource: "rules" | "ai" | "override";
  unsubscribeId: string | null;
};

export type Unsubscribed = { how: "oneClick" } | { how: "email" } | { how: "openPage"; url: string } | { how: "unavailable" };

export type Addr = { name: string; email: string };

export type AttachmentMeta = {
  index: number;
  filename: string;
  mime: string;
  size: number;
  contentId: string | null;
  inline: boolean;
};

export type Message = {
  accountId: string;
  id: string;
  threadId: string;
  internalDate: number;
  from: Addr;
  to: Addr[];
  cc: Addr[];
  replyTo: string | null;
  subject: string;
  snippet: string;
  bodyText: string | null;
  bodyHtml: string | null;
  labels: string[];
  listUnsubscribe: string | null;
  listUnsubscribePost: boolean;
  precedence: string | null;
  messageIdHeader: string | null;
  referencesHeader: string | null;
  attachments: AttachmentMeta[];
};

export type ThreadDetail = { thread: Thread; messages: Message[] };

export type View = "inbox" | "starred";

export type Action = "archive" | "unarchive" | "star" | "unstar" | "trash" | "untrash" | "markRead" | "markUnread";

export type ThreadRef = { account: string; id: string };

export type SyncProgress = { accountId: string; done: number; total: number };

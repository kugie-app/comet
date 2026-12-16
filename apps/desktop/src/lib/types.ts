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

export type AccountStats = { messages: number; bytes: number };

export type DisconnectPreview = AccountStats & { scheduled: { summary: string; sendAt: number }[] };

export type Disconnected = { bytes: number; revoked: boolean };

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
  /** The address the mail came in on when it isn't the account's own: a Google Group, an alias. */
  via?: Addr | null;
};

export type InboxAddress = { email: string; name: string; threads: number };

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
  via?: Addr | null;
};

export type ThreadDetail = { thread: Thread; messages: Message[] };

export type View = "inbox" | "starred";

export type Action = "archive" | "unarchive" | "star" | "unstar" | "trash" | "untrash" | "markRead" | "markUnread";

export type ThreadRef = { account: string; id: string };

export type SyncProgress = { accountId: string; done: number; total: number };

export type StagedFile = { id: string; filename: string; mime: string; size: number };

export type ComposeMode = "new" | "reply" | "replyAll" | "forward";

/** The composer's state; mirrors `compose::Draft` in Rust. */
export type Draft = {
  account: string;
  to: Addr[];
  cc: Addr[];
  bcc: Addr[];
  subject: string;
  html: string;
  text: string;
  quoteHtml: string | null;
  quoteText: string | null;
  threadId: string | null;
  inReplyTo: string | null;
  references: string | null;
  draftId: string | null;
  attachments: StagedFile[];
  mode: ComposeMode;
};

export type Queued = { id: string; sendAt: number; summary: string };
export type OutboxSent = { id: string; summary: string; late: boolean; sendAt: number };
export type OutboxFailed = { id: string; summary: string; error: string; draft: string | null };

export type AiProvider = "openrouter" | "custom";

export type AiSettings = {
  enabled: boolean;
  provider: AiProvider;
  baseUrl: string;
  /** Sorts mail; a decisions model by default. */
  model: string;
  /** Writes and summarises. */
  chatModel: string;
  sorting: boolean;
  write: boolean;
  summaries: boolean;
  keyHint: string | null;
  keyError: string | null;
  prices: { inputPerM: number; outputPerM: number };
};

export type AiPatch = Partial<Pick<AiSettings, "enabled" | "provider" | "baseUrl" | "model" | "chatModel" | "sorting" | "write" | "summaries">>;

export type SortReport = { sorted: number; moves: { to: ThreadKind; fromCategory: string | null; count: number }[] };

export type AiFeature = "sorting" | "write" | "summary";

export type UsageReport = {
  days: number;
  model: string;
  emails: number;
  emailsBefore: number;
  tokens: number;
  tokensBefore: number;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  corrections: number;
  daily: { date: string; sorting: number; write: number; summary: number }[];
  byFeature: { key: AiFeature; tokens: number }[];
  byAccount: { key: string; tokens: number }[];
};

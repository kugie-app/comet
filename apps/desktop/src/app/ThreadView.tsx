import {
  AttachmentChip,
  BlockedImagesNotice,
  CollapsedMessage,
  Icon,
  IconButton,
  Kbd,
  MessageHeader,
  ReplyBar,
  colorFor,
  initialsOf,
} from "@comet/ui";
import type * as React from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { linkParts, splitPlainText } from "../lib/html";
import { openUrl } from "../lib/open";
import { call } from "../lib/ipc";
import { messageTime } from "../lib/time";
import type { AttachmentMeta, Message, ThreadDetail } from "../lib/types";
import { HtmlBody } from "./HtmlBody";

export function fileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export function fileType(a: Pick<AttachmentMeta, "mime" | "filename">): string {
  const ext = a.filename.split(".").pop()?.toLowerCase() ?? "";
  if (a.mime === "application/pdf" || ext === "pdf") return "PDF";
  if (a.mime.startsWith("image/")) return "IMG";
  if (/zip|compressed|tar|gzip/.test(a.mime) || ["zip", "rar", "7z", "gz"].includes(ext)) return "ZIP";
  if (/word|document|text|sheet|excel|presentation/.test(a.mime) || ["doc", "docx", "txt", "xls", "xlsx", "csv", "key", "pages"].includes(ext))
    return "DOC";
  return ext.slice(0, 4).toUpperCase() || "FILE";
}

const isMe = (m: Message) => m.from.email.toLowerCase() === m.accountId.toLowerCase() || m.labels.includes("SENT");
const nameOf = (m: Message) => (isMe(m) ? "You" : m.from.name || m.from.email);

/** "3 messages · Ayu Pratiwi, Bima Santoso and you" */
export function threadMeta(messages: Message[]): string {
  const names: string[] = [];
  let you = false;
  const add = (name: string, email: string, account: string) => {
    if (email.toLowerCase() === account.toLowerCase()) you = true;
    else if (!names.includes(name || email)) names.push(name || email);
  };
  for (const m of messages) {
    if (isMe(m)) you = true;
    else add(m.from.name, m.from.email, m.accountId);
    for (const r of [...m.to, ...m.cc]) add(r.name, r.email, m.accountId);
  }
  const who = you ? (names.length ? `${names.join(", ")} and you` : "you") : names.join(", ");
  const n = messages.length;
  return `${n} ${n === 1 ? "message" : "messages"} · ${who}`;
}

/** "to you, Bima Santoso" */
function recipients(m: Message): string {
  const list = [...m.to, ...m.cc].map((r) => (r.email.toLowerCase() === m.accountId.toLowerCase() ? "you" : r.name || r.email));
  return list.length ? `to ${list.join(", ")}` : "";
}

export type ThreadViewProps = {
  detail: ThreadDetail;
  position: { index: number; total: number } | null;
  crumb: string;
  fromAccount: string;
  loadImages: boolean;
  onLoadImages: () => void;
  onBack: () => void;
  onStar: () => void;
  onArchive: () => void;
  onReply: () => void;
  /** Replaces the reply bar, e.g. with an open inline reply. */
  dock?: React.ReactNode;
};

// Paper: 03 Thread reader (aIY)
export function ThreadView({
  detail,
  position,
  crumb,
  fromAccount,
  loadImages,
  onLoadImages,
  onBack,
  onStar,
  onArchive,
  onReply,
  dock,
}: ThreadViewProps) {
  const { thread, messages } = detail;
  const [opened, setOpened] = useState<Set<string>>(() => initialOpen(messages));
  useEffect(() => setOpened(initialOpen(messages)), [thread.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const scroller = useRef<HTMLDivElement>(null);
  const docked = !!dock;
  // Opening a conversation puts the keyboard in it: arrows, Page Down and Space scroll at once.
  useEffect(() => {
    scroller.current?.focus({ preventScroll: true });
  }, [thread.id]);
  useEffect(() => {
    if (docked) scroller.current?.scrollTo?.({ top: scroller.current.scrollHeight, behavior: "smooth" });
  }, [docked]);
  const last = messages[messages.length - 1];
  const replyTo = last ? (isMe(last) ? last.to[0]?.name || last.to[0]?.email || "" : last.from.name.split(" ")[0] || last.from.email) : "";

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div ref={scroller} tabIndex={-1} data-thread-scroller className="min-h-0 flex-1 overflow-y-auto pt-7 pb-4 outline-none">
        <div className="column flex flex-col gap-2">
          <div className="flex flex-col gap-1.5 pb-2">
            <button type="button" onClick={onBack} className="flex items-center gap-2 self-start text-meta text-ink-faint">
              <Kbd>Esc</Kbd>
              <span>{crumb}</span>
              {position && (
                <>
                  <span>/</span>
                  <span className="text-ink-soft">
                    {position.index + 1} of {position.total}
                  </span>
                </>
              )}
            </button>
            <div className="flex items-center gap-3">
              <h1 className="flex-1 text-lead leading-8 font-medium tracking-title text-ink select-text">
                {thread.subject || "(no subject)"}
              </h1>
              <IconButton label={thread.starred ? "Unstar (S)" : "Star (S)"} onClick={onStar}>
                <Icon
                  name="star"
                  className={thread.starred ? "text-star" : undefined}
                  fill={thread.starred ? "currentColor" : "none"}
                />
              </IconButton>
              <IconButton label="Archive (E)" onClick={onArchive}>
                <Icon name="archive" />
              </IconButton>
            </div>
            <div className="text-meta text-ink-faint">{threadMeta(messages)}</div>
          </div>
          <ThreadSummary account={thread.accountId} threadId={thread.id} count={messages.length} />
          {messages.map((m) =>
            opened.has(m.id) ? (
              <OpenMessage key={m.id} message={m} loadImages={loadImages} onLoadImages={onLoadImages} />
            ) : (
              <CollapsedMessage
                key={m.id}
                from={nameOf(m)}
                initials={initialsOf(nameOf(m))}
                color={colorFor(m.from.email)}
                snippet={m.snippet}
                time={messageTime(m.internalDate)}
                onClick={() => setOpened((s) => new Set(s).add(m.id))}
              />
            ),
          )}
        </div>
      </div>
      <div className="column shrink-0 pb-5">
        {dock ?? <ReplyBar to={`${replyTo}`} fromAccount={fromAccount} onClick={onReply} />}
      </div>
    </div>
  );
}

function initialOpen(messages: Message[]): Set<string> {
  const s = new Set(messages.filter((m) => m.labels.includes("UNREAD")).map((m) => m.id));
  const last = messages[messages.length - 1];
  if (last) s.add(last.id);
  return s;
}

function OpenMessage({
  message: m,
  loadImages,
  onLoadImages,
}: {
  message: Message;
  loadImages: boolean;
  onLoadImages: () => void;
}) {
  const [allowed, setAllowed] = useState(false);
  const [blocked, setBlocked] = useState(0);
  const [inline, setInline] = useState<Record<string, string> | undefined>(undefined);
  const remote = loadImages || allowed;

  useEffect(() => {
    let live = true;
    call("images_allowed", { email: m.from.email }).then((a) => live && setAllowed(a), () => {});
    if (m.attachments.some((a) => a.contentId))
      call("message_inline_images", { account: m.accountId, messageId: m.id }).then((x) => live && setInline(x), () => {});
    return () => {
      live = false;
    };
  }, [m.accountId, m.id, m.from.email, m.attachments]);

  const files = useMemo(() => m.attachments.filter((a) => !a.inline || !a.contentId), [m.attachments]);
  const plain = useMemo(() => (m.bodyHtml ? null : splitPlainText(m.bodyText ?? m.snippet)), [m.bodyHtml, m.bodyText, m.snippet]);
  const onBlocked = useCallback((n: number) => setBlocked(n), []);
  const name = isMe(m) ? "You" : m.from.name || m.from.email;

  const open = (a: AttachmentMeta, mode: "quickLook" | "save") =>
    void call("attachment_open", { account: m.accountId, messageId: m.id, index: a.index, mode }).catch(() => {});

  return (
    <article
      data-message={m.id}
      className="flex flex-col gap-4 rounded-panel border border-line-strong bg-raised p-5"
    >
      <MessageHeader
        name={name}
        address={m.from.email}
        to={recipients(m)}
        time={messageTime(m.internalDate)}
        initials={initialsOf(name)}
        color={colorFor(m.from.email)}
      />
      {/* Above the body, where it's seen before scrolling through a long newsletter. */}
      {blocked > 0 && !remote && (
        <div className="pl-11">
          <BlockedImagesNotice
            count={blocked}
            onLoad={onLoadImages}
            onAlways={() => {
              setAllowed(true);
              void call("images_allow_sender", { email: m.from.email });
            }}
          />
        </div>
      )}
      <div className="flex flex-col gap-3 pl-11 text-body tracking-[-0.011em] text-ink-2 select-text">
        {m.bodyHtml ? (
          <HtmlBody html={m.bodyHtml} remoteImages={remote} inline={inline} onBlocked={onBlocked} />
        ) : (
          plain?.paragraphs.map((p, i) => (
            <p key={i} className="whitespace-pre-wrap">
              {linkParts(p).map((part, j) =>
                "href" in part ? (
                  <a
                    key={j}
                    href={part.href}
                    onClick={(e) => {
                      e.preventDefault();
                      void openUrl(part.href);
                    }}
                    className="text-[#828fff] underline decoration-[#828fff]/40 underline-offset-2 hover:decoration-[#828fff]"
                  >
                    {part.text}
                  </a>
                ) : (
                  part.text
                ),
              )}
            </p>
          ))
        )}
      </div>
      {files.length > 0 ? (
        <div className="flex flex-col gap-3 pl-11">
          <div className="flex flex-wrap gap-2">
            {files.map((a) => (
              <AttachmentChip
                key={a.index}
                data-attachment
                role="button"
                tabIndex={0}
                title="Click to preview · ⌥-click to save to Downloads"
                className="cursor-default hover:border-line-strong"
                name={a.filename}
                size={fileSize(a.size)}
                type={fileType(a)}
                onClick={(e) => open(a, e.altKey ? "save" : "quickLook")}
              />
            ))}
          </div>
        </div>
      ) : null}
    </article>
  );
}

/** Threads with this many messages get an AI summary, when summaries are on. */
export const SUMMARY_MIN_MESSAGES = 6;

/** A two-line AI summary above long threads. Built in code; nothing shows when AI is off. */
function ThreadSummary({ account, threadId, count }: { account: string; threadId: string; count: number }) {
  const [text, setText] = useState<string | null>(null);
  useEffect(() => {
    setText(null);
    if (count < SUMMARY_MIN_MESSAGES) return;
    let live = true;
    call("ai_summary", { account, threadId }).then((t) => live && setText(t), () => {});
    return () => {
      live = false;
    };
  }, [account, threadId, count]);
  if (!text) return null;
  return (
    <section aria-label="Summary" className="flex gap-2.5 rounded-control border border-line bg-white/[0.025] px-3.5 py-3">
      <Icon name="sparkle" className="mt-0.5 shrink-0 text-accent" />
      <p className="text-ui text-ink-2 select-text">{text}</p>
    </section>
  );
}

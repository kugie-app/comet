import { toast } from "@comet/ui";
import { useEffect, useState } from "react";
import { call, inTauri, listen } from "../lib/ipc";
import type { ThreadDetail, ThreadRef } from "../lib/types";
import { errorMessage } from "../lib/types";
import { act } from "./actions";
import { useScreenCommands } from "./commands";
import { useKeys } from "./keys";
import { InlineReply } from "./compose/Composer";
import { replyDraft } from "./compose/draft";
import { ThreadView } from "./ThreadView";
import type { Account, Draft } from "../lib/types";

function useThread(ref: ThreadRef) {
  const [detail, setDetail] = useState<ThreadDetail | null>(null);
  const [gone, setGone] = useState(false);
  useEffect(() => {
    let live = true;
    setDetail(null);
    setGone(false);
    const load = () =>
      call("thread_get", { account: ref.account, id: ref.id }).then(
        (d) => live && setDetail(d),
        () => live && setGone(true),
      );
    void load();
    const off = listen("mail-changed", () => void load());
    return () => {
      live = false;
      void off.then((f) => f());
    };
  }, [ref.account, ref.id]);
  return { detail, gone };
}

const same = (a: ThreadRef, b: ThreadRef) => a.account === b.account && a.id === b.id;

export function ThreadScreen({
  threadRef,
  list,
  crumb,
  accountName,
  onNavigate,
  onBack,
  accounts,
  onCompose,
  onRemind,
}: {
  threadRef: ThreadRef;
  list: ThreadRef[];
  crumb: string;
  accountName: (id: string) => string;
  /** Opens `ref`; `list` replaces the conversations J and K step through. */
  onNavigate: (ref: ThreadRef, list?: ThreadRef[]) => void;
  onBack: () => void;
  accounts: Account[];
  /** Opens the composer dialog (forward, or a reply Undo send brought back). */
  onCompose: (d: Draft) => void;
  onRemind: (refs: ThreadRef[]) => void;
}) {
  const { detail, gone } = useThread(threadRef);
  const [loadImages, setLoadImages] = useState(false);
  const [reply, setReply] = useState<Draft | null>(null);
  useEffect(() => setReply(null), [threadRef.account, threadRef.id]);
  const onReply = (mode: "reply" | "replyAll" | "forward") => {
    if (!detail || detail.messages.length === 0) return;
    const d = replyDraft(detail, mode);
    if (mode === "forward") onCompose(d);
    else setReply(d);
  };
  // Fixture mode only: `?reply=all` opens the inline reply, for screenshots.
  useEffect(() => {
    if (!inTauri && detail && new URLSearchParams(window.location.search).get("reply") === "all")
      setReply({ ...replyDraft(detail, "replyAll"), html: "<p>Thanks Ayu, 40% on sign-off works for us. Wednesday is perfect, send it over</p>" });
  }, [detail?.thread.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const index = list.findIndex((r) => same(r, threadRef));

  useEffect(() => setLoadImages(false), [threadRef.account, threadRef.id]);
  useEffect(() => {
    if (gone) onBack();
  }, [gone, onBack]);
  // Opening a conversation reads it.
  useEffect(() => {
    if (detail?.thread.unread) void call("threads_act", { threads: [threadRef], action: "markRead" }).catch(() => {});
  }, [detail?.thread.id, detail?.thread.unread]); // eslint-disable-line react-hooks/exhaustive-deps

  const neighbour = (step: 1 | -1) => (index >= 0 ? list[index + step] : undefined);
  /** This conversation left the list (archived, trashed): open its neighbour, and forget it so
   *  J, K and the next archive can never come back to it. */
  const leave = () => {
    const next = neighbour(1) ?? neighbour(-1);
    const rest = list.filter((r) => !same(r, threadRef));
    if (next) onNavigate(next, rest);
    else onBack();
  };
  const star = () => {
    if (!detail) return;
    const on = detail.thread.starred;
    void act([threadRef], on ? "unstar" : "star", on ? "Unstarred" : "Starred");
  };
  const archive = () => {
    void act([threadRef], "archive", "Archived");
    leave();
  };
  const quickLook = () => {
    const last = detail?.messages[detail.messages.length - 1];
    const a = last?.attachments.find((x) => !x.inline || !x.contentId);
    if (!last || !a) {
      // Nothing to preview: Space pages down, as it does everywhere else.
      const s = document.querySelector<HTMLElement>("[data-thread-scroller]");
      s?.scrollBy({ top: s.clientHeight * 0.85, behavior: "smooth" });
      return;
    }
    call("attachment_open", { account: last.accountId, messageId: last.id, index: a.index, mode: "quickLook" }).catch((e) =>
      toast(errorMessage(e)),
    );
  };

  useKeys({
    escape: () => (reply ? setReply(null) : onBack()),
    j: () => {
      const n = neighbour(1);
      if (n) onNavigate(n);
    },
    k: () => {
      const n = neighbour(-1);
      if (n) onNavigate(n);
    },
    e: archive,
    s: star,
    i: () => setLoadImages(true),
    "#": () => {
      void act([threadRef], "trash", "Moved to Trash");
      leave();
    },
    u: () => {
      void act([threadRef], "markUnread", "Marked unread");
      onBack();
    },
    space: quickLook,
    h: () => {
      onRemind([threadRef]);
    },
    "shift+u": () => void act([threadRef], "markRead", "Marked as read"),
    r: () => onReply("reply"),
    "shift+r": () => onReply("replyAll"),
    f: () => onReply("forward"),
  });

  const starred = !!detail?.thread.starred;
  useScreenCommands({
    context: detail ? [detail.thread.subject] : null,
    commands: [
      { id: "reply", group: "Actions", label: "Reply", icon: "reply", shortcut: "R", run: () => onReply("reply") },
      { id: "reply-all", group: "Actions", label: "Reply all", icon: "reply", shortcut: "⇧R", run: () => onReply("replyAll") },
      { id: "forward", group: "Actions", label: "Forward", icon: "forward", shortcut: "F", run: () => onReply("forward") },
      { id: "archive", group: "Actions", label: "Archive conversation", icon: "archive", shortcut: "E", run: archive },
      { id: "star", group: "Actions", label: starred ? "Unstar" : "Star", icon: "star", shortcut: "S", run: star },
      { id: "remind", group: "Actions", label: "Remind me…", icon: "clock", shortcut: "H", run: () => onRemind([threadRef]) },
      { id: "unread", group: "Actions", label: "Mark as unread", icon: "mail", shortcut: "U", run: () => void act([threadRef], "markUnread", "Marked unread").then(onBack) },
      { id: "images", group: "Actions", label: "Load remote images", icon: "imageBlocked", shortcut: "I", run: () => setLoadImages(true) },
      { id: "trash", group: "Actions", label: "Move to Trash", icon: "trash", shortcut: "#", run: () => void act([threadRef], "trash", "Moved to Trash").then(leave) },
    ],
  });

  if (!detail) return <div className="flex-1" />;
  return (
    <ThreadView
      detail={detail}
      position={index >= 0 ? { index, total: list.length } : null}
      crumb={crumb}
      fromAccount={accountName(detail.thread.accountId)}
      loadImages={loadImages}
      onLoadImages={() => setLoadImages(true)}
      onBack={onBack}
      onStar={star}
      onArchive={archive}
      onReply={() => onReply("reply")}
      dock={
        reply && (
          <InlineReply
            key={`${reply.mode}-${threadRef.id}`}
            initial={reply}
            accounts={accounts}
            onClose={() => setReply(null)}
            reopen={onCompose}
          />
        )
      }
    />
  );
}

import { toast } from "@comet/ui";
import { useEffect, useState } from "react";
import { call, listen } from "../lib/ipc";
import type { ThreadDetail, ThreadRef } from "../lib/types";
import { errorMessage } from "../lib/types";
import { act } from "./actions";
import { useKeys } from "./keys";
import { ThreadView } from "./ThreadView";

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
  onReply,
}: {
  threadRef: ThreadRef;
  list: ThreadRef[];
  crumb: string;
  accountName: (id: string) => string;
  onNavigate: (ref: ThreadRef) => void;
  onBack: () => void;
  onReply: (mode: "reply" | "replyAll" | "forward") => void;
}) {
  const { detail, gone } = useThread(threadRef);
  const [loadImages, setLoadImages] = useState(false);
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
  const leave = () => {
    const next = neighbour(1) ?? neighbour(-1);
    if (next) onNavigate(next);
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
    if (!last || !a) return;
    call("attachment_open", { account: last.accountId, messageId: last.id, index: a.index, mode: "quickLook" }).catch((e) =>
      toast(errorMessage(e)),
    );
  };

  useKeys({
    escape: onBack,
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
    r: () => onReply("reply"),
    "shift+r": () => onReply("replyAll"),
    f: () => onReply("forward"),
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
    />
  );
}

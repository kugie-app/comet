import {
  AiButton,
  AttachmentChip,
  ComposerField,
  Dialog,
  DialogContent,
  DialogTitle,
  Icon,
  IconButton,
  Kbd,
  SendButton,
  cn,
  toast,
} from "@comet/ui";
import type { Editor as TipTap } from "@tiptap/react";
import { useEffect, useRef, useState } from "react";
import { call, inTauri } from "../../lib/ipc";
import type { Account, Draft } from "../../lib/types";
import { LocalFirstNotice, localFirstReminder, noticeDismissed } from "../LocalFirstNotice";
import { fileSize, fileType } from "../ThreadView";
import { WhenPicker } from "../WhenPicker";
import { AiPrompt, textToHtml } from "./AiPrompt";
import { names } from "./draft";
import { Editor } from "./Editor";
import { FromPicker } from "./FromPicker";
import { Recipients } from "./Recipients";
import { sendDraft } from "./send";
import { statusLabel, useComposer } from "./useComposer";

type Props = {
  initial: Draft;
  accounts: Account[];
  onClose: () => void;
  /** Reopens a draft that Undo send took back. */
  reopen: (d: Draft) => void;
};

/** Paper: 04 Composer, new mail (aOT). A dialog over the current screen. */
export function ComposerDialog(props: Props) {
  const c = useComposerFlow(props);
  const { draft, update } = c.composer;
  const [cc, setCc] = useState(draft.cc.length > 0 || draft.bcc.length > 0);
  return (
    <Dialog open onOpenChange={(o) => !o && void c.collapse()}>
      <DialogContent
        aria-describedby={undefined}
        onEscapeKeyDown={(e) => {
          // Esc first closes recipient suggestions.
          if (document.querySelector('[aria-label="Suggestions"]')) e.preventDefault();
        }}
        onKeyDown={c.onKeyDown}
        className="top-24 w-[640px] max-w-[calc(100%-2rem)] translate-y-0 gap-0 overflow-hidden p-0"
        {...c.dropProps}
      >
        <div className="flex h-10 shrink-0 items-center justify-between border-b border-line pr-3 pl-4">
          <DialogTitle className="text-ui font-medium tracking-ui text-ink">{title(draft.mode)}</DialogTitle>
          <div className="flex items-center gap-2">
            <span className="text-meta text-ink-faint">{statusLabel(c.composer.status)}</span>
            <Kbd size="sm">Esc</Kbd>
          </div>
        </div>
        <ComposerField label="From" className="h-11">
          <FromPicker accounts={props.accounts} value={draft.account} onChange={(account) => update({ account })} />
          <span className="ml-auto text-meta text-ink-faint">
            {props.accounts
              .filter((a) => a.position < 9)
              .map((a) => `⌃${a.position + 1}`)
              .join(" ")}{" "}
            to switch
          </span>
        </ComposerField>
        <ComposerField
          label="To"
          trailing={
            !cc && (
              <button type="button" onClick={() => setCc(true)} className="text-meta text-ink-faint hover:text-ink-soft">
                Cc Bcc
              </button>
            )
          }
        >
          <Recipients label="To" value={draft.to} onChange={(to) => update({ to })} autoFocus={draft.to.length === 0} />
        </ComposerField>
        {cc && (
          <>
            <ComposerField label="Cc">
              <Recipients label="Cc" value={draft.cc} onChange={(v) => update({ cc: v })} />
            </ComposerField>
            <ComposerField label="Bcc">
              <Recipients label="Bcc" value={draft.bcc} onChange={(v) => update({ bcc: v })} />
            </ComposerField>
          </>
        )}
        <ComposerField label="Subject" className="h-11">
          <input
            aria-label="Subject"
            value={draft.subject}
            onChange={(e) => update({ subject: e.target.value })}
            className="h-full flex-1 bg-transparent text-ui font-medium tracking-ui text-ink outline-none"
          />
        </ComposerField>
        <div className="flex max-h-[50vh] min-h-[240px] flex-col gap-3 overflow-y-auto py-5 pr-4 pl-20">
          <Editor
            initialHtml={draft.html}
            autofocus={draft.to.length > 0}
            onChange={(html, text) => update({ html, text })}
            onReady={c.setEditor}
            className="flex-1"
          />
          {draft.quoteHtml && <p className="text-meta text-ink-faint">{draft.mode === "forward" ? "Forwarded message below" : "Quoted text hidden"}</p>}
          <Attachments c={c} />
        </div>
        {c.aiPrompt}
        <div className="flex h-14 shrink-0 items-center gap-2.5 border-t border-line pr-3 pl-4">
          <SendButton onClick={() => void c.send()} />
          <AiButton onClick={c.ai} />
          <div className="flex-1" />
          <IconButton label="Attach files" onClick={() => c.fileInput.current?.click()}>
            <Icon name="paperclip" />
          </IconButton>
          <button
            type="button"
            onClick={() => void c.later()}
            className="flex items-center gap-1.5 rounded-row px-2.5 py-1.5 text-ui hover:bg-hover"
          >
            <span className="font-medium text-ink-soft">Send later</span>
            <span className="text-ink-faint">⌘⇧L</span>
          </button>
        </div>
        {c.extras}
      </DialogContent>
    </Dialog>
  );
}

/** Paper: 04 Composer, inline reply (aTL). Docked under the thread. */
export function InlineReply(props: Props) {
  const c = useComposerFlow(props);
  const { draft, update } = c.composer;
  const verb = draft.mode === "replyAll" ? "Reply all to" : "Reply to";
  return (
    <div
      onKeyDown={c.onKeyDown}
      className="relative flex flex-col rounded-panel border border-white/16 bg-raised"
      {...c.dropProps}
    >
      <div className="flex h-10 shrink-0 items-center gap-2 border-b border-line px-4">
        <Icon name="reply" className="text-ink-soft" />
        <span className="min-w-0 truncate text-meta text-ink-faint">
          {verb} <span className="font-medium text-ink-2">{names([...draft.to, ...draft.cc])}</span> from
        </span>
        <FromPicker small accounts={props.accounts} value={draft.account} onChange={(account) => update({ account })} />
        <span className="ml-auto text-meta text-ink-faint">{statusLabel(c.composer.status)}</span>
      </div>
      <div className="flex max-h-[40vh] flex-col gap-2.5 overflow-y-auto p-4">
        <Editor initialHtml={draft.html} onChange={(html, text) => update({ html, text })} onReady={c.setEditor} />
        <Attachments c={c} />
      </div>
      {c.aiPrompt}
      <div className="flex items-center gap-2.5 pt-2.5 pr-3 pb-3 pl-4">
        <SendButton onClick={() => void c.send()} />
        <AiButton onClick={c.ai} />
        <div className="flex-1" />
        <IconButton label="Attach files" onClick={() => c.fileInput.current?.click()}>
          <Icon name="paperclip" />
        </IconButton>
        <span className="text-meta text-ink-faint">Quoted text hidden · Esc to collapse</span>
      </div>
      {c.extras}
    </div>
  );
}

function title(mode: Draft["mode"]) {
  return mode === "forward" ? "Forward" : mode === "new" ? "New message" : "Reply";
}

function Attachments({ c }: { c: ReturnType<typeof useComposerFlow> }) {
  const files = c.composer.draft.attachments;
  if (!files.length) return null;
  return (
    <div className="flex flex-wrap gap-2">
      {files.map((f) => (
        <AttachmentChip
          key={f.id}
          name={f.filename}
          size={fileSize(f.size)}
          type={fileType(f)}
          hint=""
          onRemove={() => c.composer.detach(f)}
        />
      ))}
    </div>
  );
}

function useComposerFlow({ initial, accounts, onClose, reopen }: Props) {
  const composer = useComposer(initial);
  const [step, setStep] = useState<"edit" | "notice" | "pick">("edit");
  const [dismissed, setDismissed] = useState(false);
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  // Files dropped from Finder arrive as paths through Tauri, not as DOM drop events.
  useEffect(() => {
    if (!inTauri) return;
    let off: (() => void) | undefined;
    let live = true;
    void import("@tauri-apps/api/webview").then(({ getCurrentWebview }) =>
      getCurrentWebview()
        .onDragDropEvent((e) => {
          if (e.payload.type === "drop") void composer.attachPaths(e.payload.paths);
        })
        .then((f) => (live ? (off = f) : f())),
    );
    return () => {
      live = false;
      off?.();
    };
  }, [composer.attachPaths]);

  const send = async (at?: number) => {
    const d = await composer.finish();
    if (await sendDraft(d, reopen, at)) {
      composer.close();
      onClose();
    }
  };
  const collapse = async () => {
    const kept = await composer.keep();
    onClose();
    if (kept) toast(composer.status === "offline" ? "Kept here; it saves to Gmail drafts when you're back online." : "Saved to Gmail drafts");
  };
  const later = async () => {
    const seen = await noticeDismissed("sendLater");
    setDismissed(seen);
    setStep(seen ? "pick" : "notice");
  };
  const saveAsDraft = async () => {
    setStep("edit");
    await composer.save();
    composer.close();
    onClose();
    toast("Saved to Gmail drafts. Open it in Gmail to schedule it there.");
  };
  const [editor, setEditor] = useState<TipTap | null>(null);
  const [writing, setWriting] = useState<{ busy: boolean; error: string | null } | null>(null);
  const ai = () => setWriting((w) => (w ? null : { busy: false, error: null }));
  const runAi = async (instruction: string) => {
    const before = composer.draft;
    setWriting({ busy: true, error: null });
    try {
      const text = await call("ai_write", { account: before.account, threadId: before.threadId, instruction, draft: before.text });
      const html = textToHtml(text);
      editor?.commands.setContent(html, { emitUpdate: false });
      composer.update({ html, text });
      setWriting(null);
      editor?.commands.focus("end");
      toast(before.text.trim() ? "Rewritten with AI" : "Written with AI", {
        action: {
          label: "Undo",
          onClick: () => {
            editor?.commands.setContent(before.html, { emitUpdate: false });
            composer.update({ html: before.html, text: before.text });
          },
        },
      });
    } catch (e) {
      const err = e as { kind?: string; message?: string };
      setWriting({ busy: false, error: err.message ?? String(e) });
    }
  };
  const aiPrompt = writing && (
    <AiPrompt
      rewriting={!!composer.draft.text.trim()}
      busy={writing.busy}
      error={writing.error}
      onRun={(i) => void runAi(i)}
      onClose={() => {
        setWriting(null);
        editor?.commands.focus();
      }}
    />
  );

  const onKeyDown = (e: React.KeyboardEvent) => {
    const mod = e.metaKey;
    const key = e.key.toLowerCase();
    if (mod && e.key === "Enter") {
      e.preventDefault();
      void send();
    } else if (mod && e.shiftKey && key === "l") {
      e.preventDefault();
      void later();
    } else if (mod && key === "j") {
      e.preventDefault();
      ai();
    } else if (mod && e.shiftKey && e.key === "Backspace") {
      e.preventDefault();
      void composer.discard().then(() => {
        onClose();
        toast("Draft discarded");
      });
    } else if (e.ctrlKey && /^Digit[1-9]$/.test(e.code)) {
      e.preventDefault();
      const a = accounts.find((x) => x.position === Number(e.code.slice(5)) - 1);
      if (a) composer.update({ account: a.id });
    } else if (e.key === "Escape" && step === "edit" && !document.querySelector('[aria-label="Suggestions"]')) {
      e.preventDefault();
      e.stopPropagation();
      void collapse();
    }
  };

  const dropProps = {
    onDragOver: (e: React.DragEvent) => {
      if (e.dataTransfer.types.includes("Files")) {
        e.preventDefault();
        setDragging(true);
      }
    },
    onDragLeave: () => setDragging(false),
    onDrop: (e: React.DragEvent) => {
      setDragging(false);
      if (e.dataTransfer.files.length) {
        e.preventDefault();
        void composer.attach(Array.from(e.dataTransfer.files));
      }
    },
  };

  const extras = (
    <>
      <input
        ref={fileInput}
        type="file"
        multiple
        hidden
        onChange={(e) => {
          if (e.target.files) void composer.attach(Array.from(e.target.files));
          e.target.value = "";
        }}
      />
      {dragging && (
        <div className={cn("pointer-events-none absolute inset-0 flex items-center justify-center rounded-panel border border-dashed border-accent bg-accent/10 text-ui text-ink")}>
          Drop to attach
        </div>
      )}
      <LocalFirstNotice
        feature="sendLater"
        open={step === "notice"}
        onAlternative={() => void saveAsDraft()}
        onContinue={() => setStep("pick")}
        onCancel={() => setStep("edit")}
      />
      <WhenPicker
        open={step === "pick"}
        title="Send later"
        note={dismissed ? localFirstReminder("sendLater") : "Comet sends it from this Mac; if it's closed then, it sends when you open it."}
        onPick={(at) => {
          setStep("edit");
          void send(at);
        }}
        onCancel={() => setStep("edit")}
      />
    </>
  );

  return { composer, send, collapse, later, ai, aiPrompt, setEditor, onKeyDown, dropProps, extras, fileInput };
}

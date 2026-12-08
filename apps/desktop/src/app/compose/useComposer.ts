import { useCallback, useEffect, useRef, useState } from "react";
import { call } from "../../lib/ipc";
import type { Draft, StagedFile } from "../../lib/types";
import { errorMessage } from "../../lib/types";
import { isBlank } from "./draft";

export type SaveStatus = "idle" | "saving" | "saved" | "offline";

const AUTOSAVE_MS = 1500;

/** A composer's draft, autosaved to Gmail drafts while you type. */
export function useComposer(initial: Draft) {
  const [draft, setDraft] = useState(initial);
  const [status, setStatus] = useState<SaveStatus>(initial.draftId ? "saved" : "idle");
  const ref = useRef(draft);
  ref.current = draft;
  const dirty = useRef(false);
  const closed = useRef(false);
  const saving = useRef<Promise<void> | null>(null);

  const save = useCallback(async () => {
    const d = ref.current;
    if (closed.current || isBlank(d)) return;
    dirty.current = false;
    setStatus("saving");
    const run = call("draft_save", { draft: d }).then(
      (draftId) => {
        if (!ref.current.draftId) setDraft((x) => ({ ...x, draftId }));
        ref.current = { ...ref.current, draftId };
        setStatus("saved");
      },
      () => setStatus("offline"),
    );
    saving.current = run;
    await run;
  }, []);

  useEffect(() => {
    if (!dirty.current) return;
    const t = setTimeout(() => void save(), AUTOSAVE_MS);
    return () => clearTimeout(t);
  }, [draft, save]);

  const update = useCallback((patch: Partial<Draft>) => {
    dirty.current = true;
    setDraft((d) => ({ ...d, ...patch }));
  }, []);

  const attach = useCallback(
    async (files: Iterable<File>) => {
      for (const f of files) {
        try {
          const data = await fileBase64(f);
          const staged = await call("compose_attach", { filename: f.name, mime: f.type, data });
          update({ attachments: [...ref.current.attachments, staged] });
        } catch (e) {
          const { toast } = await import("@comet/ui");
          toast(`${f.name}: ${errorMessage(e)}`);
        }
      }
    },
    [update],
  );

  const attachPaths = useCallback(
    async (paths: string[]) => {
      for (const path of paths) {
        try {
          const staged = await call("compose_attach_path", { path });
          update({ attachments: [...ref.current.attachments, staged] });
        } catch (e) {
          const { toast } = await import("@comet/ui");
          toast(errorMessage(e));
        }
      }
    },
    [update],
  );

  const detach = useCallback(
    (f: StagedFile) => {
      void call("compose_detach", { id: f.id });
      update({ attachments: ref.current.attachments.filter((a) => a.id !== f.id) });
    },
    [update],
  );

  /** The latest draft, with any save in flight finished, for sending. */
  const finish = useCallback(async () => {
    if (saving.current) await saving.current.catch(() => {});
    return ref.current;
  }, []);

  /** Stops autosaving; the composer is going away. */
  const close = useCallback(() => {
    closed.current = true;
  }, []);

  /** Closes, keeping what was written as a Gmail draft. Returns whether one was kept. */
  const keep = useCallback(async () => {
    if (isBlank(ref.current)) {
      await discard();
      return false;
    }
    if (dirty.current || !ref.current.draftId) await save();
    closed.current = true;
    return true;
  }, [save]); // eslint-disable-line react-hooks/exhaustive-deps

  const discard = useCallback(async () => {
    closed.current = true;
    const d = ref.current;
    for (const f of d.attachments) void call("compose_detach", { id: f.id });
    if (d.draftId) await call("draft_discard", { account: d.account, draftId: d.draftId }).catch(() => {});
  }, []);

  return { draft, update, status, attach, attachPaths, detach, finish, close, keep, discard, save };
}

function fileBase64(f: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).replace(/^data:[^,]*,/, ""));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(f);
  });
}

export function statusLabel(s: SaveStatus): string {
  return s === "saving" ? "Saving…" : s === "saved" ? "Draft saved" : s === "offline" ? "Not saved, offline" : "";
}

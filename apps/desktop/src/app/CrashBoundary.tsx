import { Button } from "@comet/ui";
import { Component, type ErrorInfo, type ReactNode } from "react";
import { reportRenderError } from "../lib/crash";
import { diag } from "../lib/diag";

/**
 * Catches a render crash anywhere in the app. Without it React unmounts everything and Comet
 * shows an empty window; with it the user gets a way back, and the crash reaches the log (and a
 * crash report, if they turned those on).
 */
export class CrashBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    diag.error("render_crash", { name: error.name, message: error.message });
    void reportRenderError(error, info.componentStack ?? undefined);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 bg-panel text-center">
        <h1 className="text-lead font-semibold text-ink">Comet hit a snag</h1>
        <p className="max-w-[420px] text-ui text-ink-soft">
          Something on this screen broke. Your mail is safe: it's all in Gmail and in Comet's cache. Reloading usually fixes it.
        </p>
        <Button size="sm" onClick={() => window.location.reload()}>
          Reload Comet
        </Button>
      </div>
    );
  }
}

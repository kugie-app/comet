# Crash reports

Comet can send crash reports to Kugie's Sentry. It does so only for people who say yes, and only from release builds.

## For people using Comet

- **Off until you say yes.** Comet asks once, after setup. You can change your answer any time in **Settings › About Comet › Send crash reports**. A change takes effect after a restart.
- **What a report holds:**
  - the error or crash, with its stack trace through Comet's code;
  - for a freeze, which kind it was (`main_thread_hang`, `store_lock_held`, `store_lock_stalled`, `ipc_pending`, `ui_thread_stall`, `shortcut_blocked`), how long it lasted, how much of that Comet spent working, and the place in Comet's code that held things up;
  - Comet's version, macOS version and the Mac's model;
  - up to 50 of Comet's own diagnostics lines from before the error (`ipc_slow cmd=threads_act ms=3200`).
- **What a report never holds:** mail, subjects, names, email addresses, links, your IP address, or your Mac's name. Clicks, keystrokes, console output, network requests and screen recordings are never collected. Like any server, Sentry sees the address a report comes from; with IP storage off it keeps only the country it maps to, never the address.
- **How that's enforced:** every text field in a report goes through the same scrubber as the local log. It masks email addresses and cuts links to their domain. The scrubber runs once in the Rust core (`src-tauri/src/crash.rs`, `diag.rs`) and once in the UI (`src/lib/crash.ts`, `scrub.ts`), and tests feed both real-looking addresses, links and subjects. Sentry's SDK code isn't even downloaded into the UI unless you said yes.

The local diagnostics log is separate and stays on your Mac (see the README).

## For maintainers: setting up the Sentry project

Do this once, before the first release that has the Sentry variables (see RELEASING.md):

1. Create one project (platform: **Rust**). The desktop app's Rust core and its UI both report to it, as release `comet@<version>`.
2. **Settings › Security & Privacy** (organization) and **Project › Settings › Security & Privacy**:
   - turn on **Data Scrubber** and **Use Default Scrubbers**;
   - turn on **Prevent Storing of IP Addresses**;
   - add `email` and `ip` to **Additional Sensitive Fields**.
3. **Project › Settings › Client Keys**: copy the DSN into the `SENTRY_DSN` repository variable.
4. Create an org auth token for `SENTRY_AUTH_TOKEN` (repository secret).
5. Optional: an alert for new issues, and one for the `hang` tag, so freezes show up next to crashes.

To check a release end to end, turn crash reports on, restart, and press **Settings › About Comet › Send a test report**. Two events arrive, tagged `test:true`: one from the Rust core and one from the UI. Each message names `test-user@example.com`, which must show up as `<email>`. If it doesn't, scrubbing is broken.

Hang reports are grouped by kind (fingerprint `hang` + kind). Each running copy of Comet sends at most one per kind every 10 minutes. `store_lock_stalled` is a lock held long with almost no CPU used: the Mac was short on memory or its disk was slow, rather than Comet doing slow work. `sync_now` and `account_connect` wait on Gmail or on the person signing in, so a slow one is only logged.

---

Comet's Sentry account is provided through [Sentry's open-source program](https://sentry.io/for/open-source/). Thank you, Sentry.

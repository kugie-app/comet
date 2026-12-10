# Comet

**An open-source, keyboard-first Mac mail client. Conversations first, stacks for the rest.**

Most of an inbox is newsletters, notifications and receipts, and the mail from real people gets buried under it. Comet puts **conversations with people at the top** and gathers **everything else into stacks** below. You can open a stack to read it, or archive the whole stack with one shortcut. There are no folders or labels and no sidebar, only your inbox, starred mail and search.

Comet runs locally on your Mac. You connect Gmail with **your own Google OAuth client**, and no server sits between you and your mail. It has no subscription.

## Install

```sh
brew install --cask kugie-app/tap/comet-mail
```

Or download `Comet_<version>_universal.dmg` from the [latest release](https://github.com/kugie-app/comet/releases/latest) and drag Comet to Applications. It runs on macOS 11 or later, on Apple silicon and Intel, and updates itself.

The cask is `comet-mail` because Homebrew's own `comet` cask is Perplexity's browser, a different app.

> **Status:** early. Version 0.1.0 is out; expect rough edges and [tell us about them](https://github.com/kugie-app/comet/issues).

**If Comet is useful to you, [star it on GitHub](https://github.com/kugie-app/comet).** Stars help other people find it and tell us to keep building.

## Inspired by Pino

Comet started with [Karri Saarinen](https://x.com/karrisaarinen)'s post, [*Pino: building an email client with stacks over a weekend*](https://x.com/karrisaarinen/status/2125485348407087532). Karri, the co-founder and CEO of Linear, wanted his inbox to work like this:

> Personal conversations at the top, everything else collected into stacks below. Open a stack when you want to read it, or archive it with one shortcut/click.

He built his own over a weekend with agents. That made us believe even more that software as you knew it is dead: you no longer have to wait for someone else to ship the app you want. Comet is our open-source take on his idea, built the same way.

## Features (v1)

- **Conversations first.** Mail from real people sits at the top, across all your Gmail accounts in one inbox.
- **Stacks.** Newsletters, notifications, receipts, social and updates are grouped by rules first (Gmail's categories, list headers, robot senders, people you've written to). With AI on, the unsure ones are sorted by a model. Moving a sender always wins.
- **Clear a stack in one action.** Open a stack to read it by sender, or archive all of it with ⇧E.
- **Comfortable reading.** Threaded conversations, HTML in a sandbox, remote images blocked until you load them, attachments both ways.
- **Write fast.** Rich text basics, Gmail drafts, 10-second undo send, send later, and Write with AI (⌘J).
- **Keyboard everything.** Superhuman-style keys (j/k, e, r/a/f, c, s, #, h, /), ⌘K for anything, ? for the cheat sheet.
- **Offline.** Mail is cached in SQLite on your Mac; Gmail syncs every minute and on focus. Actions queue while you're offline.
- **Stays out of the way.** Notifications only for new mail from people, an unread count on the Dock, and closing the window keeps syncing (⌘Q quits).
- **Bring your own AI key, or none.** [OpenRouter](https://openrouter.ai) is the default: [Jev 1.13](https://openrouter.ai/typesafe/jev-1.13) sorts and Claude Haiku 5.5 writes. Any OpenAI-compatible endpoint works too. Settings › AI usage shows every token and what it cost.

## Set up Gmail with your own Google client

Comet talks to Gmail straight from your Mac with an OAuth client **you** own, so no Kugie server ever sees your mail or tokens. It takes about five minutes:

1. In [Google Cloud](https://console.cloud.google.com), create a project (any name, "Comet" works).
2. **APIs & Services → Library**: enable the **Gmail API**.
3. **OAuth consent screen**: choose *External*, fill in the app name and your email, and add every Gmail address you'll use under **Test users**.
4. **Credentials → Create credentials → OAuth client ID → Desktop app.** There's no redirect URI to set: Comet signs in through a one-time port on `127.0.0.1`.
5. Open Comet, paste the **client ID** and **client secret**, and sign in.

The client ID, secret and refresh tokens are stored in the macOS Keychain and never reach the web view. Google Workspace accounts may need an admin to allow the client under *Security → API controls*. While the consent screen is in *Testing*, Google expires refresh tokens after 7 days; Comet will ask you to sign in again. Publishing the consent screen for yourself avoids that.

Comet asks for `gmail.modify` (read, send, label, archive) only.

## AI (optional)

Comet works fully without AI. To turn it on, add a key in onboarding or **Settings › AI**:

- **OpenRouter** (recommended): make a key at [openrouter.ai/keys](https://openrouter.ai/keys). One key runs both models, and Comet records the cost OpenRouter reports for each call.
  - **Sorting** uses [Jev 1.13](https://openrouter.ai/typesafe/jev-1.13) (`typesafe/jev-1.13`). It is a *decisions* model: it picks a stack for each email through OpenRouter's `/api/alpha/decisions` and writes no prose.
  - **Writing and summaries** use a chat model, `anthropic/claude-haiku-5.5` by default.
  - Both can be changed in Settings › AI.
- **Custom**: any OpenAI-compatible base URL and model names. Comet calls `/chat/completions`, or `/alpha/decisions` next to it for a decisions model.

Comet tries the key before keeping it, in the Keychain. What leaves your Mac:

| Feature | Sends |
|---|---|
| Sorting | sender, subject, Gmail category and a 200-character preview of conversations the rules were unsure about |
| Write with AI (⌘J) | your instruction, the draft, and the thread you're replying to without quoted history |
| Summaries (off by default) | the messages of threads with 6+ messages |

Every call is logged locally to power **Settings › AI usage**.

## Where your data lives

Everything is in `~/Library/Application Support/app.kugie.comet/comet.db` (SQLite) and one Keychain item (service `app.kugie.comet`, account `vault`) that holds the OAuth client, refresh tokens and AI key together. Comet reads it once per launch, so macOS asks for your Keychain password at most once, and only after an update. Disconnecting an account revokes its token at Google, deletes its Keychain entry and clears its cached mail.

## Stack

- [Tauri 2](https://tauri.app) with a Rust core: `comet-store` (SQLite + FTS5), `comet-gmail` (OAuth loopback with PKCE, Gmail REST, history sync), `comet-ai` (OpenAI-compatible client)
- React 19, Tailwind CSS v4 and a shadcn-based UI kit restyled to the Paper designs
- pnpm + Turborepo: `apps/desktop`, `packages/ui`, `packages/tokens`, `packages/tsconfig`

## Development

Prerequisites:

- macOS with Xcode Command Line Tools (`xcode-select --install`)
- [Node.js](https://nodejs.org) 20 or later and [pnpm](https://pnpm.io)
- [Rust](https://rustup.rs) (stable)

```sh
pnpm install
pnpm --filter @comet/desktop tauri dev   # the app, against real Gmail
pnpm --filter @comet/desktop dev         # the UI alone in a browser, on fixture mail
```

The browser build answers every command from in-memory fixtures, so each screen can be worked on without Google. URL switches open screens directly, for example `?settings=usage`, `?onboard=ai`, `?fixture=empty`, `?thread=you@kugie.app/t-offsite` or `?ai=off`.

Tests:

```sh
pnpm turbo run typecheck test                               # React (Vitest)
cd apps/desktop/src-tauri && cargo test --workspace         # Rust, with wiremock fakes for Gmail and the AI provider
pnpm --filter @comet/desktop tauri build --bundles app      # an unsigned .app
```

The app icon's source is `apps/desktop/src-tauri/icons/source/comet.svg`; regenerate the set with `pnpm --filter @comet/desktop tauri icon apps/desktop/src-tauri/icons/source/comet-1024.png`.

Releases are built, signed and notarized by CI from a version tag; see [RELEASING.md](RELEASING.md).

## Contributing

Issues and pull requests are welcome. Please include screenshots or a short recording with any UI change.

The easiest way to support Comet is to [give it a star](https://github.com/kugie-app/comet).

## License

[AGPL-3.0](LICENSE)

---

Built by [Kugie](https://kugie.app). Comet is part of our [open-source tools](https://kugie.app/tools).

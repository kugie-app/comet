# Comet

**An open-source, keyboard-first Mac mail client. Conversations first, stacks for the rest.**

[Website](https://kugie.app/tools/comet) · [Download](https://github.com/kugie-app/comet/releases/latest) · [Report an issue](https://github.com/kugie-app/comet/issues)

![The Comet inbox: conversations with people at the top, newsletters, notifications, receipts and updates gathered into stacks below](docs/screens/inbox.png)

Most of an inbox is newsletters, notifications and receipts, and the mail from real people gets buried under it. Comet puts **conversations with people at the top** and gathers **everything else into stacks** below. You can open a stack to read it, or archive the whole stack with one shortcut. There are no folders or labels and no sidebar, only your inbox, starred mail and search.

Comet runs locally on your Mac. You connect Gmail with **your own Google OAuth client**, and no server sits between you and your mail. It has no subscription. For now it works with Gmail accounts only, on macOS only.

## Install

```sh
brew install --cask kugie-app/tap/comet-mail
```

Or download `Comet_<version>_universal.dmg` from the [latest release](https://github.com/kugie-app/comet/releases/latest) and drag Comet to Applications. It runs on macOS 11 or later, on Apple silicon and Intel, and updates itself.

The cask is `comet-mail` because Homebrew's own `comet` cask is Perplexity's browser, a different app.

> **Status:** early. Version [0.1.1](https://github.com/kugie-app/comet/releases/tag/v0.1.1) is out; expect rough edges and [tell us about them](https://github.com/kugie-app/comet/issues).

After installing, Comet walks you through setup on first launch. You will need a Google OAuth client first: [set one up in about five minutes](#set-up-gmail-with-your-own-google-client).

**If Comet is useful to you, [star it on GitHub](https://github.com/kugie-app/comet).** Stars help other people find it and tell us to keep building.

## Inspired by Pino, and by Linear

Comet started with [Karri Saarinen](https://x.com/karrisaarinen)'s post, [*Pino: building an email client with stacks over a weekend*](https://x.com/karrisaarinen/status/2125485348407087532). Karri, the co-founder and CEO of Linear, wanted his inbox to work like this:

> Personal conversations at the top, everything else collected into stacks below. Open a stack when you want to read it, or archive it with one shortcut/click.

He built his own over a weekend with agents. That made us believe even more that software as you knew it is dead: you no longer have to wait for someone else to ship the app you want. Comet is our open-source take on his idea, built the same way.

Kugie's engineering lives in Linear. Comet was planned there, issue by issue, and we've admired the Linear team's work for a long time: how fast it feels, how much you can do from the keyboard, and how much care goes into the small details. Karri has taste, and Linear is a brand with taste. Comet's dark, quiet look and its keyboard-first feel owe a lot to both. Comet is partly our thank-you for that.

*Comet is an independent project by Kugie. It isn't affiliated with or endorsed by Linear.*

We wrote more about this in [Why we built Comet](https://kugie.app/blog/why-we-built-comet).

## Features (v1)

- **Conversations first.** Mail from real people sits at the top, across all your Gmail accounts in one inbox.
- **Stacks.** Newsletters, notifications, receipts, social and updates are grouped by rules first (Gmail's categories, list headers, robot senders, people you've written to). With AI on, the unsure ones are sorted by a model. Moving a sender always wins.
- **Groups and aliases, without prefixes.** Mail that came through a Google Group, an alias or a plus-address shows the real sender and a chip for the address ("Team"), and loses the group's `[team]` subject tag. ⇧A shows one address at a time; Settings › Accounts renames, colours or hides each.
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
3. **Google Auth Platform**: choose *External*, fill in the app name and your email, and on **Audience** add every Gmail address you'll use under **Test users**.
4. **Credentials → Create credentials → OAuth client ID → Desktop app.** There's no redirect URI to set: Comet signs in through a one-time port on `127.0.0.1`. When Google shows the new client, click **Download JSON**.
5. Open Comet and choose **Load the JSON file from Google**, or paste the **client ID** and **client secret** by hand. Then sign in.
6. **Google Auth Platform → Audience**: under **Publishing status**, click **Publish app** and confirm. The status changes from *Testing* to *In production*. Otherwise Google expires the sign-in every 7 days. If you already signed in while it was in *Testing*, sign in once more after publishing, because that token still expires in 7 days. This is your own unverified client, so Google shows an unverified-app warning at sign-in. Click through it once: **Advanced**, then **Go to [project name] (unsafe)**. No verification submission is needed for personal use.

The client ID, secret and refresh tokens are stored in the macOS Keychain and never reach the web view. Google Workspace accounts may need an admin to allow the client under *Security → API controls*.

Comet asks for `gmail.modify` (read, send, label, archive) only.

## AI (optional)

Comet works fully without AI. To turn it on, add a key in onboarding or **Settings › AI**:

- **OpenRouter** (recommended): make a key at [openrouter.ai/keys](https://openrouter.ai/keys). One key runs both models, and Comet records the cost OpenRouter reports for each call.
  - **Sorting** uses [Jev 1.13](https://openrouter.ai/typesafe/jev-1.13) (`typesafe/jev-1.13`). It is a *decisions* model: it picks a stack for each email through OpenRouter's `/api/alpha/decisions` and writes no prose.
  - **Writing and summaries** use a chat model, `anthropic/claude-haiku-5.5` by default.
  - Both can be changed in Settings › AI.
- **Custom**: any OpenAI-compatible base URL and model names. Comet calls `/chat/completions`, or `/alpha/decisions` next to it for a decisions model.

Comet tests the key before saving it to the Keychain. Here is what leaves your Mac:

| Feature | Sends |
|---|---|
| Sorting | sender, subject, Gmail category and a 200-character preview of conversations the rules were unsure about |
| Write with AI (⌘J) | your instruction, the draft, and the thread you're replying to without quoted history |
| Summaries (off by default) | the messages of threads with 6+ messages |

Every call is logged locally to power **Settings › AI usage**.

## Where your data lives

Everything is in `~/Library/Application Support/app.kugie.comet/comet.db` (SQLite) and one Keychain item (service `app.kugie.comet`, account `vault`) that holds the OAuth client, refresh tokens and AI key together. Comet reads it once per launch, so macOS asks for your Keychain password at most once, and only after an update. Disconnecting an account revokes its token at Google, deletes its Keychain entry and clears its cached mail.

Comet keeps a diagnostics log in `~/Library/Logs/app.kugie.comet/` (five files of 1 MB at most). It records errors, slow commands and moments when the app stopped responding. It never records message content or names, and it masks every email address and cuts every link down to its domain before writing. The log never leaves your Mac on its own: **Settings › About Comet › Diagnostics** shows it, so you can read it before pasting it into a bug report.

**Crash reports are off unless you turn them on.** Comet asks once; you can change your answer in **Settings › About Comet**. If you say yes, Comet sends errors, crashes and moments it stopped responding to Kugie's [Sentry](https://sentry.io): the stack trace, Comet and macOS versions, your Mac model, and the same scrubbed diagnostics lines. It never sends mail, subjects, names, email addresses, links, your IP address or your Mac's name. Builds you make yourself have no crash reporting at all. [What exactly is sent](docs/crash-reports.md).

## Stack

- [Tauri 2](https://tauri.app) with a Rust core: `comet-store` (SQLite + FTS5), `comet-gmail` (OAuth loopback with PKCE, Gmail REST, history sync), `comet-ai` (OpenAI-compatible client)
- React 19, Tailwind CSS v4 and a shadcn-based UI kit restyled to the Paper designs
- pnpm + Turborepo: `apps/desktop`, `packages/ui`, `packages/tokens`, `packages/tsconfig`

## Development

```sh
pnpm install
pnpm --filter @comet/desktop dev         # the UI alone in a browser, on fixture mail
pnpm --filter @comet/desktop tauri dev   # the app, against real Gmail
```

You need macOS, Node.js 20+, pnpm and Rust. [CONTRIBUTING.md](CONTRIBUTING.md) covers setup, tests and how to send a pull request. Releases are built, signed and notarized by CI from a version tag; see [RELEASING.md](RELEASING.md).

## Contributing

Issues and pull requests are welcome; start with [CONTRIBUTING.md](CONTRIBUTING.md). Every commit needs a DCO sign-off (`git commit -s`). Please report security problems privately, as [SECURITY.md](SECURITY.md) describes.

The easiest way to support Comet is to [give it a star](https://github.com/kugie-app/comet).

## Supported by

<a href="https://sentry.io">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/sentry-wordmark-light.svg">
    <img src="docs/assets/sentry-wordmark-dark.svg" alt="Sentry" height="32">
  </picture>
</a>

Comet's crash reports run on [Sentry](https://sentry.io), which supports Comet through its open-source program. Thank you, Sentry. Crash reports are off unless you turn them on; [here's what they contain](docs/crash-reports.md).

## License

[AGPL-3.0](LICENSE)

---

Built by [Kugie](https://kugie.app). Learn more on [Comet's page](https://kugie.app/tools/comet), or see our other [open-source tools](https://kugie.app/tools).

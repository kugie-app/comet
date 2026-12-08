# Comet

**An open-source, keyboard-first Mac mail client. Conversations first, stacks for the rest.**

Most of an inbox is newsletters, notifications and receipts, and the mail from real people gets buried under it. Comet puts **conversations with people at the top** and gathers **everything else into stacks** below. You can open a stack to read it, or archive the whole stack with one shortcut. There are no folders or labels and no sidebar, only your inbox, starred mail and search.

Comet runs locally on your Mac. You connect Gmail with **your own Google OAuth client**, and no server sits between you and your mail. It has no subscription.

> **Status:** early development. Comet is being designed and built in the open. See the [roadmap](#roadmap).

## Features (v1)

- **Conversations first.** Mail from real people sits at the top.
- **Stacks.** Newsletters, notifications, receipts and other updates are grouped automatically, starting from Gmail's categories and refined with AI.
- **Clear a stack in one action.** Browse a stack, or archive all of it at once.
- **Comfortable reading.** Threaded conversations, HTML email and inline images.
- **Private by default.** Remote images stay blocked until you choose to load them.
- **Keyboard everything.** Shortcuts for every action, plus a ⌘K command menu.
- **Offline.** Mail is cached locally and Gmail syncs in the background.
- **Bring your own AI key.** The recommended model is [Jev 1.13](https://openrouter.ai/typesafe/jev-1.13), through a Jev or OpenRouter key. Comet also works without AI, using Gmail's categories only.

## Stack

- [Tauri](https://tauri.app) + React (TypeScript)
- pnpm
- Gmail API, with your own Google OAuth client

## Roadmap

1. Design: core screens and app icon
2. Scaffold and Gmail sync
3. Stacks
4. Reading and keyboard
5. In-app feedback loop
6. Ship: signed DMG, Homebrew cask

Out of scope for v1: Outlook and IMAP, Windows and Linux, mobile, shared inboxes, and a hosted version.

## Development

Prerequisites:

- macOS with Xcode Command Line Tools (`xcode-select --install`)
- [Node.js](https://nodejs.org) 20 or later and [pnpm](https://pnpm.io)
- [Rust](https://rustup.rs) (stable)

```sh
pnpm install
pnpm tauri dev
```

## Contributing

Issues and pull requests are welcome. Please include screenshots or a short recording with any UI change.

## License

[AGPL-3.0](LICENSE)

---

Built by [Kugie](https://kugie.app). Comet is part of our [open-source tools](https://kugie.app/tools).

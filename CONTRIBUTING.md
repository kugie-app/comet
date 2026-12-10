# Contributing to Comet

Thanks for helping. Bug reports, fixes and small improvements are all welcome. This page covers how to run Comet, what a good pull request looks like, and the sign-off every commit needs.

## Before you start

- **Bugs:** open an [issue](https://github.com/kugie-app/comet/issues/new/choose) first unless the fix is small and obvious.
- **Features:** open an issue and wait for a yes before writing code. Comet stays small on purpose: no folders, labels or sidebar, and keyboard first. We'd rather say no to an idea than to a finished pull request.
- **Security problems:** don't open an issue. See [SECURITY.md](SECURITY.md).

Talk to us in an issue before changing any of these. Pull requests that change them without discussion will usually be closed:

- releases, the updater, signing, or CI (`.github/`, `tauri.conf.json`, `tauri.release.conf.json`, `update.rs`)
- the Gmail scopes Comet asks for, OAuth, or how secrets are stored
- what the web view is allowed to call (`src-tauri/capabilities/`)
- anything that sends data off the Mac: a new network call, or more mail content sent to an AI provider

These paths are listed in [`.github/CODEOWNERS`](.github/CODEOWNERS) and need a maintainer's approval.

## Setting up

Prerequisites:

- macOS with Xcode Command Line Tools (`xcode-select --install`)
- [Node.js](https://nodejs.org) 20 or later and [pnpm](https://pnpm.io)
- [Rust](https://rustup.rs) (stable)

```sh
pnpm install
pnpm --filter @comet/desktop tauri dev   # the app, against real Gmail
pnpm --filter @comet/desktop dev         # the UI alone in a browser, on fixture mail
```

To run the real app you need your own Google OAuth client; the [README](README.md#set-up-gmail-with-your-own-google-client) walks through it. Most UI work doesn't need one: the browser build answers every command from in-memory fixtures. URL switches open screens directly, for example `?settings=usage`, `?onboard=ai`, `?fixture=empty`, `?thread=you@kugie.app/t-offsite` or `?ai=off`.

### Layout

- `apps/desktop/src`: the React app
- `apps/desktop/src-tauri/src`: Tauri commands, sync and sorting
- `apps/desktop/src-tauri/crates/`: `comet-store` (SQLite + FTS5), `comet-gmail` (OAuth, Gmail REST, history sync), `comet-ai` (OpenAI-compatible client)
- `packages/ui`: the component kit; `packages/tokens`: the theme

## Tests

CI runs these on every pull request, and they must pass:

```sh
pnpm turbo run typecheck test                         # React (Vitest)
cd apps/desktop/src-tauri && cargo test --workspace   # Rust, with wiremock fakes for Gmail and the AI provider
```

Add or update tests with your change. Rust tests never talk to real Gmail or a real AI provider; use the wiremock fakes. To check that the app still bundles:

```sh
pnpm --filter @comet/desktop tauri build --bundles app   # an unsigned .app
```

The app icon's source is `apps/desktop/src-tauri/icons/source/comet.svg`; regenerate the set with `pnpm --filter @comet/desktop tauri icon apps/desktop/src-tauri/icons/source/comet-1024.png`.

## Pull requests

- **One change per pull request.** A fix and a refactor are two pull requests.
- **Title:** a plain sentence saying what changes for the person using Comet, e.g. "Keep the selection when a stack is archived". It becomes the commit title when we squash-merge.
- **Description:** what changed and why, and how you tested it. The template has the sections.
- **UI changes need screenshots or a short recording.** Check that everything still works from the keyboard.
- **Privacy:** if you change what leaves the Mac, update the table under "AI (optional)" or the Gmail section in the README in the same pull request.
- **Dependencies:** add one only when it earns its place, and say why in the description.

A maintainer reviews every pull request, and we merge by squashing.

## Sign off your commits (DCO)

Comet uses the [Developer Certificate of Origin](https://developercertificate.org). By signing off, you certify that you wrote the change or have the right to submit it under Comet's license, [AGPL-3.0](LICENSE). There's no agreement to sign; you add one line to each commit:

```
Signed-off-by: Your Name <you@example.com>
```

`git commit -s` adds it for you, using your `user.name` and `user.email`. The email must match the commit's author. A check on every pull request rejects commits without it.

Forgot? Sign off everything on your branch and push again:

```sh
git rebase --signoff origin/main
git push --force-with-lease
```

## License

By contributing, you agree that your contributions are licensed under [AGPL-3.0](LICENSE), the same license as Comet.

# Releasing Comet

Pushing a tag like `v0.2.0` runs `.github/workflows/release.yml`. It builds a universal (Apple silicon and Intel) `Comet.app`, signs it with the Developer ID certificate, notarizes and staples it, and attaches the `.dmg`, the update archive and `latest.json` to a **draft** GitHub Release.

Nothing ships until you publish the draft. The app's updater reads `releases/latest/download/latest.json`, and GitHub's "latest" skips drafts.

## One-time setup: repository secrets

Add these under **Settings → Secrets and variables → Actions**. Never commit them.

| Secret | What it is | Where it comes from |
|---|---|---|
| `APPLE_CERTIFICATE` | The Developer ID Application certificate and its private key, as a base64 `.p12` | Keychain Access: export the certificate as `.p12`, then `base64 -i Certificates.p12 \| pbcopy` |
| `APPLE_CERTIFICATE_PASSWORD` | The password you set when exporting the `.p12` | You |
| `APPLE_SIGNING_IDENTITY` | The certificate's full name, e.g. `Developer ID Application: Your Name (TEAMID)` | `security find-identity -v -p codesigning` |
| `APPLE_API_ISSUER` | App Store Connect API issuer ID | App Store Connect → Users and Access → Integrations → App Store Connect API |
| `APPLE_API_KEY` | The API key's ID | Same page |
| `APPLE_API_KEY_P8` | The contents of the downloaded `AuthKey_<id>.p8` | The file Apple lets you download once |
| `TAURI_SIGNING_PRIVATE_KEY` | The updater's private key | `~/.tauri/comet-updater.key` on the machine that generated it |
| `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` | Its password | `~/.tauri/comet-updater.password` |

The updater key signs update archives. The app only installs an update whose signature matches the public key in `tauri.conf.json`. **Back up `~/.tauri/comet-updater.key` and its password somewhere safe.** If you lose them, installed copies can never update again; users would have to download a new build by hand.

The workflow stops early and names any secret that's missing.

### Optional: crash reports (Sentry)

Without these, the release builds exactly as before, with no crash reporting. That is also what forks get. With them, the app can send crash reports **to users who said yes**, and every report shows file and line.

| Name | Kind | What it is |
|---|---|---|
| `SENTRY_DSN` | Variable | The Sentry project's DSN (public by design), baked into the app |
| `SENTRY_ORG` | Variable | The Sentry organization slug |
| `SENTRY_PROJECT` | Variable | The Sentry project slug |
| `SENTRY_AUTH_TOKEN` | **Secret** | An organization token (Sentry › Settings › Organization Tokens; its fixed `org:ci` scope covers it), to create the release and upload source maps and debug symbols |

Variables go under **Settings → Secrets and variables → Actions → Variables**, the token under **Secrets**. Before the first release with them, set up the Sentry project as [docs/crash-reports.md](docs/crash-reports.md) describes. It turns off IP storage and turns on server-side scrubbing.

During a release, the frontend build uploads source maps for `comet@<version>` and deletes them before bundling, and a later step uploads the Rust `.dSYM`s. Neither ships in the app.

## Cutting a release

1. Bump `version` in `apps/desktop/src-tauri/tauri.conf.json`, plus `apps/desktop/package.json` and `apps/desktop/src-tauri/Cargo.toml` to match, and merge that to `main`.
2. Tag it and push the tag:
   ```sh
   git tag v0.2.0 && git push origin v0.2.0
   ```
   The workflow fails if the tag doesn't match `tauri.conf.json`.
3. When the run is green, open the draft release. Download the `.dmg` in a browser (so it's quarantined like a user's), check that `spctl -a -vv -t open --context context:primary-signature Comet_<version>_universal.dmg` says `accepted` and `source=Notarized Developer ID`, then install it and check that Comet opens without a Gatekeeper warning.
4. Edit the notes and **Publish**. Installed copies find the update within six hours of launch, or 30 seconds after the next launch. They install it in the background and offer a restart.
5. Update the Homebrew cask in [kugie-app/homebrew-tap](https://github.com/kugie-app/homebrew-tap): in `Casks/comet-mail.rb`, set `version` and set `sha256` to the output of `shasum -a 256 Comet_<version>_universal.dmg`. Push to `main`. `brew upgrade` users get it from there; everyone else is already updated by the app.

## Local builds

`pnpm --filter @comet/desktop tauri build` makes an unsigned build without update artifacts, which is all you need for development. To test a signed build locally, set the same variables as the secrets in your shell and add `--config src-tauri/tauri.release.conf.json`.

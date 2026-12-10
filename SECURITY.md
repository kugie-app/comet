# Security

Comet holds Gmail refresh tokens, your Google OAuth client and your AI key, and it updates itself. We take reports about any of that seriously.

## Reporting a vulnerability

**Please don't open a public issue.** Report it privately through GitHub instead: [**Report a vulnerability**](https://github.com/kugie-app/comet/security/advisories/new).

Tell us what you found, how to reproduce it, and which version of Comet you used (Settings › About Comet). We'll reply within a few working days, keep you updated while we fix it, and credit you in the advisory unless you'd rather we didn't.

## Supported versions

Only the latest release gets security fixes. Comet updates itself, so most people are on it within hours of a release.

## What we especially want to hear about

- Anything that lets mail content, tokens or keys leave the Mac other than as the README describes
- Ways for an email's HTML to escape its sandbox, run script, or load remote content without you asking
- Ways to make the web view call Rust commands it shouldn't, or read secrets from the Keychain vault
- Anything that would let someone ship an update that the app installs without our signing key

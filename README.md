# 1Password emergency backup viewer

A standalone HTML app that turns a local `.1pux` export into an encrypted emergency backup, then searches and displays that backup without a server, an account, or a 1Password installation.

**Start by opening `emergency-viewer.html` in a current desktop browser.** There is nothing to install. `index.html` is an identical copy for optional static hosting. No hosting is required.

## Create a backup on your Mac

1. Export your account from 1Password as **1PUX**, not CSV.
2. Open `emergency-viewer.html` and select **Create a backup**.
3. Choose the `.1pux` file and enter a long, unique backup passphrase twice. Keep the passphrase somewhere accessible independently of 1Password. This is a new passphrase for this backup, not a request for your account password.
4. Wait for encryption and verification to finish. Select **Save encrypted backup**. The result is a binary `.vault` file, not a large Base64 HTML document.
5. Keep `emergency-viewer.html` and the `.vault` file together, outside this repository, with a second copy in a separate location.
6. Test the downloaded backup offline. Search for several entries, reveal a password, download an attachment, and verify all blocks. Test your actual emergency devices.
7. The original `.1pux` remains unencrypted. Remove that working copy once your encrypted backup is verified, considering any synced folders and historical backups. This app does not delete it for you.

Re-export and create a fresh backup when your saved credentials change. This app is a read-only snapshot viewer, not a syncing password manager.

## Open a backup

Open the HTML file, select your `.vault`, and enter the backup passphrase. Search titles, usernames, websites, tags, notes, and unconcealed fields. Filter by vault or include archived items. Reveal and copy individual fields, open HTTP(S) website links, download attached files, or inspect every exported field in the original item view.

TOTP codes are available where the export contains a standard `otpauth://totp` URI or Base32 secret. SHA-1, SHA-256, SHA-512, six/eight digits, and custom periods from 1–300 seconds are supported. The device clock must be correct. HOTP, Steam/custom encoders, push approval, and hardware-token authentication are not implemented.

The viewer locks after five minutes without interaction or after thirty seconds hidden. Locking drops application references and clears the visible interface; it cannot promise secure memory erasure, clear system clipboard history, or remove downloaded files. Explicitly lock or close the tab when finished.

Use **All exported files and attachments** to find a file that was not linked to an item. **Restore the original 1Password export** downloads the exact original `.1pux` after an explicit checkbox acknowledging that the download is unencrypted.

## Large exports

Designed around a roughly 110 MB export:

- Unlock reads only a fixed header and an encrypted searchable index.
- The original archive is retained as independently authenticated 4 MiB encrypted blocks.
- Reading an attachment decrypts only the blocks covering its ZIP entry, then decompresses that entry. The entire archive is not decrypted on unlock.
- No attachment Base64 expansion or external ZIP library is needed.
- Creating a backup still accumulates encrypted output in a Blob. Restoring the full original or a large attachment also needs memory for that output. This is not a constant-memory writer and does not promise universal mobile support.

Limits: 2 GiB original archive; 32 MiB uncompressed `export.data`; 64 MiB encrypted index; 256 MiB per extracted attachment. The full original can still be restored when an individual attachment exceeds its extraction limit. Supports 1PUX version 3 in standard single-volume ZIP archives with stored or DEFLATE entries. ZIP64 and other ZIP compression schemes produce an explicit error.

## Compatibility and recovery limits

- Intended for current desktop Safari, Chrome, Edge, and Firefox with Web Crypto, Blob APIs, and `DecompressionStream('deflate-raw')`. Actual verification results are below; intended support is not a claim that every browser was tested.
- Local file handling on iOS/iPadOS and Android varies. A Files preview may not execute JavaScript. Test the precise workflow on your own device before relying on it. A static HTTPS copy of the viewer can provide another opening route, but fetching that copy requires connectivity and trust in its host. No hosted backup or offline service worker is configured here.
- Clipboard permissions vary. If copying is unavailable, reveal the field and select its text manually.
- 1Password desktop exports do **not** include passkeys. Preserve additional account recovery methods. This tool cannot recover data absent from the export.
- No password-reset or forgotten-passphrase recovery mechanism exists.
- Unknown item fields are preserved in the encrypted index and exact original archive. Some have a generic JSON display rather than a specialized editor.

## Public repository: source code only

This repository is intended for the application source and fictional tests. **Never commit `.1pux` exports, `.vault` backups, extracted files, or real credentials.** The ignore rules cover common backup paths, but are not a substitute for reviewing staged files. Even encrypted vaults should not be published: anyone with a copy can attempt offline passphrase guessing indefinitely.

The application contains no network requests, analytics, CDN dependencies, service worker, cookies, or persistent browser database. CSP restricts scripts/styles to the bundled code and blocks connection APIs. External website links navigate only when explicitly clicked. Trust the downloaded viewer itself; a modified viewer could steal secrets. See [SECURITY.md](SECURITY.md).

## Development

Node.js 22 or newer is needed only to rebuild or test the source; there are no npm dependencies.

```sh
npm run build
npm test
```

The build embeds `src/core.js`, `src/app.js`, and `src/style.css` into two standalone HTML entry points with exact SHA-256 CSP hashes. The build is deterministic for identical sources.

Core tests use fictional data only and cover round-trip restoration, wrong passphrases, corruption, truncation, record substitution, fresh encryption parameters, ZIP validation, TOTP reference vectors, URL filtering, CSP, and a 110 MiB archive. A Chromium browser smoke test is available with `node tests/browser.mjs`; it uses a temporary isolated browser profile and synthetic data. On macOS it looks for Chrome in `/Applications`, or set `CHROME_BIN` to a Chromium executable.

Initial verification: all nine core tests pass under Node.js 26.8.2, including an exact 110 MiB round trip. JavaScript and installer syntax checks pass. The browser smoke test could not run in the development session because the isolated browser process could not start; interactive local-file browser access was also blocked. Browser UI behavior, Safari, and phone/tablet operation still require testing on the intended devices.

The binary format is documented in [FORMAT.md](FORMAT.md), so recovery is not dependent on remembering implementation details.

## Sources

- [1Password 1PUX format](https://support.1password.com/1pux-format/)
- [1Password export and passkey limitations](https://support.1password.com/export/)
- [Web Crypto API](https://developer.mozilla.org/en-US/docs/Web/API/Web_Crypto_API)
- [Compression Streams API](https://developer.mozilla.org/en-US/docs/Web/API/DecompressionStream)
- [TOTP, RFC 6238](https://www.rfc-editor.org/rfc/rfc6238)

Independent project; not affiliated with or endorsed by 1Password. This is new software without an independent security audit. Keep verified backups and independent recovery options.

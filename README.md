# Offline 1Password export viewer

**One HTML file. Nothing to install.** Open your original `.1pux` backup to search your accounts, copy saved details, and view attached images. The entire app is included in the HTML file and works offline after downloading.

## Save a backup from 1Password

On a Mac, use the **1Password 8 desktop app**:

1. Launch 1Password and unlock your account.
2. From the macOS menu bar, choose **File → Export**, then select the account to back up.
3. Confirm with your 1Password account password, or complete your organization's SSO sign-in if prompted.
4. Select **1Password Unencrypted Export (.1pux)** and click **Export Data**. This viewer requires **1PUX**, not CSV.
5. Choose your protected backup folder or USB drive, then click **Open** to confirm the destination.
6. Keep the resulting `.1pux` file. Follow **Download and open** below to view it directly; you do not need to unzip it.

For **1Password 8 on Windows or Linux**, start from the **⋯** menu at the top of the sidebar, choose **Export**, and select your account. Choose the same **1PUX** format.

Repeat for each account you want to back up. Export a fresh copy when your saved information changes; this is a snapshot, not a live sync. Desktop exports do not include passkeys.

See [1Password's official export instructions](https://support.1password.com/export/) for the current steps on each platform.

## Download and open

1. **[Download emergency-viewer.html](https://github.com/sswallace/1password-backup/raw/refs/heads/main/emergency-viewer.html)** and save it on your device. You only need this one file from the repository.
2. **Double-click the HTML file** to open it in your browser. On a Mac, you can also right-click it and choose **Open With → Safari**.
3. **Choose your original `.1pux` backup** and click **Open export**.

Search for an account and select it to see its saved details and images. Use **Reveal** or **Copy** for individual fields. Choose **Close export** when finished or to open another backup.

If GitHub shows the HTML source instead of downloading it, open [the file page](emergency-viewer.html) and choose **Download raw file** (the down-arrow button). Keep the `.html` filename extension.

## What to keep

Keep these two files together on your computer or USB drive:

- **`emergency-viewer.html`** — the complete viewer app. It also works if you rename it to `1password-viewer.html`.
- **Your original `.1pux` export** — the backup you created with 1Password.

The viewer and your data remain separate files. The app reads the export without changing or uploading it, and assumes the backup is secured separately. It does not ask for a backup passphrase or create another backup format.

You do not need to clone this repository, run Terminal commands, or install Node.js. The source folders and development instructions below are for people changing the app.

## Items and attachments

Search covers titles, usernames, websites, tags, notes, and unconcealed fields. Filter by vault or include archived items. Password history and original item JSON remain available in the item view.

Images display automatically beneath their owning item. **Hide image** clears a preview; **Show image** restores it. In **All exported files and attachments**, images load only when requested. JPEG, PNG, GIF, WebP, and other browser-supported raster formats can be previewed. HEIC and TIFF support varies by browser. Unsupported formats can be downloaded and opened in another app. SVG and non-image documents remain downloads.

The attachment matcher supports two-underscore and three-underscore separators in exported filenames. Repeated ZIP filenames remain separate entries, labeled with an entry number. Closing the export clears its UI and image URLs; switching items clears that item's previews. The viewer stays open until you close the export or leave the page.

Standard TOTP authenticator codes are available when Web Crypto is supported and the export contains a secret. The device clock must be correct. HOTP and custom encoders are not supported.

## Large exports and compatibility

Opening a roughly 110 MB export reads the ZIP directory and account metadata. File contents are read and decompressed individually when an attachment is displayed or downloaded. The viewer does not load or inflate every attachment on opening.

Supports 1PUX version 3, standard single-volume ZIP archives, and stored or DEFLATE entries. Limits: 2 GiB archive, 64 MiB ZIP directory, 32 MiB account metadata, 256 MiB per extracted attachment. ZIP64 and other compression methods are not supported. Large individual images still require memory for decompression and browser decoding.

Use a full browser with Blob APIs and `DecompressionStream('deflate-raw')`. Clipboard support varies; reveal and select text if copying is unavailable. Web Crypto is used only for TOTP and is not needed to open an export. Mobile file previews may not run JavaScript; test your exact emergency device and opening process. This viewer can only show data actually present in the export.

Version 2 opens native `.1pux` exports only. Older custom `.vault` files can still be opened with the earlier encrypted viewer.

## For developers

The prebuilt HTML file is ready to use. These steps are only for changing the app. Node.js 22 or newer is needed to rebuild and test the sources; there are no npm dependencies.

```sh
npm run build
npm test
```

The build embeds the page, styles, core reader, image-preview component, and app into the single `emergency-viewer.html` file with exact Content Security Policy hashes. The app makes no network requests and uses no persistent browser database.

Automated tests cover direct native opening, metadata-only reads for a 110 MiB archive, close-during-read cleanup, ZIP validation, duplicate files, item associations, TOTP vectors, CSP, UI bindings, and preview lifecycle cleanup. Preview tests use a minimal DOM stand-in; they do not verify browser image decoding or visual layout. Actual Safari and mobile rendering still require testing on the intended devices. An optional synthetic Chromium smoke test is available as `node tests/browser.mjs`; it has not been run successfully in this development environment.

## Repository contents

`scripts/install-mac.sh` is a maintainer helper for initializing and publishing a checkout. It is not a user installation step.

Keep this repository for source code and fictional tests. Real exports, backup files, and attachments belong outside it. The source tree's ignore rules cover common backup filenames and directories.

See [FORMAT.md](FORMAT.md) for the reader layout and [SECURITY.md](SECURITY.md) for the viewer's boundaries. The native format is described in [1Password's 1PUX documentation](https://support.1password.com/1pux-format/).

Independent project; not affiliated with or endorsed by 1Password.

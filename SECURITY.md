# Viewer scope

The viewer assumes the original 1Password export is secured separately. It adds no encryption, passphrase, or file protection. It opens the selected `.1pux` file read-only and leaves the original untouched.

## Local processing

- No uploads, analytics, external scripts, service workers, or persistent browser database.
- Account text is rendered with `textContent`. Website links are limited to HTTP(S) and open only when clicked.
- Raster images use image elements with temporary Blob URLs. HTML, SVG, and other document attachments are not embedded as active documents.
- Content Security Policy permits only bundled script/style hashes and local images, blocks connections, and disallows object embedding and form submissions.
- The ZIP reader checks entry bounds, sizes, compression methods, metadata uniqueness, and CRCs. It does not unpack archives to the filesystem.

## Session behavior

**Close export** clears the visible account data and previews, revokes Blob URLs, and drops the source-file reference. Pending attachment reads and previews cannot repopulate a closed session. Item previews are also removed when switching items or hiding them. Leaving the page closes the session; there is no automatic inactivity timer.

Browser memory and decoders may retain data after these cleanup steps. Closing the viewer does not erase clipboard contents or files you downloaded. A modified viewer or compromised device is outside this app's protection. The project has not had an independent security audit.

## Repository and reports

Keep source code and fictional tests in the public repository. Do not commit real exports, attachments, or credentials. Report bugs with a small fictional fixture rather than a real backup.

# Security model and limits

This app protects backup contents at rest against someone who has the encrypted `.vault` file but does not know a sufficiently strong passphrase. It does not protect an unlocked session from a compromised computer, browser, extension, screen capture, or a modified HTML viewer.

## Implemented protections

- AES-256-GCM encryption via Web Crypto, 16-byte random salts, 600000 PBKDF2-HMAC-SHA-256 iterations, authenticated headers and record numbers, and fresh IV prefixes.
- Filenames, item names, searchable details, custom fields, and attachments are all encrypted at rest. Only lengths and cryptographic parameters are public.
- No account data is sent to a server or written into application browser storage. Downloads are explicit user actions. Web links are restricted to HTTP(S) and use `noopener noreferrer`.
- Vault text is rendered with `textContent`, never interpreted as HTML. Raw item JSON is only rendered on demand. Downloaded attachment content is not rendered within the viewer.
- Content Security Policy allows only exact hashes of bundled scripts and styles, blocks connection APIs, and disallows object embedding, form submissions, and base URL changes.
- ZIP parsing rejects duplicates, unsupported encryption and compression, split/ZIP64 archives, invalid sizes and paths-as-offsets, invalid local headers, decompression overruns, and CRC mismatches on extracted entries. No ZIP file is unpacked to the filesystem.
- Locked sessions cannot finish a pending attachment or full-export download. The application drops session references, clears the visible interface, and revokes its blob URLs when locking.

## Limits

- This is new software with no independent security audit. Automated tests are not a security audit.
- PBKDF2 does not provide memory-hard password guessing resistance. A minimum length check is not a strength estimate. Use a long, random passphrase or independently generated random words.
- Browser memory cannot be reliably wiped from JavaScript. The browser may retain copies, swap, crash dumps, or form state. Clipboard managers may retain copied credentials. Use a trusted device and close the tab when done.
- Downloads of attachments and restored `.1pux` archives are unencrypted. Operating system file handling, synced folders, cloud backups, and deletion are outside this app's control.
- CSP does not prevent an attacker from replacing both the HTML code and its CSP. Keep a known-good copy of the viewer with the backup. Do not enter the passphrase in a viewer obtained from an untrusted source.
- A hosted viewer introduces availability and code-delivery trust. Do not enable hosting for secret files. No hosting or cloud vault storage is configured by this project.
- Index plaintext is fully resident while unlocked. Original archive decryption is on demand, but extracted attachments and complete restored files consume memory. Creation accumulates ciphertext output in a Blob. There is no guarantee that a mobile browser can handle a 110 MB export.
- A valid old backup can be substituted for a newer one. Check the displayed export date. Losing the passphrase is unrecoverable through this app.
- A desktop 1PUX export is not a complete recovery plan for passkeys, hardware keys, push approvals, or other external authentication factors.

## Reporting

For an implementation bug, provide a minimal fictional example. Never attach your export, encrypted backup, passphrase, credentials, or real attachment contents to a public issue. The test fixture generator can create suitable synthetic files.

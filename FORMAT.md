# Native 1PUX reading

Version 2 reads the original `.1pux` file directly and does not write a custom backup format. Protection of that file is external to this viewer.

A supported 1PUX file is a version-3 ZIP archive containing:

- `export.attributes`: format version and export time.
- `export.data`: accounts, vaults, items, fields, and attachment references.
- `files/`: exported documents, attachments, and custom icons.

The reader loads the central ZIP directory and the two metadata entries first. Attachment references are matched by document ID, recognizing both `files/ID__filename` and `files/ID___filename`. Each repeated filename retains its own ZIP offset and occurrence number.

Opening an attachment reads its local ZIP header and compressed bytes, decompresses that entry when needed, and checks its declared size and CRC. No ZIP entry is extracted to the filesystem unless the user requests a download. Inline image previews use temporary Blob URLs.

The `openExport` session exposes metadata, range reads, individual attachments, and a close method. Closing drops the source reference and index, and prevents unfinished reads from returning data to the UI. This is application cleanup, not a promise of secure browser-memory erasure.

Limits: 2 GiB archive, 64 MiB central directory, 32 MiB `export.data`, 1 MiB `export.attributes`, and 256 MiB per extracted attachment. ZIP64, split archives, encrypted ZIP entries, and compression methods other than stored or DEFLATE are rejected. Duplicate metadata entries are rejected as ambiguous; duplicate attachment entries are preserved.

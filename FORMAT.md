# Emergency backup binary format v1

All content is encrypted except the fixed 64-byte header. The header reveals the format, KDF parameters, original archive size, index size, and block count. It contains no titles, usernames, filenames, or export timestamps.

## Header

Integers are unsigned little-endian unless noted otherwise.

| Offset | Length | Meaning |
| --- | --- | --- |
| 0 | 8 | ASCII `1PVLT001` |
| 8 | 4 | PBKDF2 iterations, exactly 600000 |
| 12 | 4 | Plaintext block size, exactly 4194304 |
| 16 | 8 | Original archive length in bytes |
| 24 | 4 | Encrypted index length including 16-byte GCM tag |
| 28 | 4 | Number of archive blocks, `ceil(originalLength / blockSize)` |
| 32 | 16 | Cryptographically random PBKDF2 salt |
| 48 | 8 | Cryptographically random IV prefix |
| 56 | 8 | Reserved, zero |

After the header comes the encrypted index (record zero), then the archive blocks in their original order (records one through N). All records include their 16-byte GCM authentication tag. No trailing bytes are allowed.

Total file length is `64 + encryptedIndexLength + originalLength + 16 * blockCount`.

## Encryption

1. Encode the exact passphrase as UTF-8 without Unicode normalization or trimming.
2. Derive a 256-bit AES key using PBKDF2-HMAC-SHA-256, 600000 iterations, and the header salt.
3. Encrypt each record with AES-256-GCM and a 128-bit authentication tag.
4. For record number `r`, the 12-byte IV is `header[48:56] || uint32_big_endian(r)`.
5. Additional authenticated data is `header[0:64] || uint32_little_endian(r)`.

Fresh salts and IV prefixes are generated for every backup. IVs are unique within a backup. Authenticated record numbers prevent block reordering. Authenticating the header binds sizes, counts, salt and IV prefix to every record. Structural checks reject unsupported headers and truncated files before expensive decryption. Ciphertext substitution, modification, or incorrect keys fail GCM authentication.

This is a custom container using standard browser cryptography, not a custom cipher. It has not undergone an independent audit. PBKDF2 is chosen for built-in browser support; it is not memory-hard. Strong passphrase entropy is necessary because attackers with the file can guess offline.

## Encrypted index

Record zero is UTF-8 JSON:

```json
{
  "version": 1,
  "createdAt": "ISO 8601 timestamp of backup creation",
  "sourceName": "original-export.1pux",
  "attributes": {"version": 3, "createdAt": 0},
  "exportData": {"accounts": []},
  "entries": [
    {"name": "export.data", "method": 8, "flags": 2048,
     "compressed": 0, "uncompressed": 0, "offset": 0, "crc": 0}
  ]
}
```

`attributes` and `exportData` preserve all JSON properties parsed from the export. ZIP entry offsets refer to the original archive, not to the encrypted backup. Entry names remain encrypted. The index allows lookup without decrypting the archive in full.

## Restoring original bytes

Decrypt records 1..N in order, removing each GCM tag through authenticated decryption. Concatenate the plaintext blocks. Do not re-serialize or re-ZIP the index: archive records preserve the exact original file, including its original ZIP directory and metadata.

An original byte range is found by dividing its endpoints by 4194304. The ciphertext for zero-based archive block `n` starts at `64 + encryptedIndexLength + n * (4194304 + 16)`. Its plaintext length is `min(4194304, originalLength - n * 4194304)`.

Only the index is authenticated on unlock. An attachment authenticates its required blocks. **Verify all backup blocks** checks the entire archive without exporting plaintext. The builder performs a complete authentication check before offering the backup download.

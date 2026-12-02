# SmartVault REST API Reference (v1.0)

All private endpoints require an `Authorization: Bearer <access_token>` header and return JSON errors in the form:

```json
{
  "error": {
    "code": "ERROR_CODE",
    "message": "Human-readable explanation",
    "requestId": "uuid"
  }
}
```

## Health & Authentication

| Method & Route | Auth | Description |
| --- | --- | --- |
| `GET /api/health` | Public | Returns service readiness and active storage mode (`local` or `supabase`). |
| `POST /api/auth/register` | Public | Register account with `{ email, password }`; initializes default quota. |
| `POST /api/auth/login` | Public | Authenticate with `{ email, password }` and receive Bearer token. |
| `POST /api/auth/logout` | Optional | Revoke current local session token. |
| `POST /api/auth/reset-password` | Public | Initiate password reset flow for `{ email }`. |
| `GET /api/auth/me` | Bearer | Returns authenticated user, configured quota, physical usage, and storage mode. |

## Files

| Method & Route | Auth | Description |
| --- | --- | --- |
| `POST /api/files/upload` | Bearer | Multipart upload (`files` / `file`, optional `folderId`). Computes SHA-256, checks per-user deduplication, benchmarks Huffman/LZW/RLE/STORE in C++17, validates round-trip, enforces quota atomically, and commits metadata. |
| `GET /api/files` | Bearer | Lists owner files; supports optional `?exactName=...` (Binary Search) and `?sortBy=name\|size\|uploadDate\|savings&order=asc\|desc` (Merge Sort). |
| `PATCH /api/files/:id` | Bearer | Rename (`name`) or move (`folderId`) an owned file. |
| `DELETE /api/files/:id` | Bearer | Permanently delete file and its versions; prunes unreferenced physical objects and reclaims quota. |
| `GET /api/files/:id/download` | Bearer | Restores original bytes from private object store, verifies original length & SHA-256, and streams attachment. |

## Folders (DFS-Backed)

| Method & Route | Auth | Description |
| --- | --- | --- |
| `GET /api/folders` | Bearer | List all owner folders. |
| `POST /api/folders` | Bearer | Create folder (`{ name, parentId }`), enforcing max depth (32). |
| `PATCH /api/folders/:id` | Bearer | Rename or move folder; uses DFS to reject cyclic moves into self or descendants (`409`). |
| `GET /api/folders/:id/size` | Bearer | Uses DFS to compute recursive file count, folder count, and logical byte size. |
| `GET /api/folders/:id/download` | Bearer | Uses DFS to restore all subtree files into a path-validated ZIP archive (bounded by 100 MiB). |
| `DELETE /api/folders/:id` | Bearer | Uses DFS to recursively delete subtree folders/files and prune unreferenced physical objects. |

## Versions & LCS Comparison

| Method & Route | Auth | Description |
| --- | --- | --- |
| `GET /api/files/:id/versions` | Bearer | List immutable versions ordered newest-first. |
| `POST /api/files/:id/versions` | Bearer | Upload new version (`file` multipart), incrementing `version_number` monotonically. |
| `GET /api/files/:id/versions/:vid/download` | Bearer | Restore and download a specific historical version after integrity verification. |
| `POST /api/files/:id/versions/:vid/restore` | Bearer | Create a new current version referencing the historical version's validated object. |
| `GET /api/files/:id/versions/compare?from=<id>&to=<id>` | Bearer | Line-based LCS DP diff over UTF-8 text versions (enforces 256 KiB, 2,000 lines, 4M DP cells; returns `422` for binary or over-limit inputs). |

## Compression Lab & Analytics

| Method & Route | Auth | Description |
| --- | --- | --- |
| `POST /api/lab/analyze` | Bearer | Analyze temporary file byte entropy, symbol counts, and repeat runs. |
| `POST /api/lab/benchmark` | Bearer | Benchmark Huffman, LZW, RLE, and STORE with round-trip verification. |
| `POST /api/lab/compress` | Bearer | Compress temporary file with selected codec (`auto\|huffman\|lzw\|rle\|store`) and download `.svlt`. |
| `POST /api/lab/decompress` | Bearer | Decompress `.svlt` container and return restored original bytes. |
| `GET /api/analytics` | Bearer | Reconciled logical (`L`), unique (`U`), physical (`P`) metrics, codec distribution, and benchmark log. |
| `POST /api/metrics` | Bearer | Persist validated client-side `MERGE_SORT` and `BINARY_SEARCH` timing records. |

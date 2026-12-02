<div align="center">

# SmartVault

### Intelligent Cloud Storage & Lossless File Compression Platform

*An immersive 3D Cloud Storage Digital City built on React, Three.js, TypeScript/Express, Supabase, and a C++17 lossless compression engine — integrating five Design and Analysis of Algorithms (DAA) syllabus algorithms into real production workflows.*

[![React](https://img.shields.io/badge/React-19-007BFF?style=for-the-badge&logo=react&logoColor=white)](https://react.dev/)
[![Three.js](https://img.shields.io/badge/Three.js-R3F_v9-00C8FF?style=for-the-badge&logo=threedotjs&logoColor=white)](https://threejs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.7-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Express](https://img.shields.io/badge/Express-API-102A43?style=for-the-badge&logo=express&logoColor=white)](https://expressjs.com/)
[![C++17](https://img.shields.io/badge/Engine-C%2B%2B17-00599C?style=for-the-badge&logo=cplusplus&logoColor=white)](./engine)
[![Supabase](https://img.shields.io/badge/Supabase-Auth%20%7C%20PG%20%7C%20Storage-3ECF8E?style=for-the-badge&logo=supabase&logoColor=white)](https://supabase.com/)

[Architecture](#system-architecture) • [DAA Algorithms](#five-core-daa-algorithms) • [3D Experience](#immersive-3d-cloud-city-experience) • [Quick Start](#local-setup--quick-start) • [Deployment](#production-deployment) • [Documentation](#documentation)

</div>

---

## Overview

**SmartVault** extends the Smart File Compression Workbench into a secure, owner-scoped cloud drive. On every upload, SmartVault fingerprints the payload with **SHA-256** for per-user deduplication, benchmarks **Huffman**, **LZW**, and **RLE** in a **C++17** engine (including container overhead), validates lossless round-trip restoration, and falls back to raw **STORE** whenever compression does not strictly shrink the file.

Beyond storage, every core drive workflow — sorting, searching, nested folder management, and text version comparison — is powered by explicit, measured **DAA algorithms** rather than isolated toy demos.

---

## Key Capabilities

| Capability | Details |
| :--- | :--- |
| **3D Cloud Storage Digital City** | Interactive isometric Three.js / React Three Fiber world featuring ceramic server towers, transmissive blue glass clouds, illuminated data highways, instanced packets, GSAP ScrollTrigger storytelling, and unified light-glass UI across all pages. |
| **Lossless Multi-Codec Engine** | C++17 binary (`smartvault-engine`) supporting **Huffman**, **LZW**, **RLE**, and **STORE** inside an integrity-checked `SVLT` container (`20`-byte header + CRC32 + bomb guard). |
| **Per-User SHA-256 Deduplication** | Identical payloads uploaded by the same user share one physical `storage_objects` record with atomic quota accounting; zero cross-user deduplication. |
| **Nested Folders & ZIP Export** | Owner-scoped folder trees with cycle prevention, recursive logical size calculation, reference-safe deletion, and path-validated ZIP exports (capped at `100 MiB`). |
| **Immutable Version History & LCS Diff** | Monotonic file snapshots (`v1, v2, ...`), one-click version restoration, and line-level **Longest Common Subsequence** UTF-8 diffs with similarity scoring. |
| **Compression Lab Workbench** | Temporary workspace for Shannon entropy analysis, symbol frequency histograms, multi-codec benchmarking, and local `.svlt` compress/decompress without consuming cloud quota. |
| **Dual Storage & Auth Modes** | Runs seamlessly with **Supabase** (Auth, PostgreSQL + RLS, Private Bucket) or zero-config **local SQLite** (`node:sqlite`) + local private object store. |

---

## System Architecture

```mermaid
flowchart LR
    Browser["React 19 + Vite + Three.js<br/>3D Landing, Drive, Lab, Diff & Analytics"]
    Auth["Supabase Auth / Local JWT<br/>Verified Bearer Sessions"]
    API["TypeScript + Express API<br/>Ownership, Quota, DFS, LCS, Rate Limits"]
    Engine["C++17 Compression Engine<br/>Huffman, LZW, RLE, STORE, Analyze"]
    DB["PostgreSQL + RLS / SQLite<br/>Folders, Files, Versions, Objects, Metrics"]
    Bucket["Private Object Storage<br/>smartvault-objects Bucket / Local Disk"]

    Browser -->|HTTPS + Bearer Token| API
    Browser <-->|Session & Reset| Auth
    API -->|Token Verification| Auth
    API -->|Safe execFile Queue| Engine
    API -->|ACID Metadata & RPCs| DB
    API -->|Encrypted/Encoded Blobs| Bucket
```

### Upload & Retrieval Integrity Pipeline

```mermaid
flowchart TD
    U1["Upload Bytes"] --> U2["Compute SHA-256"]
    U2 --> U3{"Same-User Ready<br/>Object Exists?"}
    U3 -- Yes --> U4["Reuse Object<br/>(0 Physical Bytes Added)"]
    U3 -- No --> U5["C++17 Benchmark:<br/>Huffman vs LZW vs RLE"]
    U5 --> U6["Round-Trip Decode Check"]
    U6 --> U7{"Smallest Valid <<br/>Original Bytes?"}
    U7 -- Yes --> U8["Store SVLT Container"]
    U7 -- No --> U9["Fallback to Raw STORE"]
    U8 --> U10["Atomic Quota Check +<br/>Metadata Commit"]
    U9 --> U10
    U4 --> U10
```

---

## Five Core DAA Algorithms

| Algorithm | Syllabus Unit | Implementation | Product Workflow | Time & Space Complexity |
| :--- | :--- | :--- | :--- | :--- |
| **Huffman Coding** | Unit IV — Greedy | [`engine/src/huffman.cpp`](engine/src/huffman.cpp) | Byte frequency table, min-heap prefix tree, canonical codebook serialization & bit-level encode/decode | `O(n + k log k)` time • `O(k)` aux* |
| **Merge Sort** | Unit II — Divide & Conquer | [`shared/src/algorithms/mergeSort.ts`](shared/src/algorithms/mergeSort.ts) | Explicit recursive split & stable merge for My Drive sorting (`name`, `size`, `uploadDate`, `savings`) and index construction | `O(N log N)` time • `O(N)` space |
| **Binary Search** | Unit I — Divide & Conquer | [`shared/src/algorithms/binarySearch.ts`](shared/src/algorithms/binarySearch.ts) | `lowerBoundByName` & `upperBoundByName` exact filename search across all folders on the merge-sorted index | `O(log N + r)` time • `O(1)` search aux |
| **Depth-First Search (DFS)** | Unit I — Graph Traversal | [`server/src/algorithms/dfs.ts`](server/src/algorithms/dfs.ts) | Owner-scoped traversal for folder cycle rejection, recursive logical size, ZIP subtree collection, and reference-safe deletion | `O(V + E + F)` time • `O(V)` space |
| **Longest Common Subsequence (LCS)** | Unit III — Dynamic Programming | [`server/src/algorithms/lcs.ts`](server/src/algorithms/lcs.ts) | Line-level DP table & backtracking diff between UTF-8 text file versions (enforces `256 KiB`, `2,000` lines, `4M` DP cells) | `O(mn)` time • `O(mn)` space |

*\* `n` = input bytes, `k` = distinct symbols (`<= 256`), `N` = indexed files, `r` = matches, `V/E` = folders/edges, `F` = visited files, `m, n` = line counts.*

### Storage Reconciliation Formulas

Across all retained versions for an account:

$$\text{Deduplication Savings} = L - U \qquad \text{Compression Savings} = U - P \qquad \text{Total Savings (\%)} = \begin{cases} 0\% & L = 0 \\ \frac{100 \times (L - P)}{L} & L > 0 \end{cases}$$

where $L$ = total logical bytes across all versions, $U$ = unique original bytes, and $P$ = physical stored bytes.

---

## Immersive 3D Cloud City Experience

- **Architectural Theme:** Light ceramic surfaces (`#F0F5FA` / `#FFFFFF`), electric-blue (`#007BFF`), cyan waveguides (`#00C8FF`), glass blue (`#409EFF`), metallic silver (`#C5D3E0`), and deep navy typography (`#102A43`).
- **Scroll-Driven Storytelling:** GSAP `ScrollTrigger` guides the damped isometric camera across six infrastructure zones: *Upload Stream → Compression Chamber → Private Storage Towers → Hierarchical Folders → Side-by-Side LCS Monoliths → Wide-Angle City Finale*.
- **Interactive DAA Showcase & Workspace Preview:** Compact interactive step-through visualizations for all five syllabus algorithms plus a 3D-perspective product preview.
- **Unified Light-Glass App Theme:** `AuthView` (`/signin`, `/signup`) and the authenticated workspace (`Dashboard`, `My Drive`, `Compression Lab`, `Analytics & Settings`) share the translucent glass UI over an ambient 3D Cloud City backdrop (with a sidebar toggle and automatic fallback).
- **Performance & Accessibility Guards:** Lazy-loaded `Landing` and `CloudCity` Vite chunks, `InstancedMesh` packets, procedural `<Environment>` lightformers (zero external HDRI fetches), adaptive DPR, `IntersectionObserver` render pausing, `prefers-reduced-motion` support, and SVG [`SceneFallback`](client/src/components/landing/SceneFallback.tsx) on WebGL loss or unsupported devices.

---

## Project Structure

```text
DAA-CP/
├── engine/                        # C++17 lossless compression engine & unit tests
│   ├── src/
│   │   ├── main.cpp               # CLI: compress, decompress, analyze, benchmark
│   │   ├── codec.hpp              # SVLT container header, CRC32 & bomb limits
│   │   ├── huffman.hpp / .cpp     # Canonical Huffman (Unit IV)
│   │   ├── lzw.hpp / .cpp         # Variable 9–12 bit LZW with clear-code reset
│   │   └── rle.hpp / .cpp         # PackBits-style lossless RLE
│   ├── tests/engine_test.cpp      # C++ round-trip & malformed container test suite
│   ├── CMakeLists.txt
│   └── Makefile
├── shared/                        # Shared TypeScript types & algorithms (ESM)
│   ├── package.json
│   └── src/
│       ├── types.ts
│       └── algorithms/
│           ├── mergeSort.ts       # Stable Merge Sort (Unit II)
│           └── binarySearch.ts    # Lower/Upper Bound Binary Search (Unit I)
├── server/                        # Express + TypeScript REST API
│   ├── src/
│   │   ├── app.ts / index.ts      # Express wiring, CORS, Helmet, rate limits
│   │   ├── config.ts              # Env config & repo-root resolver
│   │   ├── algorithms/            # dfs.ts (Unit I) & lcs.ts (Unit III)
│   │   ├── engine/engineRunner.ts # Safe execFile runner (max 2 jobs, 60s timeout)
│   │   ├── services/vaultService.ts
│   │   ├── storage/               # localStore.ts (node:sqlite) & supabaseStore.ts
│   │   ├── middleware/            # auth.ts, rateLimit.ts, errorHandler.ts
│   │   └── routes/                # auth, files, folders, versions, analytics, lab
│   ├── tests/                     # algorithms, api.integration, performance tests
├── client/                        # React 19 + Vite + Three.js frontend
│   ├── src/
│   │   ├── App.tsx                # Public routing (/, /signin, /signup) & Workspace
│   │   ├── pages/Landing.tsx      # 3D Cloud City storytelling + Showcase + Preview
│   │   ├── hooks/useDevicePerformance.ts
│   │   ├── styles/landing.css
│   │   └── components/
│   │       ├── landing/           # CloudCity, ServerTower, GlassCloud, DataHighway, etc.
│   │       ├── AuthView.tsx
│   │       ├── DashboardView.tsx
│   │       ├── DriveView.tsx
│   │       ├── VersionHistoryModal.tsx
│   │       ├── CompressionLabView.tsx
│   │       └── AnalyticsSettingsView.tsx
│   └── vite.config.ts
├── supabase/migrations/
│   └── 001_initial_schema.sql     # PostgreSQL schema, RLS, private bucket & RPCs
├── docs/
│   ├── API_REFERENCE.md
│   ├── COMPLEXITY_AND_BENCHMARKS.md
│   └── TEST_REPORT.md
├── .dockerignore
├── .env.example
├── Dockerfile                     # Unified multi-stage Docker build (C++17 + React + Express)
├── render.yaml                    # Single-service Render Blueprint configuration
└── package.json
```

---

## Local Setup & Quick Start

### Prerequisites

- **Node.js** `20.19+` or `22.12+` (tested on `v24.15.0`; `STORAGE_MODE=local` uses built-in `node:sqlite` available on Node `22.5+`)
- **npm** `10+`
- **C++17 compiler** (`g++` on Linux/macOS or MinGW `g++` on Windows)

### 1. Build & Test the C++17 Engine

**Windows (PowerShell + MinGW):**
```powershell
New-Item -ItemType Directory -Force -Path engine\bin | Out-Null
g++ -std=c++1z -O2 -Wall -Wextra -Wpedantic engine/src/main.cpp engine/src/huffman.cpp engine/src/lzw.cpp engine/src/rle.cpp -o engine/bin/smartvault-engine.exe -static -static-libgcc -static-libstdc++
g++ -std=c++1z -O2 -Wall -Wextra -Wpedantic engine/tests/engine_test.cpp engine/src/huffman.cpp engine/src/lzw.cpp engine/src/rle.cpp -o engine/bin/engine_test.exe -static -static-libgcc -static-libstdc++
.\engine\bin\engine_test.exe
```

**Linux / macOS:**
```bash
make -C engine
make -C engine test
```

### 2. Install Node Dependencies

```bash
npm run install:all
```

### 3. Configure Environment

Review [`.env.example`](.env.example):
- **Zero-Config Local Mode (`STORAGE_MODE=local`):** Uses `.smartvault-data/smartvault.sqlite` and local private object storage. No external accounts required.
- **Supabase Mode (`STORAGE_MODE=supabase`):**
  1. Run [`supabase/migrations/001_initial_schema.sql`](supabase/migrations/001_initial_schema.sql) in the **Supabase SQL Editor**.
  2. Configure `server/.env` with `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, and `SUPABASE_STORAGE_BUCKET=smartvault-objects`.
  3. Configure `client/.env` with `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` only *(never expose `SUPABASE_SERVICE_ROLE_KEY` to the frontend)*.

### 4. Start Backend & Frontend

Run in two terminals:
```bash
# Terminal 1 — Express API (check PORT in server/.env; Vite proxy forwards /api)
npm run dev:server

# Terminal 2 — React + Vite Frontend
npm run dev:client
```

### 5. Run Typechecks, Builds & Tests

```bash
npm run typecheck
npm run test:server
npm run build
```

---

## Production Deployment (Single-Service Render + Supabase)

SmartVault deploys as **one unified Docker Web Service on Render** (serving the React + Vite frontend, TypeScript/Express API, and Linux C++17 compression engine from a single domain with same-origin `/api` requests) connected to **Supabase** for Auth, PostgreSQL, and Private Object Storage.

### 1. Apply Supabase Migration
1. Open the **SQL Editor** in your Supabase project and execute [`supabase/migrations/001_initial_schema.sql`](supabase/migrations/001_initial_schema.sql).
2. This creates the owner-scoped tables, RLS policies, atomic quota/deduplication RPCs, and private `smartvault-objects` bucket.

### 2. Deploy on Render (Blueprint or Manual Docker Web Service)
- **Option A — Blueprint (`render.yaml`):** In Render Dashboard, click **New → Blueprint**, select your GitHub repository, and let [`render.yaml`](render.yaml) configure the `smartvault` Docker service (`Dockerfile` at repo root, build context `.`, health check `/api/health`).
- **Option B — Manual Web Service:**
  - **Runtime:** `Docker`
  - **Dockerfile Path:** `./Dockerfile`
  - **Docker Build Context:** `.`
  - **Health Check Path:** `/api/health`
  - **Instance:** `Free` (or higher)

### 3. Configure Render Environment Variables
Set these variables in Render (build-time `VITE_*` variables are declared as Docker `ARG`s in [`Dockerfile`](Dockerfile); `SUPABASE_SERVICE_ROLE_KEY` stays strictly server-side at runtime):

| Variable | Value / Notes |
| :--- | :--- |
| `NODE_ENV` | `production` |
| `PORT` | `4000` |
| `STORAGE_MODE` | `supabase` |
| `SUPABASE_URL` | `https://<your-project-ref>.supabase.co` |
| `SUPABASE_ANON_KEY` | Your Supabase `anon` key |
| `SUPABASE_SERVICE_ROLE_KEY` | Your Supabase `service_role` key *(server-side secret only)* |
| `SUPABASE_STORAGE_BUCKET` | `smartvault-objects` |
| `VITE_SUPABASE_URL` | `https://<your-project-ref>.supabase.co` *(Docker build arg)* |
| `VITE_SUPABASE_ANON_KEY` | Your Supabase `anon` key *(Docker build arg)* |
| `MAX_FILE_BYTES` | `10485760` |
| `DEFAULT_QUOTA_BYTES` | `104857600` |
| `MAX_ENGINE_CONCURRENCY` | `1` *(recommended for Render free-tier memory)* |
| `ENGINE_TIMEOUT_MS` | `60000` |

### 4. Update Supabase Auth URL Configuration
Once Render assigns your live URL (e.g. `https://smartvault.onrender.com`), open **Supabase → Authentication → URL Configuration** and set:
- **Site URL:** `https://smartvault.onrender.com`
- **Redirect URLs:** `https://smartvault.onrender.com/**` and `http://localhost:5173/**`

> **Free-Tier Notes:** Render's free Web Service may sleep after inactivity (cold start on first load), and permanent files always remain in Supabase Storage rather than Render's ephemeral container filesystem.

---

## Verification Summary

- **C++17 Engine (`engine_test.exe`):** All 8 round-trip & malformed-container/bomb-guard test groups passed.
- **TypeScript & Builds (`npm run typecheck`, `npm run build`):** Passed with `0` errors across `server` and `client`, emitting lazy chunks for `Landing` and `CloudCity`.
- **Vitest Suite (`npm run test:server`):** **3 / 3 test files, 17 / 17 tests passed** covering algorithm invariants, API integration, concurrency, integrity checks, and client secret scanning (see [`docs/TEST_REPORT.md`](docs/TEST_REPORT.md)).

---

## Documentation

- [`docs/API_REFERENCE.md`](docs/API_REFERENCE.md) — Complete REST endpoints, payloads, and error codes
- [`docs/COMPLEXITY_AND_BENCHMARKS.md`](docs/COMPLEXITY_AND_BENCHMARKS.md) — Formal asymptotic bounds and storage reconciliation formulas
- [`docs/TEST_REPORT.md`](docs/TEST_REPORT.md) — Recorded test outputs and acceptance test traceability

# SmartVault — DAA Algorithm Code Reference & Viva Guide

This document collects the exact source files, function locations, complexities, and live demo paths for all **five required DAA syllabus algorithms** and the **supporting compression codecs** implemented in SmartVault.

---

## Quick Location Table

| # | Algorithm | DAA Unit | Source File | Key Functions / Symbols | Complexity |
| :-: | :--- | :--- | :--- | :--- | :--- |
| 1 | **Huffman Coding** | Unit IV (Greedy) | [`engine/src/huffman.cpp`](../engine/src/huffman.cpp) | `huffmanCompressPayload`, `huffmanDecompressPayload`, `collectCodeLengths` | `O(n + k log k)` time, `O(k)` aux |
| 2 | **Merge Sort** | Unit II (Divide & Conquer) | [`shared/src/algorithms/mergeSort.ts`](../shared/src/algorithms/mergeSort.ts) | `mergeSort`, `merge`, `createDriveFileComparator`, `sortDriveFilesMeasured` | `O(N log N)` time, `O(N)` space |
| 3 | **Binary Search** | Unit I (Divide & Conquer) | [`shared/src/algorithms/binarySearch.ts`](../shared/src/algorithms/binarySearch.ts) | `buildFilenameIndex`, `lowerBoundByName`, `upperBoundByName`, `binarySearchExactFilename` | `O(log N + r)` time, `O(1)` aux |
| 4 | **Depth-First Search (DFS)** | Unit I (Graph Traversal) | [`server/src/algorithms/dfs.ts`](../server/src/algorithms/dfs.ts) | `hasFolderCycleDfs`, `collectFolderSubtreeDfs`, `buildFolderPathMapDfs` | `O(V + E + F)` time, `O(V)` space |
| 5 | **Longest Common Subsequence (LCS)** | Unit III (Dynamic Programming) | [`server/src/algorithms/lcs.ts`](../server/src/algorithms/lcs.ts) | `computeLcsDiff`, `decodeStrictUtf8Text`, `splitNormalizedLines` | `O(mn)` time, `O(mn)` space |
| + | **LZW (Supporting Codec)** | Dictionary Compression | [`engine/src/lzw.cpp`](../engine/src/lzw.cpp) | `lzwCompressPayload`, `lzwDecompressPayload` | `O(n)` average |
| + | **RLE (Supporting Codec)** | Run-Length Encoding | [`engine/src/rle.cpp`](../engine/src/rle.cpp) | `rleCompressPayload`, `rleDecompressPayload` | `O(n)` time |

---

## 1. Huffman Coding (Unit IV — Greedy)

- **File:** `engine/src/huffman.cpp` (lines 57–281)
- **Where used in SmartVault:** Automatic compression on file upload (`POST /api/files/upload`), decompression on download (`GET /api/files/:id/download`), and manual Compression Lab (`/api/lab/compress`, `/api/lab/benchmark`).

```cpp
// engine/src/huffman.cpp (core frequency + min-heap tree + canonical codebook)
std::array<uint64_t, 256> freq{};
for (uint8_t b : input) {
    freq[b]++;
}

MinHeapCmp cmp{nodes};
std::priority_queue<int, std::vector<int>, MinHeapCmp> pq(cmp);

for (int sym = 0; sym < 256; ++sym) {
    if (freq[static_cast<size_t>(sym)] > 0) {
        int id = static_cast<int>(nodes.size());
        nodes.push_back(HuffNode{freq[sym], static_cast<uint16_t>(sym), sym, -1, -1});
        pq.push(id);
    }
}

while (pq.size() > 1) {
    int a = pq.top(); pq.pop();
    int b = pq.top(); pq.pop();
    int parentId = static_cast<int>(nodes.size());
    nodes.push_back(HuffNode{
        nodes[a].freq + nodes[b].freq,
        std::min(nodes[a].minSymbol, nodes[b].minSymbol),
        -1, a, b
    });
    pq.push(parentId);
}
```

---

## 2. Merge Sort (Unit II — Divide & Conquer)

- **File:** `shared/src/algorithms/mergeSort.ts` (lines 16–52)
- **Where used in SmartVault:** Explicit stable sorting of **My Drive** files (`name`, `size`, `uploadDate`, `savings`, asc/desc) and building the cached name-sorted index for Binary Search. Never delegates to `Array.prototype.sort`.

```ts
export function mergeSort<T>(items: readonly T[], compare: Comparator<T>): T[] {
  const n = items.length;
  if (n <= 1) {
    return items.slice();
  }

  const mid = Math.floor(n / 2);
  const left = mergeSort(items.slice(0, mid), compare);
  const right = mergeSort(items.slice(mid), compare);

  return merge(left, right, compare);
}

function merge<T>(left: T[], right: T[], compare: Comparator<T>): T[] {
  const merged: T[] = new Array(left.length + right.length);
  let i = 0, j = 0, k = 0;

  while (i < left.length && j < right.length) {
    if (compare(left[i], right[j]) <= 0) {
      merged[k++] = left[i++];
    } else {
      merged[k++] = right[j++];
    }
  }
  while (i < left.length) merged[k++] = left[i++];
  while (j < right.length) merged[k++] = right[j++];
  return merged;
}
```

---

## 3. Binary Search (Unit I — Divide & Conquer)

- **File:** `shared/src/algorithms/binarySearch.ts` (lines 20–105)
- **Where used in SmartVault:** Exact filename lookup across all folders in **My Drive** (`binarySearchExactFilename`), returning all duplicate filenames across directories in `O(log N + r)` time.

```ts
export function lowerBoundByName(
  sortedFiles: readonly DriveFileRecord[],
  normalizedTarget: string
): number {
  let lo = 0;
  let hi = sortedFiles.length;
  while (lo < hi) {
    const mid = lo + Math.floor((hi - lo) / 2);
    const midName = normalizeFilename(sortedFiles[mid].name);
    if (midName < normalizedTarget) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export function upperBoundByName(
  sortedFiles: readonly DriveFileRecord[],
  normalizedTarget: string
): number {
  let lo = 0;
  let hi = sortedFiles.length;
  while (lo < hi) {
    const mid = lo + Math.floor((hi - lo) / 2);
    const midName = normalizeFilename(sortedFiles[mid].name);
    if (midName <= normalizedTarget) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}
```

---

## 4. Depth-First Search (Unit I — Graph Traversal)

- **File:** `server/src/algorithms/dfs.ts` (lines 16–151)
- **Where used in SmartVault:**
  - `hasFolderCycleDfs`: Rejects moving a folder into itself or a descendant (`PATCH /api/folders/:id`).
  - `collectFolderSubtreeDfs`: Computes recursive logical size (`GET /api/folders/:id/size`), collects subtree files for ZIP download (`GET /api/folders/:id/download`), and enumerates recursive deletions (`DELETE /api/folders/:id`).

```ts
const visited = new Set<string>();
const stack: string[] = [folderId];

while (stack.length > 0) {
  const current = stack.pop()!;
  if (visited.has(current)) continue;
  visited.add(current);

  if (current === targetParentId) {
    return { hasCycle: true, visitedCount: visited.size, durationMs: ... };
  }

  for (const childId of childrenByParent.get(current) ?? []) {
    if (!visited.has(childId)) {
      stack.push(childId);
    }
  }
}
```

---

## 5. Longest Common Subsequence (Unit III — Dynamic Programming)

- **File:** `server/src/algorithms/lcs.ts` (lines 62–192)
- **Where used in SmartVault:** Compares two UTF-8 text file versions line by line (`GET /api/files/:id/versions/compare?from=...&to=...`), enforcing NFR-04 limits (`256 KiB`, `2,000` lines, `4,000,000` DP cells) before allocating the `Int32Array` DP table.

```ts
const stride = n + 1;
const dp = new Int32Array((m + 1) * (n + 1));

for (let i = m - 1; i >= 0; i--) {
  const rowOffset = i * stride;
  const nextRowOffset = (i + 1) * stride;
  for (let j = n - 1; j >= 0; j--) {
    if (a[i] === b[j]) {
      dp[rowOffset + j] = 1 + dp[nextRowOffset + j + 1];
    } else {
      const down = dp[nextRowOffset + j];
      const right = dp[rowOffset + j + 1];
      dp[rowOffset + j] = down >= right ? down : right;
    }
  }
}
```

---

## How to Present to Your Teacher (Viva Checklist)

1. **Open the Source Files Directly:** Show the 5 core files listed in the table above (plus `engine/src/lzw.cpp` and `engine/src/rle.cpp` for supporting codecs and `engine/src/main.cpp` for `auto` selection).
2. **Run Automated Tests Live:**
   - C++17 Engine: `.\engine\bin\engine_test.exe`
   - TypeScript & API Tests: `npm run test:server` (shows `server/tests/algorithms.test.ts` unit tests for Merge Sort, Binary Search, DFS, and LCS).
3. **Demonstrate in the Running App:**
   - **Landing Page (`#algorithms`):** Show the interactive step-by-step **Powered by Algorithms** showcase.
   - **Compression Lab:** Upload a `.txt`/`.csv`, click **Analyze Entropy** and **Benchmark All Codecs** to show live C++17 **Huffman**, **LZW**, **RLE**, and **STORE** comparison.
   - **My Drive:** Sort files (**Merge Sort**), search an exact filename (**Binary Search**), and create/move/check size of nested folders (**DFS**).
   - **Version History:** Upload v2 of a text file and click **Compare (LCS)** to show live line-by-line DP diffing and similarity `%`.
   - **Analytics & Settings:** Show the **Measured Execution Results** table displaying real logged durations (`ms`) and input sizes for all 5 algorithms.

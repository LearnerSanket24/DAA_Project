# SmartVault Algorithm Complexity & Integration Specification

## Five Required DAA Syllabus Algorithms

| Algorithm | Syllabus Unit | Implementation File | Product Integration | Time Complexity | Space Complexity |
| --- | --- | --- | --- | --- | --- |
| **Huffman Coding** | Unit IV (Greedy) | `engine/src/huffman.cpp` | Upload auto-compression, download restoration, Compression Lab | `O(n + k log k)` | `O(k)` auxiliary* |
| **Merge Sort** | Unit II (Divide & Conquer) | `shared/src/algorithms/mergeSort.ts` | Stable My Drive sorting (`name`, `size`, `uploadDate`, `savings`) & filename index construction | `O(N log N)` | `O(N)` |
| **Binary Search** | Unit I (Divide & Conquer) | `shared/src/algorithms/binarySearch.ts` | Lower/upper bound exact filename lookup across all folders | `O(log N + r)` | `O(1)` search auxiliary |
| **Depth-First Search (DFS)** | Unit I (Graph Traversal) | `server/src/algorithms/dfs.ts` | Folder cycle detection on move, recursive size calculation, ZIP subtree collection, reference-safe recursive deletion | `O(V + E + F)` | `O(V)` |
| **Longest Common Subsequence (LCS)** | Unit III (Dynamic Programming) | `server/src/algorithms/lcs.ts` | Line-level diff & similarity scoring between UTF-8 text file versions | `O(mn)` | `O(mn)` |

*\* `n` = input bytes, `k` = distinct byte symbols (`k <= 256`), `N` = indexed files, `r` = exact matches, `V/E` = folders/edges, `F` = visited files, `m, n` = version line counts.*

## Supporting Techniques

- **LZW (`engine/src/lzw.cpp`)**: Variable 9–12 bit dictionary compression with clear-code reset (`4096` entries).
- **RLE (`engine/src/rle.cpp`)**: PackBits-style lossless run-length encoding (`3..130` repeat runs, `1..128` literal runs).
- **STORE Fallback**: Selected automatically whenever no valid codec strictly reduces size below `originalBytes` (including 20-byte `SVLT` container overhead).
- **SHA-256**: Content-addressed per-user deduplication and end-to-end download integrity verification.

## Storage Metric Formulas

Across all retained versions for a user:
- $L$ = sum of logical original bytes across all `file_versions`
- $U$ = sum of unique original bytes across `storage_objects`
- $P$ = sum of physical stored bytes across `storage_objects`
- Deduplication savings = $L - U$
- Compression savings = $U - P$
- Total savings = $L - P$
- Total savings (%) = $100 \times (L - P) / L$ ($0\%$ when $L = 0$)
- LCS similarity (%) = $200 \times \text{commonLines} / (m + n)$ ($100\%$ when $m = n = 0$)

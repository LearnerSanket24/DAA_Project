import type { DiffLine, LcsDiffResult } from '../../../shared/src/types.js';

export const MAX_LCS_BYTES = 256 * 1024; // 256 KiB per version (NFR-04)
export const MAX_LCS_LINES = 2000;       // 2,000 lines per version (NFR-04)
export const MAX_LCS_DP_CELLS = 4_000_000; // 4M DP cells (NFR-04)

export class LcsValidationError extends Error {
  public readonly statusCode = 422;
  public readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

/**
 * Validates that a buffer is valid UTF-8 text without binary NUL/control bytes.
 */
export function decodeStrictUtf8Text(buf: Buffer, label: string): string {
  if (buf.byteLength > MAX_LCS_BYTES) {
    throw new LcsValidationError(
      'LCS_SIZE_LIMIT_EXCEEDED',
      `${label} exceeds the ${MAX_LCS_BYTES} byte limit for text comparison`
    );
  }

  for (let i = 0; i < buf.length; i++) {
    const b = buf[i];
    // NUL byte or disallowed ASCII control chars (allow \t=9, \n=10, \r=13)
    if (b === 0 || (b < 32 && b !== 9 && b !== 10 && b !== 13)) {
      throw new LcsValidationError(
        'LCS_BINARY_CONTENT',
        `${label} contains binary or non-text control bytes and cannot be compared with LCS`
      );
    }
  }

  try {
    const decoder = new TextDecoder('utf-8', { fatal: true });
    return decoder.decode(buf);
  } catch {
    throw new LcsValidationError(
      'LCS_INVALID_UTF8',
      `${label} is not valid UTF-8 text`
    );
  }
}

export function splitNormalizedLines(text: string): string[] {
  if (text.length === 0) {
    return [];
  }
  return text.replace(/\r\n?/g, '\n').split('\n');
}

/**
 * Computes line-level Longest Common Subsequence diff (DAA Unit III).
 * Enforces NFR-04 limits BEFORE allocating the DP table.
 * Time: O(mn), Space: O(mn).
 */
export function computeLcsDiff(
  fromVersionId: string,
  toVersionId: string,
  fromBuffer: Buffer,
  toBuffer: Buffer
): LcsDiffResult {
  const start = performance.now();

  const fromText = decodeStrictUtf8Text(fromBuffer, 'Source version');
  const toText = decodeStrictUtf8Text(toBuffer, 'Target version');

  const a = splitNormalizedLines(fromText);
  const b = splitNormalizedLines(toText);

  const m = a.length;
  const n = b.length;

  if (m > MAX_LCS_LINES || n > MAX_LCS_LINES) {
    throw new LcsValidationError(
      'LCS_LINE_LIMIT_EXCEEDED',
      `Version line count (${m}, ${n}) exceeds the maximum of ${MAX_LCS_LINES} lines`
    );
  }

  const dpCells = m * n;
  if (dpCells > MAX_LCS_DP_CELLS) {
    throw new LcsValidationError(
      'LCS_DP_CELL_LIMIT_EXCEEDED',
      `DP table size (${dpCells} cells) exceeds the maximum of ${MAX_LCS_DP_CELLS} cells`
    );
  }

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

  const lines: DiffLine[] = [];
  let i = 0;
  let j = 0;
  let commonLineCount = 0;
  let insertedCount = 0;
  let deletedCount = 0;

  while (i < m && j < n) {
    if (a[i] === b[j]) {
      lines.push({
        type: 'unchanged',
        line: a[i],
        fromLineNumber: i + 1,
        toLineNumber: j + 1,
      });
      commonLineCount++;
      i++;
      j++;
    } else if (dp[(i + 1) * stride + j] >= dp[i * stride + (j + 1)]) {
      lines.push({
        type: 'deleted',
        line: a[i],
        fromLineNumber: i + 1,
        toLineNumber: null,
      });
      deletedCount++;
      i++;
    } else {
      lines.push({
        type: 'inserted',
        line: b[j],
        fromLineNumber: null,
        toLineNumber: j + 1,
      });
      insertedCount++;
      j++;
    }
  }

  while (i < m) {
    lines.push({
      type: 'deleted',
      line: a[i],
      fromLineNumber: i + 1,
      toLineNumber: null,
    });
    deletedCount++;
    i++;
  }

  while (j < n) {
    lines.push({
      type: 'inserted',
      line: b[j],
      fromLineNumber: null,
      toLineNumber: j + 1,
    });
    insertedCount++;
    j++;
  }

  const similarityPercent =
    m + n === 0
      ? 100
      : Math.round(((200 * commonLineCount) / (m + n)) * 100) / 100;

  const durationMs = Math.max(0.0001, performance.now() - start);

  return {
    fromVersionId,
    toVersionId,
    fromLineCount: m,
    toLineCount: n,
    commonLineCount,
    insertedCount,
    deletedCount,
    similarityPercent,
    dpCells,
    durationMs,
    lines,
  };
}

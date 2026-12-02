import type { AlgorithmMeasurement, DriveFileRecord } from '../types.js';
import { mergeSort, normalizeFilename } from './mergeSort.js';

export interface FilenameIndex {
  sortedByName: DriveFileRecord[];
  buildDurationMs: number;
}

export function compareNormalizedRecordName(a: DriveFileRecord, b: DriveFileRecord): number {
  const na = normalizeFilename(a.name);
  const nb = normalizeFilename(b.name);
  if (na < nb) return -1;
  if (na > nb) return 1;
  return 0;
}

/**
 * Builds a name-sorted index using custom Merge Sort (O(N log N)).
 */
export function buildFilenameIndex(files: readonly DriveFileRecord[]): FilenameIndex {
  const start = performance.now();
  const sortedByName = mergeSort(files, compareNormalizedRecordName);
  const buildDurationMs = Math.max(0.0001, performance.now() - start);
  return { sortedByName, buildDurationMs };
}

/**
 * Explicit lower-bound Binary Search (DAA Unit I).
 * Time: O(log N), Auxiliary Space: O(1).
 */
export function lowerBoundByName(
  sortedFiles: readonly DriveFileRecord[],
  normalizedTarget: string
): number {
  let lo = 0;
  let hi = sortedFiles.length;

  while (lo < hi) {
    const mid = lo + Math.floor((hi - lo) / 2);
    const midName = normalizeFilename(sortedFiles[mid].name);
    if (midName < normalizedTarget) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }
  return lo;
}

/**
 * Explicit upper-bound Binary Search (DAA Unit I).
 * Time: O(log N), Auxiliary Space: O(1).
 */
export function upperBoundByName(
  sortedFiles: readonly DriveFileRecord[],
  normalizedTarget: string
): number {
  let lo = 0;
  let hi = sortedFiles.length;

  while (lo < hi) {
    const mid = lo + Math.floor((hi - lo) / 2);
    const midName = normalizeFilename(sortedFiles[mid].name);
    if (midName <= normalizedTarget) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }
  return lo;
}

/**
 * Returns all exact matching filenames across all folders in O(log N + r) time.
 */
export function binarySearchExactFilename(
  sortedFiles: readonly DriveFileRecord[],
  query: string
): AlgorithmMeasurement<DriveFileRecord[]> {
  const normalized = normalizeFilename(query);
  const start = performance.now();

  if (!normalized || sortedFiles.length === 0) {
    return {
      result: [],
      durationMs: Math.max(0.0001, performance.now() - start),
      inputSize: sortedFiles.length,
    };
  }

  const left = lowerBoundByName(sortedFiles, normalized);
  const right = upperBoundByName(sortedFiles, normalized);
  const matches: DriveFileRecord[] = [];

  for (let i = left; i < right; i++) {
    matches.push(sortedFiles[i]);
  }

  const durationMs = Math.max(0.0001, performance.now() - start);
  return {
    result: matches,
    durationMs,
    inputSize: sortedFiles.length,
  };
}

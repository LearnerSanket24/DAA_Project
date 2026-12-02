import type { AlgorithmMeasurement, DriveFileRecord, SortDirection, SortField } from '../types.js';

export type Comparator<T> = (a: T, b: T) => number;

/**
 * Normalizes a filename deterministically for case-insensitive comparison.
 */
export function normalizeFilename(name: string): string {
  return name.normalize('NFC').trim().toLowerCase();
}

/**
 * Explicit recursive stable Merge Sort (DAA Unit II).
 * Time: O(N log N), Space: O(N). Never delegates to Array.prototype.sort.
 */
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
  let i = 0;
  let j = 0;
  let k = 0;

  while (i < left.length && j < right.length) {
    // <= preserves stability (left element wins ties)
    if (compare(left[i], right[j]) <= 0) {
      merged[k++] = left[i++];
    } else {
      merged[k++] = right[j++];
    }
  }

  while (i < left.length) {
    merged[k++] = left[i++];
  }
  while (j < right.length) {
    merged[k++] = right[j++];
  }

  return merged;
}

export function createDriveFileComparator(
  field: SortField,
  direction: SortDirection
): Comparator<DriveFileRecord> {
  const dir = direction === 'asc' ? 1 : -1;

  return (a: DriveFileRecord, b: DriveFileRecord): number => {
    let cmp = 0;
    switch (field) {
      case 'name': {
        const na = normalizeFilename(a.name);
        const nb = normalizeFilename(b.name);
        if (na < nb) cmp = -1;
        else if (na > nb) cmp = 1;
        else if (a.name < b.name) cmp = -1;
        else if (a.name > b.name) cmp = 1;
        break;
      }
      case 'size':
        cmp = a.originalBytes - b.originalBytes;
        break;
      case 'uploadDate': {
        const ta = Date.parse(a.updatedAt || a.createdAt) || 0;
        const tb = Date.parse(b.updatedAt || b.createdAt) || 0;
        cmp = ta - tb;
        break;
      }
      case 'savings':
        cmp = a.savingsPercent - b.savingsPercent;
        break;
    }

    if (cmp !== 0) {
      return cmp * dir;
    }
    return 0; // Preserve original relative order for true stability on duplicate keys
  };
}

export function sortDriveFilesMeasured(
  files: readonly DriveFileRecord[],
  field: SortField,
  direction: SortDirection
): AlgorithmMeasurement<DriveFileRecord[]> {
  const start = performance.now();
  const result = mergeSort(files, createDriveFileComparator(field, direction));
  const durationMs = Math.max(0.0001, performance.now() - start);
  return {
    result,
    durationMs,
    inputSize: files.length,
  };
}

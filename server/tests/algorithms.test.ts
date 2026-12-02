import { describe, expect, it } from 'vitest';
import {
  binarySearchExactFilename,
  buildFilenameIndex,
} from '../../shared/src/algorithms/binarySearch.js';
import { mergeSort, sortDriveFilesMeasured } from '../../shared/src/algorithms/mergeSort.js';
import type { DriveFileRecord, FolderRecord } from '../../shared/src/types.js';
import { collectFolderSubtreeDfs, hasFolderCycleDfs } from '../src/algorithms/dfs.js';
import { computeLcsDiff, LcsValidationError } from '../src/algorithms/lcs.js';

function makeFile(overrides: Partial<DriveFileRecord> & { id: string; name: string }): DriveFileRecord {
  return {
    userId: 'u1',
    folderId: null,
    folderPath: '/',
    currentVersionId: `v-${overrides.id}`,
    versionNumber: 1,
    originalBytes: 100,
    storedBytes: 50,
    codec: 'HUFFMAN',
    savingsPercent: 50,
    sha256: 'abc',
    mimeType: 'text/plain',
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('Merge Sort (Unit II)', () => {
  it('handles empty and single-element arrays', () => {
    expect(mergeSort([], (a: number, b: number) => a - b)).toEqual([]);
    expect(mergeSort([42], (a, b) => a - b)).toEqual([42]);
  });

  it('sorts stably on duplicate keys and supports asc/desc across fields', () => {
    const f1 = makeFile({ id: '1', name: 'Beta.txt', originalBytes: 200, savingsPercent: 20, updatedAt: '2026-12-01T01:00:00Z' });
    const f2 = makeFile({ id: '2', name: 'alpha.txt', originalBytes: 100, savingsPercent: 40, updatedAt: '2026-12-01T02:00:00Z' });
    const f3 = makeFile({ id: '3', name: 'Alpha.txt', originalBytes: 100, savingsPercent: 40, updatedAt: '2026-12-01T03:00:00Z' });

    const byNameAsc = sortDriveFilesMeasured([f1, f2, f3], 'name', 'asc');
    expect(byNameAsc.result.map((f) => f.id)).toEqual(['3', '2', '1']);

    const bySizeAsc = sortDriveFilesMeasured([f1, f2, f3], 'size', 'asc');
    // f2 and f3 share size=100; f2 came before f3 so stability keeps f2 before f3
    expect(bySizeAsc.result.map((f) => f.id)).toEqual(['2', '3', '1']);

    const bySavingsDesc = sortDriveFilesMeasured([f1, f2, f3], 'savings', 'desc');
    expect(bySavingsDesc.result.map((f) => f.id)).toEqual(['2', '3', '1']);
  });
});

describe('Binary Search (Unit I)', () => {
  it('finds all duplicate exact filenames across folders in O(log N + r)', () => {
    const files = [
      makeFile({ id: '1', name: 'report.pdf', folderPath: '/Work' }),
      makeFile({ id: '2', name: 'notes.md', folderPath: '/' }),
      makeFile({ id: '3', name: 'REPORT.PDF', folderPath: '/Archive' }),
      makeFile({ id: '4', name: 'alpha.csv', folderPath: '/Data' }),
    ];

    const index = buildFilenameIndex(files);
    const hit = binarySearchExactFilename(index.sortedByName, 'Report.pdf');
    expect(hit.result.map((f) => f.id).sort()).toEqual(['1', '3']);

    const miss = binarySearchExactFilename(index.sortedByName, 'missing.txt');
    expect(miss.result).toEqual([]);

    const emptyRes = binarySearchExactFilename([], 'report.pdf');
    expect(emptyRes.result).toEqual([]);
  });
});

describe('Depth-First Search (Unit I)', () => {
  const folders: FolderRecord[] = [
    { id: 'fA', userId: 'u1', parentId: null, name: 'A', createdAt: '', updatedAt: '' },
    { id: 'fB', userId: 'u1', parentId: 'fA', name: 'B', createdAt: '', updatedAt: '' },
    { id: 'fC', userId: 'u1', parentId: 'fB', name: 'C', createdAt: '', updatedAt: '' },
    { id: 'fD', userId: 'u1', parentId: null, name: 'D', createdAt: '', updatedAt: '' },
  ];

  it('rejects self and descendant cycles while allowing valid moves', () => {
    expect(hasFolderCycleDfs(folders, 'fA', 'fA').hasCycle).toBe(true);
    expect(hasFolderCycleDfs(folders, 'fA', 'fC').hasCycle).toBe(true);
    expect(hasFolderCycleDfs(folders, 'fA', 'fD').hasCycle).toBe(false);
    expect(hasFolderCycleDfs(folders, 'fB', null).hasCycle).toBe(false);
  });

  it('collects subtree folders, files, relative paths, and total logical bytes', () => {
    const files = [
      makeFile({ id: '1', name: 'root.txt', folderId: 'fA', originalBytes: 120 }),
      makeFile({ id: '2', name: 'deep.txt', folderId: 'fC', originalBytes: 380 }),
      makeFile({ id: '3', name: 'other.txt', folderId: 'fD', originalBytes: 999 }),
    ];

    const subtree = collectFolderSubtreeDfs(folders, files, 'fA');
    expect(subtree.folderIds.sort()).toEqual(['fA', 'fB', 'fC']);
    expect(subtree.totalLogicalBytes).toBe(500);
    expect(subtree.files.map((x) => x.relativePath).sort()).toEqual([
      'A/B/C/deep.txt',
      'A/root.txt',
    ]);
  });
});

describe('Longest Common Subsequence (Unit III)', () => {
  it('handles empty, identical, and modified UTF-8 texts', () => {
    const emptyDiff = computeLcsDiff('v1', 'v2', Buffer.from(''), Buffer.from(''));
    expect(emptyDiff.similarityPercent).toBe(100);
    expect(emptyDiff.lines).toEqual([]);

    const identical = computeLcsDiff('v1', 'v2', Buffer.from('a\r\nb'), Buffer.from('a\nb'));
    expect(identical.similarityPercent).toBe(100);
    expect(identical.commonLineCount).toBe(2);

    const changed = computeLcsDiff(
      'v1',
      'v2',
      Buffer.from('line1\nline2\nline3'),
      Buffer.from('line1\nline2_edited\nline3\nline4')
    );
    expect(changed.commonLineCount).toBe(2);
    expect(changed.deletedCount).toBe(1);
    expect(changed.insertedCount).toBe(2);
    expect(changed.similarityPercent).toBeCloseTo((200 * 2) / (3 + 4), 2);
  });

  it('rejects binary and over-limit inputs safely before DP allocation', () => {
    expect(() =>
      computeLcsDiff('v1', 'v2', Buffer.from([0x41, 0x00, 0x42]), Buffer.from('AB'))
    ).toThrow(LcsValidationError);

    const tooManyLines = Array.from({ length: 2001 }, (_, i) => `line ${i}`).join('\n');
    expect(() =>
      computeLcsDiff('v1', 'v2', Buffer.from(tooManyLines), Buffer.from('a'))
    ).toThrow(LcsValidationError);

    const tooLarge = Buffer.alloc(256 * 1024 + 1, 'a');
    expect(() => computeLcsDiff('v1', 'v2', tooLarge, Buffer.from('a'))).toThrow(
      LcsValidationError
    );
  });
});

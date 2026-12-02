import type { DriveFileRecord, FolderRecord } from '../../../shared/src/types.js';

export interface DfsSubtreeResult {
  folderIds: string[];
  files: Array<{ file: DriveFileRecord; relativePath: string }>;
  totalLogicalBytes: number;
  visitedCount: number;
  durationMs: number;
}

/**
 * Checks whether moving `folderId` under `targetParentId` creates a cycle
 * using owner-scoped Depth-First Search (DAA Unit I).
 * Time: O(V + E), Space: O(V).
 */
export function hasFolderCycleDfs(
  folders: readonly FolderRecord[],
  folderId: string,
  targetParentId: string | null
): { hasCycle: boolean; visitedCount: number; durationMs: number } {
  const start = performance.now();
  if (targetParentId === null) {
    return {
      hasCycle: false,
      visitedCount: 0,
      durationMs: Math.max(0.0001, performance.now() - start),
    };
  }
  if (targetParentId === folderId) {
    return {
      hasCycle: true,
      visitedCount: 1,
      durationMs: Math.max(0.0001, performance.now() - start),
    };
  }

  const childrenByParent = new Map<string, string[]>();
  for (const folder of folders) {
    if (folder.parentId !== null) {
      const list = childrenByParent.get(folder.parentId) ?? [];
      list.push(folder.id);
      childrenByParent.set(folder.parentId, list);
    }
  }

  const visited = new Set<string>();
  const stack: string[] = [folderId];

  while (stack.length > 0) {
    const current = stack.pop()!;
    if (visited.has(current)) continue;
    visited.add(current);

    if (current === targetParentId) {
      return {
        hasCycle: true,
        visitedCount: visited.size,
        durationMs: Math.max(0.0001, performance.now() - start),
      };
    }

    const children = childrenByParent.get(current) ?? [];
    for (const childId of children) {
      if (!visited.has(childId)) {
        stack.push(childId);
      }
    }
  }

  return {
    hasCycle: false,
    visitedCount: visited.size,
    durationMs: Math.max(0.0001, performance.now() - start),
  };
}

/**
 * Traverses all descendant folders and files rooted at `rootFolderId` using DFS.
 * Time: O(V + E + F), Space: O(V).
 */
export function collectFolderSubtreeDfs(
  folders: readonly FolderRecord[],
  files: readonly DriveFileRecord[],
  rootFolderId: string
): DfsSubtreeResult {
  const start = performance.now();

  const folderById = new Map<string, FolderRecord>();
  const childrenByParent = new Map<string, FolderRecord[]>();
  for (const folder of folders) {
    folderById.set(folder.id, folder);
    if (folder.parentId !== null) {
      const list = childrenByParent.get(folder.parentId) ?? [];
      list.push(folder);
      childrenByParent.set(folder.parentId, list);
    }
  }

  const filesByFolder = new Map<string, DriveFileRecord[]>();
  for (const file of files) {
    if (file.folderId !== null) {
      const list = filesByFolder.get(file.folderId) ?? [];
      list.push(file);
      filesByFolder.set(file.folderId, list);
    }
  }

  const root = folderById.get(rootFolderId);
  if (!root) {
    throw new Error(`Folder not found: ${rootFolderId}`);
  }

  const visited = new Set<string>();
  const folderIds: string[] = [];
  const collectedFiles: Array<{ file: DriveFileRecord; relativePath: string }> = [];
  let totalLogicalBytes = 0;

  const stack: Array<{ id: string; prefix: string }> = [{ id: root.id, prefix: root.name }];

  while (stack.length > 0) {
    const { id, prefix } = stack.pop()!;
    if (visited.has(id)) continue;
    visited.add(id);
    folderIds.push(id);

    const dirFiles = filesByFolder.get(id) ?? [];
    for (const file of dirFiles) {
      collectedFiles.push({
        file,
        relativePath: `${prefix}/${file.name}`,
      });
      totalLogicalBytes += file.originalBytes;
    }

    const children = childrenByParent.get(id) ?? [];
    for (let i = children.length - 1; i >= 0; i--) {
      const child = children[i];
      if (!visited.has(child.id)) {
        stack.push({ id: child.id, prefix: `${prefix}/${child.name}` });
      }
    }
  }

  return {
    folderIds,
    files: collectedFiles,
    totalLogicalBytes,
    visitedCount: visited.size + collectedFiles.length,
    durationMs: Math.max(0.0001, performance.now() - start),
  };
}

/**
 * Builds canonical `/Folder/Subfolder` display paths for all owner folders via DFS.
 */
export function buildFolderPathMapDfs(folders: readonly FolderRecord[]): Map<string, string> {
  const childrenByParent = new Map<string | null, FolderRecord[]>();
  for (const folder of folders) {
    const list = childrenByParent.get(folder.parentId) ?? [];
    list.push(folder);
    childrenByParent.set(folder.parentId, list);
  }

  const pathMap = new Map<string, string>();
  const visited = new Set<string>();
  const stack: Array<{ folder: FolderRecord; path: string }> = [];

  for (const root of childrenByParent.get(null) ?? []) {
    stack.push({ folder: root, path: `/${root.name}` });
  }

  while (stack.length > 0) {
    const { folder, path } = stack.pop()!;
    if (visited.has(folder.id)) continue;
    visited.add(folder.id);
    pathMap.set(folder.id, path);

    for (const child of childrenByParent.get(folder.id) ?? []) {
      if (!visited.has(child.id)) {
        stack.push({ folder: child, path: `${path}/${child.name}` });
      }
    }
  }

  return pathMap;
}

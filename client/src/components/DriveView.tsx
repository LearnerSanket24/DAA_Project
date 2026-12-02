import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Folder,
  FolderPlus,
  UploadCloud,
  Search,
  Download,
  Trash2,
  Edit3,
  History,
  FileArchive,
  ArrowUpDown,
  LayoutGrid,
  List,
  HardDrive,
  FolderInput,
  X,
} from 'lucide-react';
import {
  binarySearchExactFilename,
  buildFilenameIndex,
} from '../../../shared/src/algorithms/binarySearch.js';
import { sortDriveFilesMeasured } from '../../../shared/src/algorithms/mergeSort.js';
import type {
  DriveFileRecord,
  FolderRecord,
  SortDirection,
  SortField,
} from '../../../shared/src/types.js';
import type { SmartVaultApi } from '../api/client.js';
import { formatBytes, formatDate, triggerBlobDownload } from '../utils/format.js';
import { ConfirmModal } from './ConfirmModal.js';
import { VersionHistoryModal } from './VersionHistoryModal.js';

interface DriveViewProps {
  api: SmartVaultApi;
  files: DriveFileRecord[];
  folders: FolderRecord[];
  loading: boolean;
  onRefresh: () => Promise<void>;
}

export const DriveView: React.FC<DriveViewProps> = ({
  api,
  files,
  folders,
  loading,
  onRefresh,
}) => {
  const [currentFolderId, setCurrentFolderId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'list' | 'grid'>('list');
  const [sortField, setSortField] = useState<SortField>('uploadDate');
  const [sortDir, setSortDir] = useState<SortDirection>('desc');

  const [searchInput, setSearchInput] = useState('');
  const [activeSearchQuery, setActiveSearchQuery] = useState('');

  const [newFolderName, setNewFolderName] = useState('');
  const [creatingFolder, setCreatingFolder] = useState(false);

  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [historyFile, setHistoryFile] = useState<DriveFileRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<
    | { kind: 'file'; item: DriveFileRecord }
    | { kind: 'folder'; item: FolderRecord }
    | null
  >(null);
  const [deleting, setDeleting] = useState(false);

  const [renameTarget, setRenameTarget] = useState<
    | { kind: 'file'; id: string; name: string }
    | { kind: 'folder'; id: string; name: string }
    | null
  >(null);
  const [moveTarget, setMoveTarget] = useState<
    | { kind: 'file'; id: string; name: string; targetFolderId: string | null }
    | { kind: 'folder'; id: string; name: string; targetFolderId: string | null }
    | null
  >(null);

  const lastMetricKeyRef = useRef<string>('');

  // Build cached filename index using custom Merge Sort (FR-11)
  const filenameIndex = useMemo(() => buildFilenameIndex(files), [files]);

  // Execute Binary Search when exact filename query is active
  const searchResult = useMemo(() => {
    if (!activeSearchQuery.trim()) return null;
    return binarySearchExactFilename(filenameIndex.sortedByName, activeSearchQuery);
  }, [filenameIndex, activeSearchQuery]);

  // Filter current folder items (or show search results across all folders)
  const scopedFiles = useMemo(() => {
    if (searchResult) {
      return searchResult.result;
    }
    return files.filter((f) => f.folderId === currentFolderId);
  }, [files, currentFolderId, searchResult]);

  // Sort using explicit stable Merge Sort (FR-10)
  const sortedMeasurement = useMemo(
    () => sortDriveFilesMeasured(scopedFiles, sortField, sortDir),
    [scopedFiles, sortField, sortDir]
  );

  const visibleFolders = useMemo(() => {
    if (searchResult) return [];
    return folders.filter((f) => f.parentId === currentFolderId);
  }, [folders, currentFolderId, searchResult]);

  // Report real Merge Sort telemetry when sort parameters or file set change
  useEffect(() => {
    if (sortedMeasurement.inputSize === 0) return;
    const key = `sort:${sortField}:${sortDir}:${sortedMeasurement.inputSize}:${currentFolderId ?? 'root'}`;
    if (lastMetricKeyRef.current === key) return;
    lastMetricKeyRef.current = key;
    void api
      .recordMetric({
        algorithm: 'MERGE_SORT',
        inputSize: sortedMeasurement.inputSize,
        outputBytes: sortedMeasurement.result.length,
        durationMs: sortedMeasurement.durationMs,
      })
      .catch(() => undefined);
  }, [sortedMeasurement, sortField, sortDir, currentFolderId, api]);

  // Breadcrumb path from currentFolderId to root
  const breadcrumbs = useMemo(() => {
    const map = new Map(folders.map((f) => [f.id, f]));
    const chain: FolderRecord[] = [];
    let cur = currentFolderId;
    const seen = new Set<string>();
    while (cur && !seen.has(cur)) {
      seen.add(cur);
      const folder = map.get(cur);
      if (!folder) break;
      chain.unshift(folder);
      cur = folder.parentId;
    }
    return chain;
  }, [folders, currentFolderId]);

  async function handleUploadFiles(selected: File[]) {
    if (selected.length === 0) return;
    setError(null);
    setNotice(null);
    setUploadProgress(0);
    try {
      const res = await api.uploadFilesWithProgress(selected, currentFolderId, setUploadProgress);
      const okCount = res.results.length;
      const errCount = res.errors.length;
      if (okCount > 0) {
        const codecs = res.results
          .map((r) => `${r.file.name} [${r.file.codec}${r.deduplicated ? ', dedup' : ''}]`)
          .join(', ');
        setNotice(`Uploaded ${okCount} file(s): ${codecs}`);
      }
      if (errCount > 0) {
        setError(res.errors.map((e) => `${e.filename}: ${e.message}`).join(' | '));
      }
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploadProgress(null);
    }
  }

  async function handleCreateFolder(e: React.FormEvent) {
    e.preventDefault();
    if (!newFolderName.trim()) return;
    setCreatingFolder(true);
    setError(null);
    try {
      await api.createFolder(newFolderName.trim(), currentFolderId);
      setNewFolderName('');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create folder');
    } finally {
      setCreatingFolder(false);
    }
  }

  function handleRunBinarySearch(e: React.FormEvent) {
    e.preventDefault();
    const q = searchInput.trim();
    setActiveSearchQuery(q);
    if (q) {
      const res = binarySearchExactFilename(filenameIndex.sortedByName, q);
      void api
        .recordMetric({
          algorithm: 'BINARY_SEARCH',
          inputSize: res.inputSize,
          outputBytes: res.result.length,
          durationMs: res.durationMs,
        })
        .catch(() => undefined);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    setError(null);
    try {
      if (deleteTarget.kind === 'file') {
        await api.deleteFile(deleteTarget.item.id);
        setNotice(`Deleted "${deleteTarget.item.name}"`);
      } else {
        const res = await api.deleteFolder(deleteTarget.item.id);
        if (currentFolderId === deleteTarget.item.id) {
          setCurrentFolderId(deleteTarget.item.parentId);
        }
        setNotice(
          `Deleted folder "${deleteTarget.item.name}" (${res.deletedFolders} folder(s), ${res.deletedFiles} file(s))`
        );
      }
      setDeleteTarget(null);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed');
    } finally {
      setDeleting(false);
    }
  }

  async function handleSaveRename(e: React.FormEvent) {
    e.preventDefault();
    if (!renameTarget || !renameTarget.name.trim()) return;
    setError(null);
    try {
      if (renameTarget.kind === 'file') {
        await api.updateFile(renameTarget.id, { name: renameTarget.name.trim() });
      } else {
        await api.updateFolder(renameTarget.id, { name: renameTarget.name.trim() });
      }
      setRenameTarget(null);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Rename failed');
    }
  }

  async function handleSaveMove(e: React.FormEvent) {
    e.preventDefault();
    if (!moveTarget) return;
    setError(null);
    try {
      if (moveTarget.kind === 'file') {
        await api.updateFile(moveTarget.id, { folderId: moveTarget.targetFolderId });
      } else {
        await api.updateFolder(moveTarget.id, { parentId: moveTarget.targetFolderId });
      }
      setMoveTarget(null);
      setNotice('Moved successfully');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Move failed');
    }
  }

  async function handleFolderSize(folder: FolderRecord) {
    setError(null);
    try {
      const res = await api.getFolderSize(folder.id);
      setNotice(
        `DFS Size for "${folder.name}": ${formatBytes(res.totalLogicalBytes)} across ${res.fileCount} file(s) & ${res.folderCount} folder(s) (${res.durationMs.toFixed(3)} ms)`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to calculate folder size');
    }
  }

  async function handleDownloadFolderZip(folder: FolderRecord) {
    setError(null);
    try {
      const { blob, filename } = await api.downloadFolderZip(folder.id);
      triggerBlobDownload(blob, filename);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Folder ZIP download failed');
    }
  }

  async function handleDownloadFile(file: DriveFileRecord) {
    setError(null);
    try {
      const { blob, filename } = await api.downloadFile(file.id);
      triggerBlobDownload(blob, filename);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'File download failed');
    }
  }

  const sortedFiles = sortedMeasurement.result;

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h2 style={{ margin: 0 }}>My Drive</h2>
          <div className="muted" style={{ fontSize: '0.86rem' }}>
            Custom Merge Sort ({sortedMeasurement.durationMs.toFixed(3)} ms, N={sortedMeasurement.inputSize})
            {searchResult
              ? ` • Binary Search (${searchResult.durationMs.toFixed(3)} ms, r=${searchResult.result.length})`
              : ''}
          </div>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <label className="btn btn-primary">
            <UploadCloud size={16} /> Upload Files
            <input
              type="file"
              multiple
              hidden
              onChange={(e) => {
                const list = Array.from(e.target.files ?? []);
                e.target.value = '';
                void handleUploadFiles(list);
              }}
            />
          </label>
          <button
            type="button"
            className="btn"
            aria-label="List view"
            onClick={() => setViewMode('list')}
          >
            <List size={15} />
          </button>
          <button
            type="button"
            className="btn"
            aria-label="Grid view"
            onClick={() => setViewMode('grid')}
          >
            <LayoutGrid size={15} />
          </button>
        </div>
      </div>

      {error && (
        <div className="alert alert-error" role="alert">
          {error}
        </div>
      )}
      {notice && (
        <div className="alert alert-success" role="status">
          {notice}
        </div>
      )}

      {uploadProgress !== null && (
        <div className="card">
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6, fontSize: '0.85rem' }}>
            <span>Uploading &amp; benchmarking lossless codecs...</span>
            <span className="mono">{uploadProgress}%</span>
          </div>
          <div className="progress-track">
            <div className="progress-fill" style={{ width: `${uploadProgress}%` }} />
          </div>
        </div>
      )}

      {/* Search & Sort Controls */}
      <div className="card" style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
        <form onSubmit={handleRunBinarySearch} style={{ display: 'flex', gap: 8, flex: '1 1 280px' }}>
          <input
            className="input"
            style={{ flex: 1 }}
            placeholder="Exact filename search (Binary Search on sorted index)..."
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            aria-label="Exact filename search"
          />
          <button type="submit" className="btn">
            <Search size={15} /> Search
          </button>
          {activeSearchQuery && (
            <button
              type="button"
              className="btn"
              onClick={() => {
                setSearchInput('');
                setActiveSearchQuery('');
              }}
            >
              <X size={15} /> Clear
            </button>
          )}
        </form>

        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <span className="muted" style={{ fontSize: '0.82rem' }}>Merge Sort:</span>
          <select
            className="select"
            aria-label="Sort field"
            value={sortField}
            onChange={(e) => setSortField(e.target.value as SortField)}
          >
            <option value="uploadDate">Upload Date</option>
            <option value="name">Name</option>
            <option value="size">Original Size</option>
            <option value="savings">Compression Savings</option>
          </select>
          <button
            type="button"
            className="btn"
            onClick={() => setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))}
          >
            <ArrowUpDown size={14} /> {sortDir.toUpperCase()}
          </button>
        </div>
      </div>

      {/* Breadcrumbs + New Folder */}
      <div
        className="card"
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 12,
        }}
      >
        <nav aria-label="Folder breadcrumbs" style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <button
            type="button"
            className={`btn btn-sm ${currentFolderId === null && !searchResult ? 'btn-primary' : ''}`}
            onClick={() => {
              setCurrentFolderId(null);
              setActiveSearchQuery('');
            }}
          >
            My Drive
          </button>
          {breadcrumbs.map((bc) => (
            <React.Fragment key={bc.id}>
              <span className="muted">/</span>
              <button
                type="button"
                className={`btn btn-sm ${currentFolderId === bc.id ? 'btn-primary' : ''}`}
                onClick={() => {
                  setCurrentFolderId(bc.id);
                  setActiveSearchQuery('');
                }}
              >
                {bc.name}
              </button>
            </React.Fragment>
          ))}
          {searchResult && (
            <span className="badge" style={{ marginLeft: 8 }}>
              Exact Search: "{activeSearchQuery}" ({searchResult.result.length} matches)
            </span>
          )}
        </nav>

        <form onSubmit={handleCreateFolder} style={{ display: 'flex', gap: 8 }}>
          <input
            className="input"
            placeholder="New folder name..."
            value={newFolderName}
            onChange={(e) => setNewFolderName(e.target.value)}
            aria-label="New folder name"
          />
          <button type="submit" className="btn" disabled={creatingFolder || !newFolderName.trim()}>
            <FolderPlus size={15} /> Create Folder
          </button>
        </form>
      </div>

      {/* Dropzone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragActive(true);
        }}
        onDragLeave={() => setDragActive(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragActive(false);
          const dropped = Array.from(e.dataTransfer.files);
          void handleUploadFiles(dropped);
        }}
        style={{
          border: `2px dashed ${dragActive ? 'var(--accent)' : 'var(--border)'}`,
          borderRadius: 'var(--radius)',
          padding: 14,
          textAlign: 'center',
          background: dragActive ? 'rgba(16, 185, 129, 0.08)' : 'transparent',
          color: 'var(--text-muted)',
          fontSize: '0.86rem',
        }}
      >
        Drag and drop files here to upload to{' '}
        <strong style={{ color: 'var(--text)' }}>
          {breadcrumbs.length > 0 ? breadcrumbs[breadcrumbs.length - 1].name : 'Root'}
        </strong>{' '}
        (auto-selects smallest valid Huffman / LZW / RLE / STORE representation)
      </div>

      {/* Folders */}
      {visibleFolders.length > 0 && (
        <div className="card">
          <h4 style={{ marginTop: 0, marginBottom: 12 }}>Folders ({visibleFolders.length})</h4>
          <div className="grid-3">
            {visibleFolders.map((folder) => (
              <div
                key={folder.id}
                style={{
                  border: '1px solid var(--border)',
                  borderRadius: 8,
                  padding: 12,
                  background: 'var(--bg-elev)',
                  display: 'grid',
                  gap: 10,
                }}
              >
                <button
                  type="button"
                  onClick={() => setCurrentFolderId(folder.id)}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    color: 'var(--text)',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    fontSize: '0.96rem',
                    fontWeight: 600,
                    cursor: 'pointer',
                    padding: 0,
                    textAlign: 'left',
                  }}
                >
                  <Folder size={18} color="#007bff" /> {folder.name}
                </button>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => handleFolderSize(folder)}
                    title="Calculate DFS recursive size"
                  >
                    <HardDrive size={13} /> Size
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => handleDownloadFolderZip(folder)}
                    title="Download folder as ZIP"
                  >
                    <FileArchive size={13} /> ZIP
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => setRenameTarget({ kind: 'folder', id: folder.id, name: folder.name })}
                  >
                    <Edit3 size={13} />
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() =>
                      setMoveTarget({
                        kind: 'folder',
                        id: folder.id,
                        name: folder.name,
                        targetFolderId: folder.parentId,
                      })
                    }
                  >
                    <FolderInput size={13} />
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-danger"
                    onClick={() => setDeleteTarget({ kind: 'folder', item: folder })}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Files */}
      <div className="card">
        <h4 style={{ marginTop: 0, marginBottom: 12 }}>
          Files ({sortedFiles.length})
        </h4>
        {loading && files.length === 0 ? (
          <div className="muted">Loading drive contents...</div>
        ) : sortedFiles.length === 0 ? (
          <div className="muted" style={{ padding: '12px 0' }}>
            {searchResult
              ? `No exact match found for "${activeSearchQuery}".`
              : 'No files in this folder yet.'}
          </div>
        ) : viewMode === 'list' ? (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Path</th>
                  <th>Original</th>
                  <th>Stored</th>
                  <th>Codec</th>
                  <th>Savings</th>
                  <th>Ver</th>
                  <th>Updated</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {sortedFiles.map((f) => (
                  <tr key={f.id}>
                    <td style={{ fontWeight: 500 }}>{f.name}</td>
                    <td className="mono muted">{f.folderPath}</td>
                    <td className="mono">{formatBytes(f.originalBytes)}</td>
                    <td className="mono">{formatBytes(f.storedBytes)}</td>
                    <td>
                      <span className="badge">{f.codec}</span>
                    </td>
                    <td className="mono" style={{ color: f.savingsPercent > 0 ? '#059669' : undefined }}>
                      {f.savingsPercent}%
                    </td>
                    <td className="mono">v{f.versionNumber}</td>
                    <td className="muted">{formatDate(f.updatedAt)}</td>
                    <td>
                      <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => handleDownloadFile(f)}
                          title="Download original file"
                        >
                          <Download size={13} />
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => setHistoryFile(f)}
                          title="Version history & LCS compare"
                        >
                          <History size={13} />
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => setRenameTarget({ kind: 'file', id: f.id, name: f.name })}
                          title="Rename"
                        >
                          <Edit3 size={13} />
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() =>
                            setMoveTarget({
                              kind: 'file',
                              id: f.id,
                              name: f.name,
                              targetFolderId: f.folderId,
                            })
                          }
                          title="Move"
                        >
                          <FolderInput size={13} />
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm btn-danger"
                          onClick={() => setDeleteTarget({ kind: 'file', item: f })}
                          title="Delete permanently"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="grid-3">
            {sortedFiles.map((f) => (
              <div
                key={f.id}
                style={{
                  border: '1px solid var(--border)',
                  borderRadius: 8,
                  padding: 14,
                  background: 'var(--bg-elev)',
                  display: 'grid',
                  gap: 8,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <strong style={{ wordBreak: 'break-word' }}>{f.name}</strong>
                  <span className="badge">{f.codec}</span>
                </div>
                <div className="muted mono" style={{ fontSize: '0.78rem' }}>
                  {f.folderPath} • v{f.versionNumber}
                </div>
                <div className="mono" style={{ fontSize: '0.82rem' }}>
                  {formatBytes(f.originalBytes)} → {formatBytes(f.storedBytes)} ({f.savingsPercent}% saved)
                </div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 4 }}>
                  <button type="button" className="btn btn-sm" onClick={() => handleDownloadFile(f)}>
                    <Download size={13} /> Download
                  </button>
                  <button type="button" className="btn btn-sm" onClick={() => setHistoryFile(f)}>
                    <History size={13} /> Versions
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-danger"
                    onClick={() => setDeleteTarget({ kind: 'file', item: f })}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Rename Modal */}
      {renameTarget && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-panel" style={{ maxWidth: 420 }}>
            <h3 style={{ marginTop: 0 }}>Rename {renameTarget.kind}</h3>
            <form onSubmit={handleSaveRename} style={{ display: 'grid', gap: 12 }}>
              <input
                className="input"
                value={renameTarget.name}
                onChange={(e) => setRenameTarget({ ...renameTarget, name: e.target.value })}
                autoFocus
              />
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                <button type="button" className="btn" onClick={() => setRenameTarget(null)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary">
                  Save
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Move Modal */}
      {moveTarget && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-panel" style={{ maxWidth: 440 }}>
            <h3 style={{ marginTop: 0 }}>Move "{moveTarget.name}"</h3>
            <form onSubmit={handleSaveMove} style={{ display: 'grid', gap: 12 }}>
              <select
                className="select"
                value={moveTarget.targetFolderId ?? ''}
                onChange={(e) =>
                  setMoveTarget({
                    ...moveTarget,
                    targetFolderId: e.target.value === '' ? null : e.target.value,
                  })
                }
              >
                <option value="">/ (Root)</option>
                {folders.map((folder) => (
                  <option key={folder.id} value={folder.id}>
                    {folder.name}
                  </option>
                ))}
              </select>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                <button type="button" className="btn" onClick={() => setMoveTarget(null)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary">
                  Move
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Confirm Delete Modal */}
      {deleteTarget && (
        <ConfirmModal
          title={`Delete ${deleteTarget.kind === 'file' ? 'File' : 'Folder'}`}
          message={
            deleteTarget.kind === 'file'
              ? `Permanently delete "${deleteTarget.item.name}" and all its version entries? Unreferenced physical objects will be reclaimed.`
              : `Recursively delete folder "${deleteTarget.item.name}" and all nested folders and files inside it? This cannot be undone.`
          }
          busy={deleting}
          onConfirm={handleConfirmDelete}
          onCancel={() => setDeleteTarget(null)}
        />
      )}

      {/* Version History Modal */}
      {historyFile && (
        <VersionHistoryModal
          api={api}
          file={historyFile}
          onClose={() => setHistoryFile(null)}
          onChanged={() => {
            void onRefresh();
          }}
        />
      )}
    </div>
  );
};

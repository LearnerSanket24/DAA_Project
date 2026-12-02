import React, { useEffect, useState } from 'react';
import { Download, RotateCcw, GitCompare, Upload, X } from 'lucide-react';
import type { DriveFileRecord, FileVersionRecord, LcsDiffResult } from '../../../shared/src/types.js';
import type { SmartVaultApi } from '../api/client.js';
import { formatBytes, formatDate, triggerBlobDownload } from '../utils/format.js';

interface VersionHistoryModalProps {
  api: SmartVaultApi;
  file: DriveFileRecord;
  onClose: () => void;
  onChanged: () => void;
}

export const VersionHistoryModal: React.FC<VersionHistoryModalProps> = ({
  api,
  file,
  onClose,
  onChanged,
}) => {
  const [versions, setVersions] = useState<FileVersionRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [fromId, setFromId] = useState('');
  const [toId, setToId] = useState('');
  const [diff, setDiff] = useState<LcsDiffResult | null>(null);

  async function loadVersions() {
    setLoading(true);
    setError(null);
    try {
      const res = await api.listVersions(file.id);
      setVersions(res.versions);
      if (res.versions.length >= 2) {
        setToId((prev) => prev || res.versions[0].id);
        setFromId((prev) => prev || res.versions[1].id);
      } else if (res.versions.length === 1) {
        setToId(res.versions[0].id);
        setFromId(res.versions[0].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load versions');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadVersions();
  }, [file.id]);

  async function handleUploadVersion(e: React.ChangeEvent<HTMLInputElement>) {
    const selected = e.target.files?.[0];
    e.target.value = '';
    if (!selected) return;

    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.uploadNewVersion(file.id, selected);
      setNotice(
        `Uploaded v${res.version.versionNumber} (${res.version.codec}${res.deduplicated ? ', deduplicated' : ''})`
      );
      await loadVersions();
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to upload new version');
    } finally {
      setBusy(false);
    }
  }

  async function handleDownload(v: FileVersionRecord) {
    setError(null);
    try {
      const { blob, filename } = await api.downloadVersion(file.id, v.id);
      triggerBlobDownload(blob, filename);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Download failed');
    }
  }

  async function handleRestore(v: FileVersionRecord) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.restoreVersion(file.id, v.id);
      setNotice(`Restored v${v.versionNumber} as new current v${res.version.versionNumber}`);
      await loadVersions();
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Restore failed');
    } finally {
      setBusy(false);
    }
  }

  async function handleCompare() {
    if (!fromId || !toId) return;
    setBusy(true);
    setError(null);
    setDiff(null);
    try {
      const res = await api.compareVersions(file.id, fromId, toId);
      setDiff(res.diff);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'LCS comparison failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="vh-title">
      <div className="modal-panel">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
          <div>
            <h3 id="vh-title" style={{ margin: 0 }}>
              Version History: {file.name}
            </h3>
            <div className="muted" style={{ fontSize: '0.83rem' }}>
              Immutable snapshots • SHA-256 deduplicated objects • Line-level LCS comparison
            </div>
          </div>
          <button type="button" className="btn btn-sm" onClick={onClose} aria-label="Close modal">
            <X size={16} />
          </button>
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

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 14 }}>
          <label className="btn btn-primary">
            <Upload size={15} /> Upload New Version
            <input type="file" hidden disabled={busy} onChange={handleUploadVersion} />
          </label>

          {versions.length >= 1 && (
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <select
                className="select"
                aria-label="Compare from version"
                value={fromId}
                onChange={(e) => setFromId(e.target.value)}
              >
                {versions.map((v) => (
                  <option key={v.id} value={v.id}>
                    From v{v.versionNumber} ({formatBytes(v.originalBytes)})
                  </option>
                ))}
              </select>
              <select
                className="select"
                aria-label="Compare to version"
                value={toId}
                onChange={(e) => setToId(e.target.value)}
              >
                {versions.map((v) => (
                  <option key={v.id} value={v.id}>
                    To v{v.versionNumber} ({formatBytes(v.originalBytes)})
                  </option>
                ))}
              </select>
              <button type="button" className="btn" disabled={busy || !fromId || !toId} onClick={handleCompare}>
                <GitCompare size={15} /> Compare (LCS)
              </button>
            </div>
          )}
        </div>

        {loading ? (
          <div className="muted">Loading versions...</div>
        ) : (
          <div className="table-wrap" style={{ marginBottom: 16 }}>
            <table>
              <thead>
                <tr>
                  <th>Version</th>
                  <th>Original Size</th>
                  <th>Stored</th>
                  <th>Codec</th>
                  <th>Timestamp</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {versions.map((v, idx) => (
                  <tr key={v.id}>
                    <td>
                      <span className="mono">v{v.versionNumber}</span>{' '}
                      {idx === 0 && <span className="badge badge-success">Current</span>}
                    </td>
                    <td className="mono">{formatBytes(v.originalBytes)}</td>
                    <td className="mono">{formatBytes(v.storedBytes)}</td>
                    <td>
                      <span className="badge">{v.codec}</span>
                    </td>
                    <td className="muted">{formatDate(v.createdAt)}</td>
                    <td>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => handleDownload(v)}
                        >
                          <Download size={13} /> Download
                        </button>
                        {idx > 0 && (
                          <button
                            type="button"
                            className="btn btn-sm"
                            disabled={busy}
                            onClick={() => handleRestore(v)}
                          >
                            <RotateCcw size={13} /> Restore
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {diff && (
          <div style={{ display: 'grid', gap: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <span className="badge badge-success">Similarity: {diff.similarityPercent}%</span>
                <span className="badge">Common: {diff.commonLineCount}</span>
                <span className="badge badge-success">+{diff.insertedCount} inserted</span>
                <span className="badge badge-danger">-{diff.deletedCount} deleted</span>
              </div>
              <span className="mono muted" style={{ fontSize: '0.78rem' }}>
                LCS DP: {diff.dpCells.toLocaleString()} cells • {diff.durationMs.toFixed(3)} ms
              </span>
            </div>

            {diff.lines.length === 0 ? (
              <div className="muted card">Both versions are empty (100% similar).</div>
            ) : (
              <div className="diff-container" style={{ maxHeight: 340, overflowY: 'auto' }}>
                {diff.lines.map((row, idx) => (
                  <div key={idx} className={`diff-row ${row.type}`}>
                    <span className="diff-ln">{row.fromLineNumber ?? ''}</span>
                    <span className="diff-ln">{row.toLineNumber ?? ''}</span>
                    <span>{row.type === 'inserted' ? '+' : row.type === 'deleted' ? '-' : ' '}</span>
                    <span>{row.line}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

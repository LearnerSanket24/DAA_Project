import React from 'react';
import { HardDrive, Layers, Sparkles, UploadCloud, FlaskConical } from 'lucide-react';
import type { AnalyticsSummary, DriveFileRecord } from '../../../shared/src/types.js';
import { formatBytes, formatDate } from '../utils/format.js';

interface DashboardViewProps {
  analytics: AnalyticsSummary | null;
  recentFiles: DriveFileRecord[];
  loading: boolean;
  onNavigate: (tab: 'drive' | 'lab' | 'analytics') => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  analytics,
  recentFiles,
  loading,
  onNavigate,
}) => {
  if (loading && !analytics) {
    return <div className="card">Loading vault telemetry...</div>;
  }

  const quotaPct =
    analytics && analytics.quotaBytes > 0
      ? Math.min(100, Math.round((analytics.physicalStoredBytes / analytics.quotaBytes) * 1000) / 10)
      : 0;

  return (
    <div style={{ display: 'grid', gap: 18 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h2 style={{ margin: 0 }}>Dashboard</h2>
          <div className="muted" style={{ fontSize: '0.88rem' }}>
            Real-time storage deduplication, lossless compression &amp; quota usage
          </div>
        </div>
        <div style={{ display: 'flex', gap: 10 }}>
          <button type="button" className="btn btn-primary" onClick={() => onNavigate('drive')}>
            <UploadCloud size={16} /> Open My Drive
          </button>
          <button type="button" className="btn" onClick={() => onNavigate('lab')}>
            <FlaskConical size={16} /> Compression Lab
          </button>
        </div>
      </div>

      <div className="grid-4">
        <div className="card">
          <div className="muted" style={{ fontSize: '0.8rem' }}>Physical Storage Used</div>
          <div style={{ fontSize: '1.45rem', fontWeight: 700, margin: '6px 0' }}>
            {formatBytes(analytics?.physicalStoredBytes ?? 0)}
          </div>
          <div className="muted" style={{ fontSize: '0.78rem' }}>
            of {formatBytes(analytics?.quotaBytes ?? 0)} quota ({quotaPct}%)
          </div>
        </div>

        <div className="card">
          <div className="muted" style={{ fontSize: '0.8rem' }}>Total Logical Bytes (All Versions)</div>
          <div style={{ fontSize: '1.45rem', fontWeight: 700, margin: '6px 0' }}>
            {formatBytes(analytics?.logicalBytes ?? 0)}
          </div>
          <div className="muted" style={{ fontSize: '0.78rem' }}>
            Unique original: {formatBytes(analytics?.uniqueOriginalBytes ?? 0)}
          </div>
        </div>

        <div className="card">
          <div className="muted" style={{ fontSize: '0.8rem' }}>Total Savings (Dedup + Codec)</div>
          <div style={{ fontSize: '1.45rem', fontWeight: 700, margin: '6px 0', color: '#059669' }}>
            {analytics?.totalSavingsPercent ?? 0}%
          </div>
          <div className="muted" style={{ fontSize: '0.78rem' }}>
            {formatBytes(analytics?.totalSavingsBytes ?? 0)} saved physically
          </div>
        </div>

        <div className="card">
          <div className="muted" style={{ fontSize: '0.8rem' }}>Files &amp; Versions</div>
          <div style={{ fontSize: '1.45rem', fontWeight: 700, margin: '6px 0' }}>
            {analytics?.currentFileCount ?? 0} files
          </div>
          <div className="muted" style={{ fontSize: '0.78rem' }}>
            {analytics?.totalVersionCount ?? 0} total versions • {analytics?.uniqueObjectCount ?? 0} unique objects
          </div>
        </div>
      </div>

      <div className="card">
        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8, fontSize: '0.86rem' }}>
          <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <HardDrive size={15} /> Physical Quota Usage
          </span>
          <span className="mono">
            {formatBytes(analytics?.physicalStoredBytes ?? 0)} / {formatBytes(analytics?.quotaBytes ?? 0)}
          </span>
        </div>
        <div className="progress-track" aria-label="Storage quota progress">
          <div className="progress-fill" style={{ width: `${quotaPct}%` }} />
        </div>
        <div className="grid-3" style={{ marginTop: 14 }}>
          <div style={{ fontSize: '0.84rem' }}>
            <span className="muted">Deduplication savings (L − U):</span>{' '}
            <strong className="mono">{formatBytes(analytics?.dedupSavingsBytes ?? 0)}</strong>
          </div>
          <div style={{ fontSize: '0.84rem' }}>
            <span className="muted">Compression savings (U − P):</span>{' '}
            <strong className="mono">{formatBytes(analytics?.compressionSavingsBytes ?? 0)}</strong>
          </div>
          <div style={{ fontSize: '0.84rem' }}>
            <span className="muted">Total savings (L − P):</span>{' '}
            <strong className="mono" style={{ color: '#059669' }}>
              {formatBytes(analytics?.totalSavingsBytes ?? 0)}
            </strong>
          </div>
        </div>
      </div>

      <div className="card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
          <h3 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
            <Layers size={18} /> Recent Files
          </h3>
          <button type="button" className="btn btn-sm" onClick={() => onNavigate('analytics')}>
            <Sparkles size={14} /> View Algorithm Analytics
          </button>
        </div>

        {recentFiles.length === 0 ? (
          <div className="muted" style={{ padding: '14px 0' }}>
            No files uploaded yet. Visit <strong>My Drive</strong> to upload your first file.
          </div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Folder</th>
                  <th>Original</th>
                  <th>Stored</th>
                  <th>Codec</th>
                  <th>Savings</th>
                  <th>Updated</th>
                </tr>
              </thead>
              <tbody>
                {recentFiles.slice(0, 6).map((f) => (
                  <tr key={f.id}>
                    <td>{f.name}</td>
                    <td className="mono muted">{f.folderPath}</td>
                    <td className="mono">{formatBytes(f.originalBytes)}</td>
                    <td className="mono">{formatBytes(f.storedBytes)}</td>
                    <td>
                      <span className="badge">{f.codec}</span>
                    </td>
                    <td className="mono" style={{ color: f.savingsPercent > 0 ? '#059669' : undefined }}>
                      {f.savingsPercent}%
                    </td>
                    <td className="muted">{formatDate(f.updatedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};

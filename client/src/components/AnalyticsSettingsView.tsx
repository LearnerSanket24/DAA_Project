import React, { useState } from 'react';
import { LogOut, RefreshCw, KeyRound, Cpu } from 'lucide-react';
import type { AnalyticsSummary } from '../../../shared/src/types.js';
import type { SmartVaultApi } from '../api/client.js';
import { formatBytes, formatDate } from '../utils/format.js';
import { PasswordResetOtpFlow } from './PasswordResetOtpFlow.js';

interface AnalyticsSettingsViewProps {
  api: SmartVaultApi;
  userEmail: string;
  storageMode: string;
  analytics: AnalyticsSummary | null;
  onRefresh: () => Promise<void>;
  onLogout: () => Promise<void>;
}

const SYLLABUS_ALGORITHMS = [
  {
    name: 'Huffman Coding',
    unit: 'Unit IV (Greedy)',
    layer: 'C++17 Engine',
    time: 'O(n + k log k)',
    space: 'O(k) auxiliary',
    role: 'Canonical prefix tree compression during upload, download & lab.',
  },
  {
    name: 'Merge Sort',
    unit: 'Unit II (Divide & Conquer)',
    layer: 'TypeScript',
    time: 'O(N log N)',
    space: 'O(N)',
    role: 'Stable file sorting (name, size, date, savings) & index building.',
  },
  {
    name: 'Binary Search',
    unit: 'Unit I (Divide & Conquer)',
    layer: 'TypeScript',
    time: 'O(log N + r)',
    space: 'O(1) search aux',
    role: 'Lower/upper bound exact filename lookup across all folders.',
  },
  {
    name: 'Depth-First Search (DFS)',
    unit: 'Unit I (Graph Traversal)',
    layer: 'Express Backend',
    time: 'O(V + E + F)',
    space: 'O(V)',
    role: 'Cycle detection on folder move, recursive size, ZIP & safe delete.',
  },
  {
    name: 'Longest Common Subsequence (LCS)',
    unit: 'Unit III (Dynamic Programming)',
    layer: 'Express Backend',
    time: 'O(mn)',
    space: 'O(mn)',
    role: 'Line-level UTF-8 text version diff & similarity computation.',
  },
];

export const AnalyticsSettingsView: React.FC<AnalyticsSettingsViewProps> = ({
  api,
  userEmail,
  storageMode,
  analytics,
  onRefresh,
  onLogout,
}) => {
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showOtpReset, setShowOtpReset] = useState(false);

  return (
    <div style={{ display: 'grid', gap: 18 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h2 style={{ margin: 0 }}>Algorithm Analytics &amp; Settings</h2>
          <div className="muted" style={{ fontSize: '0.88rem' }}>
            Reconciled storage metrics, theoretical complexity vs. real measured runs
          </div>
        </div>
        <button type="button" className="btn" onClick={() => void onRefresh()}>
          <RefreshCw size={15} /> Refresh Telemetry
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

      {/* Storage Reconciliation */}
      <div className="card" style={{ display: 'grid', gap: 14 }}>
        <h3 style={{ margin: 0 }}>Storage Reconciliation (Current Files vs. All Versions)</h3>
        <div className="grid-4">
          <div>
            <div className="muted" style={{ fontSize: '0.78rem' }}>Logical Original (L, all versions)</div>
            <div className="mono" style={{ fontSize: '1.15rem', fontWeight: 700 }}>
              {formatBytes(analytics?.logicalBytes ?? 0)}
            </div>
          </div>
          <div>
            <div className="muted" style={{ fontSize: '0.78rem' }}>Unique Original (U)</div>
            <div className="mono" style={{ fontSize: '1.15rem', fontWeight: 700 }}>
              {formatBytes(analytics?.uniqueOriginalBytes ?? 0)}
            </div>
          </div>
          <div>
            <div className="muted" style={{ fontSize: '0.78rem' }}>Physical Stored (P)</div>
            <div className="mono" style={{ fontSize: '1.15rem', fontWeight: 700 }}>
              {formatBytes(analytics?.physicalStoredBytes ?? 0)}
            </div>
          </div>
          <div>
            <div className="muted" style={{ fontSize: '0.78rem' }}>Total Savings (L − P)</div>
            <div className="mono" style={{ fontSize: '1.15rem', fontWeight: 700, color: '#059669' }}>
              {formatBytes(analytics?.totalSavingsBytes ?? 0)} ({analytics?.totalSavingsPercent ?? 0}%)
            </div>
          </div>
        </div>

        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Codec</th>
                <th>Unique Objects</th>
                <th>Original Bytes</th>
                <th>Physical Bytes</th>
              </tr>
            </thead>
            <tbody>
              {(['HUFFMAN', 'LZW', 'RLE', 'STORE'] as const).map((codec) => {
                const row = analytics?.codecDistribution[codec];
                return (
                  <tr key={codec}>
                    <td>
                      <span className="badge">{codec}</span>
                    </td>
                    <td className="mono">{row?.count ?? 0}</td>
                    <td className="mono">{formatBytes(row?.originalBytes ?? 0)}</td>
                    <td className="mono">{formatBytes(row?.storedBytes ?? 0)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Theoretical Complexity Table */}
      <div className="card">
        <h3 style={{ marginTop: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
          <Cpu size={18} /> Theoretical Complexity (Five Required DAA Algorithms)
        </h3>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Algorithm</th>
                <th>Syllabus Unit</th>
                <th>Layer</th>
                <th>Time Complexity</th>
                <th>Space Complexity</th>
                <th>Product Integration</th>
              </tr>
            </thead>
            <tbody>
              {SYLLABUS_ALGORITHMS.map((alg) => (
                <tr key={alg.name}>
                  <td style={{ fontWeight: 600 }}>{alg.name}</td>
                  <td>{alg.unit}</td>
                  <td><span className="badge">{alg.layer}</span></td>
                  <td className="mono">{alg.time}</td>
                  <td className="mono">{alg.space}</td>
                  <td className="muted">{alg.role}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Measured Execution Logs */}
      <div className="card">
        <h3 style={{ marginTop: 0 }}>Measured Execution Results (Real Telemetry)</h3>
        {!analytics || analytics.recentBenchmarks.length === 0 ? (
          <div className="muted">
            No algorithm execution records yet. Upload files, sort/search in My Drive, inspect folders,
            or compare versions to record live measurements.
          </div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Algorithm</th>
                  <th>Input Size</th>
                  <th>Output / Matches</th>
                  <th>Duration</th>
                  <th>Outcome</th>
                  <th>Timestamp</th>
                </tr>
              </thead>
              <tbody>
                {analytics.recentBenchmarks.map((b) => (
                  <tr key={b.id}>
                    <td><span className="badge">{b.algorithm}</span></td>
                    <td className="mono">{b.inputSize.toLocaleString()}</td>
                    <td className="mono">{b.outputBytes.toLocaleString()}</td>
                    <td className="mono">{b.durationMs.toFixed(4)} ms</td>
                    <td>
                      <span className={`badge ${b.status === 'SUCCESS' ? 'badge-success' : 'badge-danger'}`}>
                        {b.status}
                      </span>
                      {b.errorMessage && (
                        <div className="muted" style={{ fontSize: '0.75rem', marginTop: 2 }}>
                          {b.errorMessage}
                        </div>
                      )}
                    </td>
                    <td className="muted">{formatDate(b.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Account Settings */}
      <div className="card" style={{ display: 'grid', gap: 16 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 14 }}>
          <div style={{ display: 'grid', gap: 4 }}>
            <h3 style={{ margin: 0 }}>Account Settings</h3>
            <div>
              <span className="muted">Signed in as:</span>{' '}
              <strong className="mono">{userEmail}</strong>
            </div>
            <div>
              <span className="muted">Configured quota:</span>{' '}
              <strong className="mono">{formatBytes(analytics?.quotaBytes ?? 0)}</strong>{' '}
              <span className="badge" style={{ marginLeft: 6 }}>mode: {storageMode}</span>
            </div>
          </div>

          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn"
              onClick={() => {
                setShowOtpReset((v) => !v);
                setError(null);
                setNotice(null);
              }}
            >
              <KeyRound size={15} /> {showOtpReset ? 'Hide OTP Reset' : 'Reset Password via OTP'}
            </button>
            <button type="button" className="btn btn-danger" onClick={() => void onLogout()}>
              <LogOut size={15} /> Sign Out
            </button>
          </div>
        </div>

        {showOtpReset && (
          <div style={{ paddingTop: 14, borderTop: '1px solid var(--border)' }}>
            <PasswordResetOtpFlow
              api={api}
              initialEmail={userEmail}
              lockedEmail
              onSuccess={(_email, message) => {
                setShowOtpReset(false);
                setError(null);
                setNotice(message);
              }}
              onCancel={() => setShowOtpReset(false)}
            />
          </div>
        )}
      </div>
    </div>
  );
};

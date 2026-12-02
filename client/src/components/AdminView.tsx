import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Users,
  HardDrive,
  ShieldAlert,
  UserPlus,
  RefreshCw,
  Trash2,
  Ban,
  CheckCircle2,
  Sliders,
  Wrench,
  Activity,
  Server,
  ClipboardList,
  Search,
} from 'lucide-react';
import type {
  AdminAuditLogRecord,
  AdminPlatformOverview,
  AdminUserSummary,
  UserRole,
} from '../../../shared/src/types.js';
import type { SmartVaultApi } from '../api/client.js';
import { formatBytes, formatDate } from '../utils/format.js';
import { ConfirmModal } from './ConfirmModal.js';

interface AdminViewProps {
  api: SmartVaultApi;
  currentUserId: string;
}

export const AdminView: React.FC<AdminViewProps> = ({ api, currentUserId }) => {
  const [overview, setOverview] = useState<AdminPlatformOverview | null>(null);
  const [users, setUsers] = useState<AdminUserSummary[]>([]);
  const [auditLogs, setAuditLogs] = useState<AdminAuditLogRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [subTab, setSubTab] = useState<'users' | 'telemetry' | 'audit'>('users');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'suspended'>('all');
  const [benchFilter, setBenchFilter] = useState<'ALL' | 'FAILED'>('ALL');

  const [createOpen, setCreateOpen] = useState(false);
  const [newEmail, setNewEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newRole, setNewRole] = useState<UserRole>('user');
  const [newQuotaMiB, setNewQuotaMiB] = useState(100);

  const [quotaTarget, setQuotaTarget] = useState<{
    user: AdminUserSummary;
    quotaMiB: number;
  } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AdminUserSummary | null>(null);

  const loadAdminData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [ovRes, usersRes, auditRes] = await Promise.all([
        api.adminOverview(),
        api.adminListUsers(),
        api.adminAuditLogs(),
      ]);
      setOverview(ovRes.overview);
      setUsers(usersRes.users);
      setAuditLogs(auditRes.logs);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load admin console');
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    void loadAdminData();
  }, [loadAdminData]);

  const filteredUsers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return users.filter((u) => {
      if (statusFilter !== 'all' && u.status !== statusFilter) return false;
      if (q && !u.email.toLowerCase().includes(q) && !u.id.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [users, searchQuery, statusFilter]);

  const filteredBenchmarks = useMemo(() => {
    const list = overview?.recentBenchmarks ?? [];
    return benchFilter === 'FAILED' ? list.filter((b) => b.status === 'FAILED') : list;
  }, [overview, benchFilter]);

  async function handleCreateUser(e: React.FormEvent) {
    e.preventDefault();
    setBusyId('create');
    setError(null);
    setNotice(null);
    try {
      const res = await api.adminCreateUser({
        email: newEmail.trim(),
        password: newPassword,
        role: newRole,
        quotaBytes: Math.max(1, Math.round(newQuotaMiB)) * 1024 * 1024,
      });
      setNotice(`Created ${res.user.role} account for ${res.user.email}`);
      setCreateOpen(false);
      setNewEmail('');
      setNewPassword('');
      setNewRole('user');
      setNewQuotaMiB(100);
      await loadAdminData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'User creation failed');
    } finally {
      setBusyId(null);
    }
  }

  async function handleToggleStatus(u: AdminUserSummary) {
    const nextStatus = u.status === 'active' ? 'suspended' : 'active';
    setBusyId(u.id);
    setError(null);
    setNotice(null);
    try {
      await api.adminUpdateUser(u.id, { status: nextStatus });
      setNotice(
        nextStatus === 'suspended'
          ? `Suspended ${u.email}`
          : `Reactivated ${u.email}`
      );
      await loadAdminData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update status');
    } finally {
      setBusyId(null);
    }
  }

  async function handleToggleRole(u: AdminUserSummary) {
    const nextRole: UserRole = u.role === 'admin' ? 'user' : 'admin';
    setBusyId(u.id);
    setError(null);
    setNotice(null);
    try {
      await api.adminUpdateUser(u.id, { role: nextRole });
      setNotice(`Updated ${u.email} role to ${nextRole}`);
      await loadAdminData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update role');
    } finally {
      setBusyId(null);
    }
  }

  async function handleSaveQuota(e: React.FormEvent) {
    e.preventDefault();
    if (!quotaTarget) return;
    setBusyId(quotaTarget.user.id);
    setError(null);
    setNotice(null);
    try {
      const quotaBytes = Math.max(0, Math.round(quotaTarget.quotaMiB)) * 1024 * 1024;
      await api.adminUpdateUser(quotaTarget.user.id, { quotaBytes });
      setNotice(`Updated quota for ${quotaTarget.user.email} to ${quotaTarget.quotaMiB} MiB`);
      setQuotaTarget(null);
      await loadAdminData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update quota');
    } finally {
      setBusyId(null);
    }
  }

  async function handleReconcile(u: AdminUserSummary) {
    setBusyId(u.id);
    setError(null);
    setNotice(null);
    try {
      const res = await api.adminReconcileUser(u.id);
      setNotice(
        `Reconciled ${u.email}: ${res.prunedObjects} orphan object(s) pruned, actual usage ${formatBytes(res.user.usedBytes)}`
      );
      await loadAdminData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Reconcile failed');
    } finally {
      setBusyId(null);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    setBusyId(deleteTarget.id);
    setError(null);
    setNotice(null);
    try {
      const res = await api.adminDeleteUser(deleteTarget.id);
      setNotice(
        `Deleted account ${deleteTarget.email} and purged ${res.purgedObjects} storage object(s)`
      );
      setDeleteTarget(null);
      await loadAdminData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete user');
    } finally {
      setBusyId(null);
    }
  }

  if (loading && !overview) {
    return <div className="card">Loading Admin Console telemetry...</div>;
  }

  return (
    <div style={{ display: 'grid', gap: 18 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h2 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
            <ShieldAlert size={22} color="#007bff" /> Cloud Platform Admin Console
          </h2>
          <div className="muted" style={{ fontSize: '0.88rem' }}>
            Manage accounts, storage quotas, orphan reconciliation &amp; platform telemetry (user file contents remain private)
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className="btn" onClick={() => void loadAdminData()}>
            <RefreshCw size={15} /> Refresh
          </button>
          <button type="button" className="btn btn-primary" onClick={() => setCreateOpen(true)}>
            <UserPlus size={15} /> Create User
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

      {/* Platform KPI Cards */}
      <div className="grid-4">
        <div className="card">
          <div className="muted" style={{ fontSize: '0.78rem', display: 'flex', alignItems: 'center', gap: 6 }}>
            <Users size={14} color="#007bff" /> Accounts
          </div>
          <div style={{ fontSize: '1.45rem', fontWeight: 700, margin: '6px 0' }}>
            {overview?.totalUsers ?? 0} users
          </div>
          <div className="muted" style={{ fontSize: '0.78rem' }}>
            {overview?.activeUsers ?? 0} active • {overview?.suspendedUsers ?? 0} suspended • {overview?.adminUsers ?? 0} admin
          </div>
        </div>

        <div className="card">
          <div className="muted" style={{ fontSize: '0.78rem', display: 'flex', alignItems: 'center', gap: 6 }}>
            <HardDrive size={14} color="#007bff" /> Physical Storage (P)
          </div>
          <div style={{ fontSize: '1.45rem', fontWeight: 700, margin: '6px 0' }}>
            {formatBytes(overview?.physicalStoredBytes ?? 0)}
          </div>
          <div className="muted" style={{ fontSize: '0.78rem' }}>
            of {formatBytes(overview?.totalQuotaBytes ?? 0)} allocated • {formatBytes(overview?.logicalBytes ?? 0)} logical
          </div>
        </div>

        <div className="card">
          <div className="muted" style={{ fontSize: '0.78rem' }}>Platform Space Saved</div>
          <div style={{ fontSize: '1.45rem', fontWeight: 700, margin: '6px 0', color: '#059669' }}>
            {overview?.totalSavingsPercent ?? 0}%
          </div>
          <div className="muted" style={{ fontSize: '0.78rem' }}>
            {formatBytes(overview?.totalSavingsBytes ?? 0)} saved across {overview?.totalVersions ?? 0} versions
          </div>
        </div>

        <div className="card">
          <div className="muted" style={{ fontSize: '0.78rem', display: 'flex', alignItems: 'center', gap: 6 }}>
            <Activity size={14} color="#007bff" /> Engine &amp; Objects
          </div>
          <div style={{ fontSize: '1.45rem', fontWeight: 700, margin: '6px 0' }}>
            {overview?.totalFiles ?? 0} files
          </div>
          <div className="muted" style={{ fontSize: '0.78rem' }}>
            {overview?.totalUniqueObjects ?? 0} unique objects •{' '}
            <span style={{ color: (overview?.failedBenchmarks24h ?? 0) > 0 ? '#dc2626' : '#059669', fontWeight: 600 }}>
              {overview?.failedBenchmarks24h ?? 0} failures (24h)
            </span>
          </div>
        </div>
      </div>

      {/* Platform Codec & Runtime Health Strip */}
      <div className="grid-2">
        <div className="card">
          <h4 style={{ marginTop: 0, marginBottom: 10 }}>Platform Codec Distribution</h4>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Codec</th>
                  <th>Objects</th>
                  <th>Original</th>
                  <th>Physical</th>
                </tr>
              </thead>
              <tbody>
                {(['HUFFMAN', 'LZW', 'RLE', 'STORE'] as const).map((c) => {
                  const row = overview?.codecDistribution[c];
                  return (
                    <tr key={c}>
                      <td><span className="badge">{c}</span></td>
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

        <div className="card">
          <h4 style={{ marginTop: 0, marginBottom: 10, display: 'flex', alignItems: 'center', gap: 6 }}>
            <Server size={16} color="#007bff" /> Instance Runtime &amp; Limits
          </h4>
          <div style={{ display: 'grid', gap: 8, fontSize: '0.86rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span className="muted">Storage Mode</span>
              <span className="badge">{overview?.runtimeInfo.storageMode}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span className="muted">Node Runtime / Uptime</span>
              <span className="mono">
                {overview?.runtimeInfo.nodeVersion} • {overview?.runtimeInfo.uptimeSeconds}s
              </span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span className="muted">Process Memory (RSS)</span>
              <span className="mono">{formatBytes(overview?.runtimeInfo.memoryRssBytes ?? 0)}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span className="muted">Max File / Default Quota</span>
              <span className="mono">
                {formatBytes(overview?.runtimeInfo.maxFileBytes ?? 0)} / {formatBytes(overview?.runtimeInfo.defaultQuotaBytes ?? 0)}
              </span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span className="muted">Engine Concurrency / Timeout</span>
              <span className="mono">
                {overview?.runtimeInfo.maxEngineConcurrency} job(s) • {(overview?.runtimeInfo.engineTimeoutMs ?? 0) / 1000}s
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Sub-navigation Tabs */}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button
          type="button"
          className={`btn ${subTab === 'users' ? 'btn-primary' : ''}`}
          onClick={() => setSubTab('users')}
        >
          <Users size={15} /> User Management ({users.length})
        </button>
        <button
          type="button"
          className={`btn ${subTab === 'telemetry' ? 'btn-primary' : ''}`}
          onClick={() => setSubTab('telemetry')}
        >
          <Activity size={15} /> System Algorithm Logs ({overview?.recentBenchmarks.length ?? 0})
        </button>
        <button
          type="button"
          className={`btn ${subTab === 'audit' ? 'btn-primary' : ''}`}
          onClick={() => setSubTab('audit')}
        >
          <ClipboardList size={15} /> Admin Audit Trail ({auditLogs.length})
        </button>
      </div>

      {subTab === 'users' && (
        <div className="card" style={{ display: 'grid', gap: 14 }}>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' }}>
            <div style={{ display: 'flex', gap: 8, flex: '1 1 260px', alignItems: 'center' }}>
              <Search size={16} color="#486581" />
              <input
                className="input"
                style={{ flex: 1 }}
                placeholder="Filter users by email or user ID..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>

            <select
              className="select"
              aria-label="Filter user status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
            >
              <option value="all">All Statuses</option>
              <option value="active">Active Only</option>
              <option value="suspended">Suspended Only</option>
            </select>
          </div>

          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>User</th>
                  <th>Role / Status</th>
                  <th>Files &amp; Versions</th>
                  <th>Logical → Physical</th>
                  <th>Quota Utilization</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredUsers.map((u) => {
                  const pct =
                    u.quotaBytes > 0
                      ? Math.min(100, Math.round((u.physicalStoredBytes / u.quotaBytes) * 1000) / 10)
                      : 0;
                  const isSelf = u.id === currentUserId;
                  const rowBusy = busyId === u.id;
                  return (
                    <tr key={u.id}>
                      <td>
                        <div style={{ fontWeight: 600 }}>
                          {u.email} {isSelf && <span className="badge">You</span>}
                        </div>
                        <div className="muted mono" style={{ fontSize: '0.73rem' }}>
                          {u.id.slice(0, 8)}… • joined {formatDate(u.createdAt)}
                        </div>
                      </td>
                      <td>
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                          <span className={`badge ${u.role === 'admin' ? 'badge-amber' : ''}`}>
                            {u.role.toUpperCase()}
                          </span>
                          <span className={`badge ${u.status === 'active' ? 'badge-success' : 'badge-danger'}`}>
                            {u.status.toUpperCase()}
                          </span>
                        </div>
                      </td>
                      <td className="mono">
                        {u.fileCount} files / {u.versionCount} ver / {u.folderCount} dirs
                      </td>
                      <td className="mono">
                        <div>{formatBytes(u.logicalBytes)} → {formatBytes(u.physicalStoredBytes)}</div>
                        <div style={{ fontSize: '0.75rem', color: '#059669' }}>
                          {u.savingsPercent}% saved
                        </div>
                      </td>
                      <td style={{ minWidth: 165 }}>
                        <div className="mono" style={{ fontSize: '0.78rem', marginBottom: 4 }}>
                          {formatBytes(u.physicalStoredBytes)} / {formatBytes(u.quotaBytes)} ({pct}%)
                        </div>
                        <div className="progress-track">
                          <div className="progress-fill" style={{ width: `${pct}%` }} />
                        </div>
                      </td>
                      <td>
                        <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                          <button
                            type="button"
                            className="btn btn-sm"
                            disabled={rowBusy}
                            title="Adjust storage quota"
                            onClick={() =>
                              setQuotaTarget({
                                user: u,
                                quotaMiB: Math.max(1, Math.round(u.quotaBytes / (1024 * 1024))),
                              })
                            }
                          >
                            <Sliders size={13} /> Quota
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm"
                            disabled={rowBusy}
                            title="Recalculate quota & prune orphaned objects"
                            onClick={() => void handleReconcile(u)}
                          >
                            <Wrench size={13} /> Reconcile
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm"
                            disabled={rowBusy || (isSelf && u.role === 'admin')}
                            onClick={() => void handleToggleRole(u)}
                          >
                            {u.role === 'admin' ? 'Demote' : 'Make Admin'}
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm"
                            disabled={rowBusy || isSelf}
                            onClick={() => void handleToggleStatus(u)}
                          >
                            {u.status === 'active' ? (
                              <>
                                <Ban size={13} /> Suspend
                              </>
                            ) : (
                              <>
                                <CheckCircle2 size={13} /> Activate
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm btn-danger"
                            disabled={rowBusy || isSelf}
                            title="Delete user and purge storage objects"
                            onClick={() => setDeleteTarget(u)}
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {subTab === 'telemetry' && (
        <div className="card" style={{ display: 'grid', gap: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <h4 style={{ margin: 0 }}>Platform Algorithm &amp; Engine Execution Feed</h4>
            <div style={{ display: 'flex', gap: 6 }}>
              <button
                type="button"
                className={`btn btn-sm ${benchFilter === 'ALL' ? 'btn-primary' : ''}`}
                onClick={() => setBenchFilter('ALL')}
              >
                All
              </button>
              <button
                type="button"
                className={`btn btn-sm ${benchFilter === 'FAILED' ? 'btn-primary' : ''}`}
                onClick={() => setBenchFilter('FAILED')}
              >
                Failures Only
              </button>
            </div>
          </div>

          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Algorithm</th>
                  <th>User ID</th>
                  <th>Input Size</th>
                  <th>Output</th>
                  <th>Duration</th>
                  <th>Status</th>
                  <th>Timestamp</th>
                </tr>
              </thead>
              <tbody>
                {filteredBenchmarks.map((b) => (
                  <tr key={b.id}>
                    <td><span className="badge">{b.algorithm}</span></td>
                    <td className="mono muted">{b.userId.slice(0, 8)}…</td>
                    <td className="mono">{b.inputSize.toLocaleString()}</td>
                    <td className="mono">{b.outputBytes.toLocaleString()}</td>
                    <td className="mono">{b.durationMs.toFixed(3)} ms</td>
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
        </div>
      )}

      {subTab === 'audit' && (
        <div className="card">
          <h4 style={{ marginTop: 0 }}>Admin Audit Trail</h4>
          {auditLogs.length === 0 ? (
            <div className="muted">No administrative actions recorded yet.</div>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Timestamp</th>
                    <th>Admin</th>
                    <th>Action</th>
                    <th>Target</th>
                    <th>Details</th>
                  </tr>
                </thead>
                <tbody>
                  {auditLogs.map((log) => (
                    <tr key={log.id}>
                      <td className="muted">{formatDate(log.createdAt)}</td>
                      <td className="mono">{log.adminEmail}</td>
                      <td><span className="badge">{log.action}</span></td>
                      <td className="mono">{log.targetEmail ?? log.targetUserId ?? '—'}</td>
                      <td className="mono muted">{log.details ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Create User Modal */}
      {createOpen && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-panel" style={{ maxWidth: 460 }}>
            <h3 style={{ marginTop: 0 }}>Provision New Account</h3>
            <form onSubmit={handleCreateUser} style={{ display: 'grid', gap: 12 }}>
              <label style={{ display: 'grid', gap: 5 }}>
                <span className="muted" style={{ fontSize: '0.84rem' }}>Email</span>
                <input
                  className="input"
                  type="email"
                  required
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  placeholder="student@example.com"
                />
              </label>
              <label style={{ display: 'grid', gap: 5 }}>
                <span className="muted" style={{ fontSize: '0.84rem' }}>Temporary Password</span>
                <input
                  className="input"
                  type="password"
                  required
                  minLength={6}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Min 6 characters"
                />
              </label>
              <div className="grid-2">
                <label style={{ display: 'grid', gap: 5 }}>
                  <span className="muted" style={{ fontSize: '0.84rem' }}>Role</span>
                  <select
                    className="select"
                    value={newRole}
                    onChange={(e) => setNewRole(e.target.value as UserRole)}
                  >
                    <option value="user">User</option>
                    <option value="admin">Admin</option>
                  </select>
                </label>
                <label style={{ display: 'grid', gap: 5 }}>
                  <span className="muted" style={{ fontSize: '0.84rem' }}>Quota (MiB)</span>
                  <input
                    className="input"
                    type="number"
                    min={1}
                    max={10240}
                    value={newQuotaMiB}
                    onChange={(e) => setNewQuotaMiB(Number(e.target.value))}
                  />
                </label>
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 8 }}>
                <button type="button" className="btn" onClick={() => setCreateOpen(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={busyId === 'create'}>
                  {busyId === 'create' ? 'Creating...' : 'Create User'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Adjust Quota Modal */}
      {quotaTarget && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-panel" style={{ maxWidth: 420 }}>
            <h3 style={{ marginTop: 0 }}>Adjust Storage Quota</h3>
            <p className="muted" style={{ fontSize: '0.86rem' }}>
              Account: <strong>{quotaTarget.user.email}</strong> (currently using{' '}
              {formatBytes(quotaTarget.user.physicalStoredBytes)})
            </p>
            <form onSubmit={handleSaveQuota} style={{ display: 'grid', gap: 12 }}>
              <label style={{ display: 'grid', gap: 5 }}>
                <span className="muted" style={{ fontSize: '0.84rem' }}>Quota (MiB)</span>
                <input
                  className="input"
                  type="number"
                  min={1}
                  max={102400}
                  value={quotaTarget.quotaMiB}
                  onChange={(e) =>
                    setQuotaTarget({ ...quotaTarget, quotaMiB: Number(e.target.value) })
                  }
                />
              </label>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {[50, 100, 250, 500, 1024].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    className="btn btn-sm"
                    onClick={() => setQuotaTarget({ ...quotaTarget, quotaMiB: preset })}
                  >
                    {preset} MiB
                  </button>
                ))}
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 6 }}>
                <button type="button" className="btn" onClick={() => setQuotaTarget(null)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={busyId === quotaTarget.user.id}>
                  Save Quota
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {deleteTarget && (
        <ConfirmModal
          title="Delete User Account"
          message={`Permanently delete "${deleteTarget.email}", all their folders, files, version history, and ${deleteTarget.uniqueObjectCount} stored physical object(s)? This cannot be undone.`}
          confirmLabel="Delete Account"
          busy={busyId === deleteTarget.id}
          onConfirm={handleConfirmDelete}
          onCancel={() => setDeleteTarget(null)}
        />
      )}
    </div>
  );
};

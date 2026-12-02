import React, { useState } from 'react';
import { Folder, HardDrive, History, Layers, FileText, ArrowRight } from 'lucide-react';

interface DashboardPreviewProps {
  onGetStarted: () => void;
}

const SAMPLE_FILES = [
  {
    name: 'quarterly-telemetry.csv',
    folder: '/Analytics',
    original: '1.84 MiB',
    compressed: '412.6 KiB',
    saved: '78.1%',
    codec: 'LZW',
    version: 'v3',
  },
  {
    name: 'architecture-notes.md',
    folder: '/Docs',
    original: '128.0 KiB',
    compressed: '54.2 KiB',
    saved: '57.7%',
    codec: 'HUFFMAN',
    version: 'v4',
  },
  {
    name: 'sensor-stream.bin',
    folder: '/Datasets',
    original: '640.0 KiB',
    compressed: '148.0 KiB',
    saved: '76.9%',
    codec: 'RLE',
    version: 'v1',
  },
  {
    name: 'release-bundle.jpg',
    folder: '/Assets',
    original: '920.0 KiB',
    compressed: '920.0 KiB',
    saved: '0.0%',
    codec: 'STORE',
    version: 'v2',
  },
];

export const DashboardPreview: React.FC<DashboardPreviewProps> = ({ onGetStarted }) => {
  const [activeView, setActiveView] = useState<'drive' | 'versions'>('drive');

  return (
    <section id="dashboard-preview" className="sv-section">
      <div className="sv-container">
        <div className="sv-section-head">
          <div className="sv-eyebrow">
            <span className="sv-eyebrow-dot" aria-hidden="true" />
            UNIFIED WORKSPACE PREVIEW
          </div>
          <h2 className="sv-section-title">
            Every Byte Accounted For. Transparently.
          </h2>
          <p className="sv-section-sub">
            Inspect logical size versus physical stored bytes, browse nested folders, verify codec
            selection, and compare immutable file versions from one clean interface.
          </p>
        </div>

        <div className="sv-preview-perspective">
          <div className="sv-preview-frame">
            <div className="sv-preview-topbar">
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <div className="sv-preview-dots" aria-hidden="true">
                  <span />
                  <span />
                  <span />
                </div>
                <strong style={{ fontSize: '0.88rem', color: '#102A43' }}>
                  SmartVault Workspace
                </strong>
              </div>
              <span
                style={{
                  fontSize: '0.74rem',
                  fontWeight: 600,
                  padding: '4px 10px',
                  borderRadius: 999,
                  background: 'rgba(0, 123, 255, 0.08)',
                  color: '#007BFF',
                  border: '1px solid rgba(0, 123, 255, 0.2)',
                }}
              >
                Illustrative Sample Telemetry • Sign in for live data
              </span>
            </div>

            <div className="sv-preview-grid">
              <div className="sv-preview-sidebar">
                <button
                  type="button"
                  className={`sv-preview-nav-item ${activeView === 'drive' ? 'is-active' : ''}`}
                  onClick={() => setActiveView('drive')}
                >
                  <HardDrive size={15} /> My Drive
                </button>
                <button
                  type="button"
                  className={`sv-preview-nav-item ${activeView === 'versions' ? 'is-active' : ''}`}
                  onClick={() => setActiveView('versions')}
                >
                  <History size={15} /> Version History
                </button>

                <div
                  style={{
                    marginTop: 14,
                    padding: 12,
                    borderRadius: 12,
                    background: '#FFFFFF',
                    border: '1px solid #C5D3E0',
                    fontSize: '0.78rem',
                  }}
                >
                  <div style={{ color: '#334E68', marginBottom: 4 }}>Storage Usage (Example)</div>
                  <div style={{ fontWeight: 700, color: '#102A43', fontFamily: 'monospace' }}>
                    1.50 MiB / 100 MiB
                  </div>
                  <div
                    style={{
                      marginTop: 8,
                      height: 6,
                      borderRadius: 999,
                      background: '#E6EFF8',
                      overflow: 'hidden',
                    }}
                  >
                    <div
                      style={{
                        width: '57%',
                        height: '100%',
                        background: 'linear-gradient(90deg, #007BFF, #00C8FF)',
                      }}
                    />
                  </div>
                  <div style={{ marginTop: 6, color: '#007BFF', fontWeight: 600 }}>
                    57.4% total space saved
                  </div>
                </div>
              </div>

              <div style={{ padding: 20 }}>
                {activeView === 'drive' ? (
                  <>
                    <div
                      style={{
                        display: 'grid',
                        gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))',
                        gap: 12,
                        marginBottom: 18,
                      }}
                    >
                      <div style={{ padding: 12, borderRadius: 12, background: '#F5F9FD', border: '1px solid #DDE7F1' }}>
                        <div style={{ fontSize: '0.74rem', color: '#334E68' }}>Original Size (L)</div>
                        <div style={{ fontSize: '1.15rem', fontWeight: 700, marginTop: 4 }}>3.51 MiB</div>
                      </div>
                      <div style={{ padding: 12, borderRadius: 12, background: '#F5F9FD', border: '1px solid #DDE7F1' }}>
                        <div style={{ fontSize: '0.74rem', color: '#334E68' }}>Physical Stored (P)</div>
                        <div style={{ fontSize: '1.15rem', fontWeight: 700, marginTop: 4 }}>1.50 MiB</div>
                      </div>
                      <div style={{ padding: 12, borderRadius: 12, background: '#F5F9FD', border: '1px solid #DDE7F1' }}>
                        <div style={{ fontSize: '0.74rem', color: '#334E68' }}>Space Saved</div>
                        <div style={{ fontSize: '1.15rem', fontWeight: 700, marginTop: 4, color: '#007BFF' }}>
                          2.01 MiB (57.4%)
                        </div>
                      </div>
                    </div>

                    <div style={{ display: 'flex', gap: 8, marginBottom: 14, flexWrap: 'wrap' }}>
                      {['/Analytics', '/Docs', '/Datasets', '/Assets'].map((folder) => (
                        <span
                          key={folder}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 6,
                            padding: '6px 10px',
                            borderRadius: 10,
                            background: '#F4F8FC',
                            border: '1px solid #C5D3E0',
                            fontSize: '0.8rem',
                            fontWeight: 600,
                          }}
                        >
                          <Folder size={13} color="#007BFF" /> {folder}
                        </span>
                      ))}
                    </div>

                    <div style={{ overflowX: 'auto' }}>
                      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.84rem' }}>
                        <thead>
                          <tr style={{ borderBottom: '1px solid #C5D3E0', color: '#334E68', textAlign: 'left' }}>
                            <th style={{ padding: '8px 10px' }}>Recent File</th>
                            <th style={{ padding: '8px 10px' }}>Original</th>
                            <th style={{ padding: '8px 10px' }}>Compressed</th>
                            <th style={{ padding: '8px 10px' }}>Saved</th>
                            <th style={{ padding: '8px 10px' }}>Codec</th>
                            <th style={{ padding: '8px 10px' }}>Version</th>
                          </tr>
                        </thead>
                        <tbody>
                          {SAMPLE_FILES.map((row) => (
                            <tr key={row.name} style={{ borderBottom: '1px solid #E6EFF8' }}>
                              <td style={{ padding: '9px 10px', fontWeight: 600 }}>
                                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                                  <FileText size={14} color="#007BFF" /> {row.name}
                                </span>
                              </td>
                              <td style={{ padding: '9px 10px', fontFamily: 'monospace' }}>{row.original}</td>
                              <td style={{ padding: '9px 10px', fontFamily: 'monospace' }}>{row.compressed}</td>
                              <td style={{ padding: '9px 10px', fontFamily: 'monospace', color: '#007BFF', fontWeight: 600 }}>
                                {row.saved}
                              </td>
                              <td style={{ padding: '9px 10px' }}>
                                <span className="sv-complexity-chip">{row.codec}</span>
                              </td>
                              <td style={{ padding: '9px 10px', fontFamily: 'monospace' }}>{row.version}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                ) : (
                  <div style={{ display: 'grid', gap: 12 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <strong style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <Layers size={16} color="#007BFF" /> Version History: architecture-notes.md
                      </strong>
                      <span className="sv-complexity-chip">LCS Similarity: 88.4%</span>
                    </div>
                    <div style={{ fontFamily: 'monospace', fontSize: '0.82rem', display: 'grid', gap: 6 }}>
                      <div style={{ padding: '8px 12px', borderRadius: 8, background: '#F5F9FD' }}>
                        &nbsp; 1 | SHA-256 deduplication enabled per user
                      </div>
                      <div style={{ padding: '8px 12px', borderRadius: 8, background: 'rgba(239,68,68,0.1)', color: '#991B1B' }}>
                        - 2 | Codec: HUFFMAN only
                      </div>
                      <div style={{ padding: '8px 12px', borderRadius: 8, background: 'rgba(16,185,129,0.12)', color: '#065F46' }}>
                        + 2 | Codec: auto-select smallest of HUFFMAN, LZW, RLE, STORE
                      </div>
                      <div style={{ padding: '8px 12px', borderRadius: 8, background: '#F5F9FD' }}>
                        &nbsp; 3 | Verified exact byte length &amp; checksum before download
                      </div>
                    </div>
                  </div>
                )}

                <div style={{ marginTop: 18, display: 'flex', justifyContent: 'flex-end' }}>
                  <button type="button" className="sv-btn-primary" onClick={onGetStarted}>
                    Open Live Workspace <ArrowRight size={15} />
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};

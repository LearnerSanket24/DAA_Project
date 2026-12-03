import React, { useState } from 'react';
import { Activity, BarChart3, Download, FileDown, FileUp } from 'lucide-react';
import type { LabAnalysisResult, LabBenchmarkResult, SmartVaultApi } from '../api/client.js';
import { formatBytes, formatRatio, triggerBlobDownload } from '../utils/format.js';

interface CompressionLabViewProps {
  api: SmartVaultApi;
}

export const CompressionLabView: React.FC<CompressionLabViewProps> = ({ api }) => {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [codec, setCodec] = useState<'auto' | 'huffman' | 'lzw' | 'rle' | 'store'>('auto');
  const [analysis, setAnalysis] = useState<LabAnalysisResult | null>(null);
  const [benchmark, setBenchmark] = useState<LabBenchmarkResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  function loadSampleFile(kind: 'csv' | 'runs' | 'random') {
    let content: Uint8Array;
    let name: string;
    if (kind === 'csv') {
      const rows = Array.from(
        { length: 250 },
        (_, i) => `${i},smartvault_user_${i % 15},compression_lab,99.5,active\n`
      ).join('');
      content = new TextEncoder().encode(rows);
      name = 'sample-telemetry.csv';
    } else if (kind === 'runs') {
      content = new TextEncoder().encode('AAAAABBBBBCCCCC'.repeat(400));
      name = 'sample-runs.txt';
    } else {
      content = new Uint8Array(8192);
      crypto.getRandomValues(content);
      name = 'sample-random.bin';
    }
    const file = new File([content.buffer as ArrayBuffer], name, { type: 'application/octet-stream' });
    setSelectedFile(file);
    setAnalysis(null);
    setBenchmark(null);
    setError(null);
    setNotice(`Loaded sample "${name}" (${formatBytes(file.size)}) for temporary lab experiments.`);
  }

  async function handleAnalyze() {
    if (!selectedFile) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api.labAnalyze(selectedFile);
      setAnalysis(res.analysis);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Analysis failed');
    } finally {
      setBusy(false);
    }
  }

  async function handleBenchmark() {
    if (!selectedFile) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api.labBenchmark(selectedFile);
      setBenchmark(res.benchmark);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Benchmark failed');
    } finally {
      setBusy(false);
    }
  }

  async function handleCompress() {
    if (!selectedFile) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const { blob, filename, headers } = await api.labCompress(selectedFile, codec);
      const usedCodec = headers.get('X-SmartVault-Codec') ?? codec.toUpperCase();
      const orig = Number(headers.get('X-SmartVault-Original-Bytes') ?? selectedFile.size);
      const stored = Number(headers.get('X-SmartVault-Stored-Bytes') ?? blob.size);
      const ms = headers.get('X-SmartVault-Duration-Ms') ?? '0';
      triggerBlobDownload(blob, filename);
      setNotice(
        `Compressed with ${usedCodec} → "${filename}" (${formatBytes(orig)} → ${formatBytes(stored)} in ${ms} ms; drive quota untouched)`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Compression failed');
    } finally {
      setBusy(false);
    }
  }

  async function handleDecompress(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const { blob, filename, headers } = await api.labDecompress(file);
      const usedCodec = headers.get('X-SmartVault-Codec') ?? 'SVLT';
      const orig = Number(headers.get('X-SmartVault-Original-Bytes') ?? blob.size);
      triggerBlobDownload(blob, filename);
      setNotice(`Decompressed (${usedCodec}) → ${formatBytes(orig)} restored as "${filename}"`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Decompression failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{ display: 'grid', gap: 18 }}>
      <div>
        <h2 style={{ margin: 0 }}>Compression Lab</h2>
        <div className="muted" style={{ fontSize: '0.88rem' }}>
          Temporary C++17 workbench: manual Huffman, LZW, RLE, STORE, byte entropy analysis &amp;
          benchmarking (does not consume cloud drive quota)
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

      <div className="card" style={{ display: 'grid', gap: 14 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <label className="btn btn-primary">
              <FileUp size={15} /> Choose Input File
              <input
                type="file"
                hidden
                onChange={(e) => {
                  const f = e.target.files?.[0] ?? null;
                  e.target.value = '';
                  setSelectedFile(f);
                  setAnalysis(null);
                  setBenchmark(null);
                  setError(null);
                  setNotice(f ? `Selected "${f.name}" (${formatBytes(f.size)})` : null);
                }}
              />
            </label>
            <button type="button" className="btn btn-sm" onClick={() => loadSampleFile('csv')}>
              Sample CSV
            </button>
            <button type="button" className="btn btn-sm" onClick={() => loadSampleFile('runs')}>
              Sample RLE Text
            </button>
            <button type="button" className="btn btn-sm" onClick={() => loadSampleFile('random')}>
              Sample Random
            </button>
          </div>

          <label className="btn">
            <FileDown size={15} /> Decompress .svlt File
            <input type="file" accept=".svlt,application/octet-stream" hidden disabled={busy} onChange={handleDecompress} />
          </label>
        </div>

        <div className="muted" style={{ fontSize: '0.86rem' }}>
          Selected input:{' '}
          <strong style={{ color: 'var(--text)' }}>
            {selectedFile ? `${selectedFile.name} (${formatBytes(selectedFile.size)})` : 'None'}
          </strong>
        </div>

        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
          <button
            type="button"
            className="btn"
            disabled={!selectedFile || busy}
            onClick={handleAnalyze}
          >
            <Activity size={15} /> Analyze Entropy
          </button>
          <button
            type="button"
            className="btn"
            disabled={!selectedFile || busy}
            onClick={handleBenchmark}
          >
            <BarChart3 size={15} /> Benchmark All Codecs
          </button>

          <select
            className="select"
            aria-label="Select codec"
            value={codec}
            onChange={(e) => setCodec(e.target.value as typeof codec)}
          >
            <option value="auto">Auto (Smallest Valid)</option>
            <option value="huffman">Huffman (Unit IV)</option>
            <option value="lzw">LZW (Dictionary)</option>
            <option value="rle">RLE (Run-Length)</option>
            <option value="store">STORE (Raw)</option>
          </select>

          <button
            type="button"
            className="btn btn-primary"
            disabled={!selectedFile || busy}
            onClick={handleCompress}
          >
            <Download size={15} /> Compress &amp; Download
          </button>
        </div>
      </div>

      {analysis && (
        <div className="card" style={{ display: 'grid', gap: 14 }}>
          <h3 style={{ margin: 0 }}>Input Byte Analysis</h3>
          <div className="grid-4">
            <div>
              <div className="muted" style={{ fontSize: '0.78rem' }}>Size</div>
              <div className="mono" style={{ fontSize: '1.2rem', fontWeight: 700 }}>
                {formatBytes(analysis.sizeBytes)}
              </div>
            </div>
            <div>
              <div className="muted" style={{ fontSize: '0.78rem' }}>Distinct Byte Symbols</div>
              <div className="mono" style={{ fontSize: '1.2rem', fontWeight: 700 }}>
                {analysis.distinctSymbols} / 256
              </div>
            </div>
            <div>
              <div className="muted" style={{ fontSize: '0.78rem' }}>Shannon Entropy</div>
              <div className="mono" style={{ fontSize: '1.2rem', fontWeight: 700 }}>
                {analysis.shannonEntropy.toFixed(3)} bits/byte
              </div>
            </div>
            <div>
              <div className="muted" style={{ fontSize: '0.78rem' }}>Repeat Runs (&ge;3)</div>
              <div className="mono" style={{ fontSize: '1.2rem', fontWeight: 700 }}>
                {analysis.repeatRuns}
              </div>
            </div>
          </div>

          <div style={{ display: 'grid', gap: 6 }}>
            <div className="muted" style={{ fontSize: '0.8rem' }}>Top Symbol Frequencies</div>
            {analysis.topFrequencies.slice(0, 8).map((item) => {
              const pct = analysis.sizeBytes > 0 ? (item.count / analysis.sizeBytes) * 100 : 0;
              const charLabel =
                item.byte >= 32 && item.byte <= 126
                  ? `'${String.fromCharCode(item.byte)}'`
                  : `0x${item.byte.toString(16).padStart(2, '0')}`;
              return (
                <div
                  key={item.byte}
                  style={{ display: 'grid', gridTemplateColumns: '80px 1fr 110px', gap: 10, alignItems: 'center' }}
                >
                  <span className="mono" style={{ fontSize: '0.8rem' }}>{charLabel}</span>
                  <div className="progress-track">
                    <div className="progress-fill" style={{ width: `${Math.min(100, pct)}%` }} />
                  </div>
                  <span className="mono muted" style={{ fontSize: '0.78rem', textAlign: 'right' }}>
                    {item.count} ({pct.toFixed(1)}%)
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {benchmark && (
        <div className="card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
            <h3 style={{ margin: 0 }}>Codec Benchmark Results</h3>
            <span className="badge badge-success">Winner: {benchmark.winner}</span>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Codec</th>
                  <th>Original</th>
                  <th>Stored (incl. header)</th>
                  <th>Ratio</th>
                  <th>Savings</th>
                  <th>Duration</th>
                  <th>Round-Trip</th>
                </tr>
              </thead>
              <tbody>
                {benchmark.results.map((r) => (
                  <tr key={r.codec}>
                    <td>
                      <span className={`badge ${r.codec === benchmark.winner ? 'badge-success' : ''}`}>
                        {r.codec}
                      </span>
                    </td>
                    <td className="mono">{formatBytes(r.originalBytes)}</td>
                    <td className="mono">{formatBytes(r.storedBytes)}</td>
                    <td className="mono">{formatRatio(r.originalBytes, r.storedBytes)}</td>
                    <td className="mono" style={{ color: r.savingsPercent > 0 ? '#059669' : undefined }}>
                      {r.savingsPercent.toFixed(2)}%
                    </td>
                    <td className="mono">{r.durationMs.toFixed(3)} ms</td>
                    <td>
                      <span className={`badge ${r.roundTripValid ? 'badge-success' : 'badge-danger'}`}>
                        {r.roundTripValid ? 'VALID' : 'FAILED'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};

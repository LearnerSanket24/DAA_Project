import React, { useMemo, useState } from 'react';
import {
  Binary,
  ArrowUpDown,
  Search,
  Network,
  GitCompare,
  Play,
  RotateCcw,
  Layers,
} from 'lucide-react';

type AlgoTab = 'huffman' | 'mergeSort' | 'binarySearch' | 'dfs' | 'lcs';

const ALGO_TABS: Array<{
  id: AlgoTab;
  title: string;
  paradigm: string;
  complexity: string;
  space: string;
  application: string;
  icon: React.ReactNode;
}> = [
  {
    id: 'huffman',
    title: 'Huffman Coding',
    paradigm: 'Greedy (Unit IV)',
    complexity: 'O(n + k log k)',
    space: 'O(k) auxiliary',
    application:
      'Constructs an optimal prefix-free binary tree from byte frequencies inside the C++17 engine during upload, download, and lab experiments.',
    icon: <Binary size={16} />,
  },
  {
    id: 'mergeSort',
    title: 'Merge Sort',
    paradigm: 'Divide & Conquer (Unit II)',
    complexity: 'O(N log N)',
    space: 'O(N)',
    application:
      'Recursively splits and stably merges My Drive file records by name, original size, upload date, or compression savings without relying on built-in sort.',
    icon: <ArrowUpDown size={16} />,
  },
  {
    id: 'binarySearch',
    title: 'Binary Search',
    paradigm: 'Searching (Unit I)',
    complexity: 'O(log N + r)',
    space: 'O(1) search aux',
    application:
      'Runs lower-bound and upper-bound search over a cached merge-sorted filename index to retrieve every exact match across nested folders.',
    icon: <Search size={16} />,
  },
  {
    id: 'dfs',
    title: 'Depth-First Search',
    paradigm: 'Graph Traversal (Unit I)',
    complexity: 'O(V + E + F)',
    space: 'O(V)',
    application:
      'Traverses owner-scoped folder trees to reject cyclic folder moves, compute recursive logical size, build safe ZIP exports, and prune unreferenced objects.',
    icon: <Network size={16} />,
  },
  {
    id: 'lcs',
    title: 'Longest Common Subsequence',
    paradigm: 'Dynamic Programming (Unit III)',
    complexity: 'O(mn)',
    space: 'O(mn)',
    application:
      'Compares two restored UTF-8 text versions line by line to compute similarity percentage and highlight unchanged, inserted, and deleted lines.',
    icon: <GitCompare size={16} />,
  },
];

const HUFFMAN_STEPS = [
  {
    label: 'Step 1: Count byte frequencies & initialize min-heap leaves',
    nodes: [
      { label: "'E' (5)", code: '—' },
      { label: "'C' (7)", code: '—' },
      { label: "'B' (12)", code: '—' },
      { label: "'A' (24)", code: '—' },
    ],
    mergeInfo: 'Lowest two nodes: E(5) and C(7)',
  },
  {
    label: 'Step 2: Merge E(5) + C(7) → Node(12)',
    nodes: [
      { label: 'EC (12)', code: 'E:00, C:01' },
      { label: "'B' (12)", code: '—' },
      { label: "'A' (24)", code: '—' },
    ],
    mergeInfo: 'Next lowest pair: EC(12) and B(12)',
  },
  {
    label: 'Step 3: Merge EC(12) + B(12) → Node(24)',
    nodes: [
      { label: 'ECB (24)', code: 'prefix 0' },
      { label: "'A' (24)", code: 'prefix 1' },
    ],
    mergeInfo: 'Final pair: ECB(24) and A(24)',
  },
  {
    label: 'Step 4: Complete canonical prefix codebook assigned',
    nodes: [
      { label: "'A' (24)", code: '1 (1 bit)' },
      { label: "'B' (12)", code: '01 (2 bits)' },
      { label: "'C' (7)", code: '001 (3 bits)' },
      { label: "'E' (5)", code: '000 (3 bits)' },
    ],
    mergeInfo: 'Prefix-free tree complete — zero ambiguity on decode.',
  },
];

const SORT_FILES = [
  { name: 'report.pdf', size: 420 },
  { name: 'archive.csv', size: 120 },
  { name: 'notes.txt', size: 280 },
  { name: 'schema.sql', size: 95 },
];

const SORTED_INDEX = ['archive.csv', 'design.md', 'notes.txt', 'report.pdf', 'report.pdf', 'schema.sql'];

const DFS_NODES = [
  { id: 'root', label: '/Projects', depth: 0, size: '12 KiB' },
  { id: 'daa', label: '/Projects/DAA', depth: 1, size: '48 KiB' },
  { id: 'lab', label: '/Projects/DAA/Lab', depth: 2, size: '18 KiB' },
  { id: 'docs', label: '/Projects/Docs', depth: 1, size: '24 KiB' },
];

const LCS_LINES = [
  { type: 'unchanged' as const, text: 'codec = autoSelect(HUFFMAN, LZW, RLE);' },
  { type: 'deleted' as const, text: 'quotaLimit = 50 * MiB;' },
  { type: 'inserted' as const, text: 'quotaLimit = 100 * MiB; // configurable' },
  { type: 'unchanged' as const, text: 'verifySha256(restoredBytes);' },
];

export const AlgorithmShowcase: React.FC = () => {
  const [active, setActive] = useState<AlgoTab>('huffman');
  const [huffStep, setHuffStep] = useState(0);
  const [mergePhase, setMergePhase] = useState<0 | 1 | 2>(0);
  const [searchTarget, setSearchTarget] = useState('report.pdf');
  const [searchStep, setSearchStep] = useState<0 | 1 | 2>(2);
  const [dfsStep, setDfsStep] = useState(4);
  const [lcsFilter, setLcsFilter] = useState<'all' | 'changes'>('all');

  const currentMeta = useMemo(
    () => ALGO_TABS.find((t) => t.id === active)!,
    [active]
  );

  const mergeDisplay = useMemo(() => {
    if (mergePhase === 0) {
      return [
        [SORT_FILES[0]],
        [SORT_FILES[1]],
        [SORT_FILES[2]],
        [SORT_FILES[3]],
      ];
    }
    if (mergePhase === 1) {
      return [
        [SORT_FILES[1], SORT_FILES[0]],
        [SORT_FILES[3], SORT_FILES[2]],
      ];
    }
    return [[SORT_FILES[3], SORT_FILES[1], SORT_FILES[2], SORT_FILES[0]]];
  }, [mergePhase]);

  const binaryBounds = useMemo(() => {
    const idx = SORTED_INDEX.indexOf(searchTarget);
    if (searchStep === 0) return { lo: 0, mid: 2, hi: 5 };
    if (searchStep === 1) return { lo: idx >= 3 ? 3 : 0, mid: idx >= 3 ? 4 : 1, hi: idx >= 3 ? 5 : 2 };
    return {
      lo: Math.max(0, idx),
      mid: Math.max(0, idx),
      hi: SORTED_INDEX.lastIndexOf(searchTarget),
    };
  }, [searchTarget, searchStep]);

  return (
    <section id="algorithms" className="sv-section sv-section-white">
      <div className="sv-container">
        <div className="sv-section-head">
          <div className="sv-eyebrow">
            <span className="sv-eyebrow-dot" aria-hidden="true" />
            REAL SYLLABUS INTEGRATIONS
          </div>
          <h2 className="sv-section-title">
            Powered by Algorithms. Built for Efficiency.
          </h2>
          <p className="sv-section-sub">
            Every workflow inside SmartVault executes explicit, complexity-bounded DAA algorithms
            rather than isolated visualizations — supported by LZW and RLE lossless codecs.
          </p>
        </div>

        <div className="sv-algo-tabs" role="tablist" aria-label="DAA Algorithms">
          {ALGO_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active === tab.id}
              className={`sv-algo-tab ${active === tab.id ? 'is-active' : ''}`}
              onClick={() => setActive(tab.id)}
            >
              {tab.icon}
              <span>{tab.title}</span>
            </button>
          ))}
        </div>

        <div className="sv-algo-stage" role="tabpanel">
          <div className="sv-algo-meta">
            <div>
              <div style={{ fontSize: '0.78rem', fontWeight: 700, color: '#007BFF', textTransform: 'uppercase', letterSpacing: '0.08em' }}>
                {currentMeta.paradigm}
              </div>
              <h3 style={{ margin: '6px 0 10px', fontSize: '1.55rem', color: '#102A43' }}>
                {currentMeta.title}
              </h3>
              <p style={{ margin: 0, lineHeight: 1.6, color: '#334E68', fontSize: '0.95rem' }}>
                {currentMeta.application}
              </p>
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              <span className="sv-complexity-chip">Time: {currentMeta.complexity}</span>
              <span className="sv-complexity-chip">Space: {currentMeta.space}</span>
            </div>

            <div
              style={{
                marginTop: 'auto',
                padding: '12px 14px',
                borderRadius: 12,
                background: '#F5F9FD',
                border: '1px solid #C5D3E0',
                fontSize: '0.82rem',
                color: '#334E68',
              }}
            >
              <strong style={{ color: '#102A43', display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
                <Layers size={14} color="#007BFF" /> Supporting Codecs Preserved
              </strong>
              LZW (9–12 bit dictionary) and PackBits-style RLE run alongside Huffman in the C++17
              engine, with automatic STORE fallback whenever compression does not reduce size.
            </div>
          </div>

          {/* Interactive Compact Visualization */}
          <div className="sv-algo-viz">
            {active === 'huffman' && (
              <>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                  <strong style={{ fontSize: '0.88rem', color: '#102A43' }}>
                    {HUFFMAN_STEPS[huffStep].label}
                  </strong>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button
                      type="button"
                      className="sv-btn-secondary"
                      style={{ padding: '6px 12px', fontSize: '0.8rem' }}
                      onClick={() => setHuffStep((s) => (s + 1) % HUFFMAN_STEPS.length)}
                    >
                      <Play size={13} /> Step
                    </button>
                    <button
                      type="button"
                      className="sv-btn-ghost"
                      style={{ padding: '6px 10px', fontSize: '0.8rem' }}
                      onClick={() => setHuffStep(0)}
                    >
                      <RotateCcw size={13} />
                    </button>
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: 10 }}>
                  {HUFFMAN_STEPS[huffStep].nodes.map((node) => (
                    <div
                      key={node.label}
                      style={{
                        background: '#FFFFFF',
                        border: '1px solid #C5D3E0',
                        borderRadius: 12,
                        padding: 12,
                        textAlign: 'center',
                      }}
                    >
                      <div style={{ fontWeight: 700, color: '#102A43', fontSize: '0.9rem' }}>
                        {node.label}
                      </div>
                      <div style={{ fontSize: '0.76rem', color: '#007BFF', marginTop: 4, fontFamily: 'monospace' }}>
                        {node.code}
                      </div>
                    </div>
                  ))}
                </div>

                <div style={{ fontSize: '0.8rem', color: '#334E68' }}>
                  {HUFFMAN_STEPS[huffStep].mergeInfo}
                </div>
              </>
            )}

            {active === 'mergeSort' && (
              <>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                  <strong style={{ fontSize: '0.88rem', color: '#102A43' }}>
                    {mergePhase === 0
                      ? 'Phase 1: Split into single-element runs'
                      : mergePhase === 1
                        ? 'Phase 2: Pairwise stable merge by size'
                        : 'Phase 3: Final sorted My Drive list'}
                  </strong>
                  <button
                    type="button"
                    className="sv-btn-secondary"
                    style={{ padding: '6px 12px', fontSize: '0.8rem' }}
                    onClick={() => setMergePhase((p) => ((p + 1) % 3) as 0 | 1 | 2)}
                  >
                    <Play size={13} /> Advance Phase
                  </button>
                </div>

                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
                  {mergeDisplay.map((group, gIdx) => (
                    <div
                      key={gIdx}
                      style={{
                        flex: '1 1 180px',
                        background: '#FFFFFF',
                        border: '1px solid #409EFF',
                        borderRadius: 12,
                        padding: 10,
                        display: 'grid',
                        gap: 6,
                      }}
                    >
                      {group.map((item) => (
                        <div
                          key={item.name}
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            padding: '6px 10px',
                            borderRadius: 8,
                            background: '#F0F5FA',
                            fontSize: '0.82rem',
                          }}
                        >
                          <span style={{ fontWeight: 600 }}>{item.name}</span>
                          <span style={{ fontFamily: 'monospace', color: '#007BFF' }}>{item.size} KiB</span>
                        </div>
                      ))}
                    </div>
                  ))}
                </div>
              </>
            )}

            {active === 'binarySearch' && (
              <>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                  <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                    <span style={{ fontSize: '0.82rem', fontWeight: 600 }}>Target:</span>
                    {['report.pdf', 'archive.csv', 'notes.txt'].map((name) => (
                      <button
                        key={name}
                        type="button"
                        className={searchTarget === name ? 'sv-btn-primary' : 'sv-btn-secondary'}
                        style={{ padding: '5px 10px', fontSize: '0.78rem' }}
                        onClick={() => {
                          setSearchTarget(name);
                          setSearchStep(0);
                        }}
                      >
                        {name}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    className="sv-btn-secondary"
                    style={{ padding: '6px 12px', fontSize: '0.8rem' }}
                    onClick={() => setSearchStep((s) => ((s + 1) % 3) as 0 | 1 | 2)}
                  >
                    <Play size={13} /> Narrow Bounds
                  </button>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(110px, 1fr))', gap: 8 }}>
                  {SORTED_INDEX.map((item, idx) => {
                    const inWindow = idx >= binaryBounds.lo && idx <= binaryBounds.hi;
                    const isMatch = searchStep === 2 && item === searchTarget;
                    return (
                      <div
                        key={`${item}-${idx}`}
                        style={{
                          padding: '10px 8px',
                          borderRadius: 10,
                          textAlign: 'center',
                          fontSize: '0.78rem',
                          fontFamily: 'monospace',
                          background: isMatch ? '#007BFF' : inWindow ? '#FFFFFF' : '#E8EFF7',
                          color: isMatch ? '#FFFFFF' : inWindow ? '#102A43' : '#7B93AC',
                          border: `1px solid ${isMatch ? '#007BFF' : inWindow ? '#409EFF' : '#C5D3E0'}`,
                          fontWeight: isMatch ? 700 : 500,
                        }}
                      >
                        [{idx}] {item}
                      </div>
                    );
                  })}
                </div>

                <div style={{ fontSize: '0.8rem', color: '#334E68', fontFamily: 'monospace' }}>
                  lowerBound={binaryBounds.lo}, mid={binaryBounds.mid}, upperBound={binaryBounds.hi}
                  {searchStep === 2 && searchTarget === 'report.pdf'
                    ? ' → returns 2 exact matches across folders'
                    : ''}
                </div>
              </>
            )}

            {active === 'dfs' && (
              <>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <strong style={{ fontSize: '0.88rem', color: '#102A43' }}>
                    Owner-Scoped Folder Subtree Traversal (Visited: {dfsStep}/4)
                  </strong>
                  <button
                    type="button"
                    className="sv-btn-secondary"
                    style={{ padding: '6px 12px', fontSize: '0.8rem' }}
                    onClick={() => setDfsStep((s) => (s >= 4 ? 1 : s + 1))}
                  >
                    <Play size={13} /> Step DFS
                  </button>
                </div>

                <div style={{ display: 'grid', gap: 8 }}>
                  {DFS_NODES.map((node, idx) => {
                    const visited = idx < dfsStep;
                    return (
                      <div
                        key={node.id}
                        style={{
                          marginLeft: node.depth * 22,
                          padding: '9px 12px',
                          borderRadius: 10,
                          background: visited ? '#FFFFFF' : '#EBF2F9',
                          border: `1px solid ${visited ? '#007BFF' : '#C5D3E0'}`,
                          display: 'flex',
                          justifyContent: 'space-between',
                          fontSize: '0.83rem',
                        }}
                      >
                        <span style={{ fontFamily: 'monospace', fontWeight: visited ? 700 : 500 }}>
                          {visited ? '● ' : '○ '}
                          {node.label}
                        </span>
                        <span style={{ color: '#007BFF', fontFamily: 'monospace' }}>{node.size}</span>
                      </div>
                    );
                  })}
                </div>
              </>
            )}

            {active === 'lcs' && (
              <>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                  <strong style={{ fontSize: '0.88rem', color: '#102A43' }}>
                    v1 → v2 Text Diff (Similarity: 66.7%)
                  </strong>
                  <button
                    type="button"
                    className="sv-btn-secondary"
                    style={{ padding: '6px 12px', fontSize: '0.8rem' }}
                    onClick={() => setLcsFilter((f) => (f === 'all' ? 'changes' : 'all'))}
                  >
                    {lcsFilter === 'all' ? 'Show Changed Lines Only' : 'Show All Lines'}
                  </button>
                </div>

                <div style={{ display: 'grid', gap: 6, fontFamily: 'monospace', fontSize: '0.8rem' }}>
                  {LCS_LINES.filter((l) => lcsFilter === 'all' || l.type !== 'unchanged').map(
                    (line, idx) => (
                      <div
                        key={idx}
                        style={{
                          padding: '8px 10px',
                          borderRadius: 8,
                          background:
                            line.type === 'inserted'
                              ? 'rgba(16, 185, 129, 0.14)'
                              : line.type === 'deleted'
                                ? 'rgba(239, 68, 68, 0.12)'
                                : '#FFFFFF',
                          color:
                            line.type === 'inserted'
                              ? '#065F46'
                              : line.type === 'deleted'
                                ? '#991B1B'
                                : '#334E68',
                          border: '1px solid rgba(197, 211, 224, 0.85)',
                        }}
                      >
                        {line.type === 'inserted' ? '+ ' : line.type === 'deleted' ? '- ' : '  '}
                        {line.text}
                      </div>
                    )
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </section>
  );
};

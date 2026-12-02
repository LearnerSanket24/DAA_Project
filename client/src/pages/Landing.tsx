import React, { Component, Suspense, lazy, useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import {
  CheckCircle2,
  Cpu,
  FolderTree,
  GitCompare,
  Lock,
  ShieldCheck,
  UploadCloud,
} from 'lucide-react';
import { AlgorithmShowcase } from '../components/landing/AlgorithmShowcase.js';
import type { CityTooltipInfo } from '../components/landing/cityShared.js';
import { DashboardPreview } from '../components/landing/DashboardPreview.js';
import { FinalCTA } from '../components/landing/FinalCTA.js';
import { Footer } from '../components/landing/Footer.js';
import { Hero } from '../components/landing/Hero.js';
import { Navbar } from '../components/landing/Navbar.js';
import { SceneFallback } from '../components/landing/SceneFallback.js';
import { useDevicePerformance } from '../hooks/useDevicePerformance.js';
import '../styles/landing.css';

gsap.registerPlugin(ScrollTrigger);

const LazyCloudCity = lazy(() => import('../components/landing/CloudCity.js'));

interface SceneErrorBoundaryState {
  hasError: boolean;
}

class SceneErrorBoundary extends Component<
  { children: React.ReactNode },
  SceneErrorBoundaryState
> {
  state: SceneErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): SceneErrorBoundaryState {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) {
      return <SceneFallback reason="unsupported" />;
    }
    return this.props.children;
  }
}

interface LandingProps {
  onNavigateAuth: (mode: 'login' | 'register') => void;
}

export const Landing: React.FC<LandingProps> = ({ onNavigateAuth }) => {
  const perf = useDevicePerformance();
  const trackRef = useRef<HTMLDivElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const scrollProgressRef = useRef(0);

  const [isSceneVisible, setIsSceneVisible] = useState(true);
  const [tooltip, setTooltip] = useState<CityTooltipInfo | null>(null);
  const [activeSection, setActiveSection] = useState('hero');

  // Pause 3D rendering when user scrolls past the 3D storytelling track
  useEffect(() => {
    const el = trackRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;

    const observer = new IntersectionObserver(
      (entries) => {
        setIsSceneVisible(entries[0]?.isIntersecting ?? true);
      },
      { threshold: 0.02 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // GSAP ScrollTrigger drives smooth 3D camera progress & active section highlighting
  useEffect(() => {
    const track = trackRef.current;
    if (!track) return;

    const ctx = gsap.context(() => {
      ScrollTrigger.create({
        trigger: track,
        start: 'top top',
        end: 'bottom bottom',
        scrub: perf.reducedMotion ? false : 0.6,
        onUpdate: (self) => {
          scrollProgressRef.current = self.progress;
        },
      });

      const sectionIds = [
        'hero',
        'story-upload',
        'story-compression',
        'story-storage',
        'story-management',
        'story-versions',
        'story-cta',
        'algorithms',
        'dashboard-preview',
      ];

      sectionIds.forEach((id) => {
        const el = document.getElementById(id);
        if (!el) return;
        ScrollTrigger.create({
          trigger: el,
          start: 'top center',
          end: 'bottom center',
          onEnter: () => setActiveSection(id),
          onEnterBack: () => setActiveSection(id),
        });
      });
    }, track);

    return () => ctx.revert();
  }, [perf.reducedMotion]);

  function handleExplore() {
    const el = document.getElementById('story-upload');
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  return (
    <div className="sv-landing">
      <Navbar
        activeSection={activeSection}
        onSignIn={() => onNavigateAuth('login')}
        onGetStarted={() => onNavigateAuth('register')}
      />

      {tooltip && (
        <div
          className="sv-3d-tooltip"
          style={{
            left: Math.min(window.innerWidth - 280, tooltip.x + 14),
            top: Math.max(84, tooltip.y - 24),
          }}
        >
          <div className="sv-3d-tooltip-title">{tooltip.title}</div>
          <div>{tooltip.subtitle}</div>
        </div>
      )}

      {/* Continuous Scroll-Driven 3D Digital City Storytelling Band */}
      <div ref={trackRef} className="sv-3d-track">
        <div ref={viewportRef} className="sv-3d-viewport">
          <div className="sv-canvas-layer">
            {perf.webglSupported ? (
              <SceneErrorBoundary>
                <Suspense fallback={<SceneFallback reason="loading" />}>
                  <LazyCloudCity
                    scrollProgressRef={scrollProgressRef}
                    performance={perf}
                    isVisible={isSceneVisible}
                    onHoverChange={setTooltip}
                  />
                </Suspense>
              </SceneErrorBoundary>
            ) : (
              <SceneFallback reason="unsupported" />
            )}
          </div>
        </div>

        <div className="sv-story-sections">
          <Hero
            onGetStarted={() => onNavigateAuth('register')}
            onExplore={handleExplore}
            reducedMotion={perf.reducedMotion}
          />

          {/* Section 1 — Upload */}
          <section id="story-upload" className="sv-chapter">
            <div className="sv-chapter-panel">
              <div className="sv-chapter-step">01 • UPLOAD &amp; INGESTION</div>
              <h2 className="sv-chapter-title">Your files. One intelligent destination.</h2>
              <p className="sv-chapter-body">
                Documents, images, archives, and source code stream into isolated staging buffers,
                where SHA-256 fingerprints are computed before touching physical storage.
              </p>
              <div className="sv-pill-list">
                <div className="sv-pill-item">
                  <UploadCloud size={16} color="#007BFF" /> Multi-file parallel upload with live progress
                </div>
                <div className="sv-pill-item">
                  <CheckCircle2 size={16} color="#007BFF" /> Same-user duplicate detection before storage commit
                </div>
              </div>
            </div>
          </section>

          {/* Section 2 — Compression */}
          <section id="story-compression" className="sv-chapter align-right">
            <div className="sv-chapter-panel">
              <div className="sv-chapter-step">02 • LOSSLESS COMPRESSION CHAMBER</div>
              <h2 className="sv-chapter-title">Smallest valid representation. Zero byte loss.</h2>
              <p className="sv-chapter-body">
                Every new object is benchmarked across our C++17 engine and round-trip verified before
                commit. If no codec reduces size below the original, raw STORE is selected automatically.
              </p>

              <div className="sv-pill-list">
                <div className="sv-pill-item">
                  <Cpu size={16} color="#007BFF" /> Huffman Coding • LZW • Run-Length Encoding (RLE)
                </div>
              </div>

              <div className="sv-example-box">
                <div className="sv-example-label">Illustrative Example (Not Live Telemetry)</div>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                  <span>Original CSV Payload</span>
                  <strong style={{ fontFamily: 'monospace' }}>1,024 KiB</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', color: '#007BFF' }}>
                  <span>Selected Codec Output (LZW + Header)</span>
                  <strong style={{ fontFamily: 'monospace' }}>264 KiB (74.2% saved)</strong>
                </div>
              </div>
            </div>
          </section>

          {/* Section 3 — Cloud Storage */}
          <section id="story-storage" className="sv-chapter">
            <div className="sv-chapter-panel">
              <div className="sv-chapter-step">03 • PRIVATE CLOUD STORAGE</div>
              <h2 className="sv-chapter-title">Owner-scoped vault with verified retrieval.</h2>
              <p className="sv-chapter-body">
                Encoded payloads reside in a private object bucket with PostgreSQL metadata transactions
                and strict per-user access controls.
              </p>
              <div className="sv-pill-list">
                <div className="sv-pill-item">
                  <Lock size={16} color="#007BFF" /> Private cloud storage &amp; owner-only isolation
                </div>
                <div className="sv-pill-item">
                  <ShieldCheck size={16} color="#007BFF" /> Intelligent duplicate detection &amp; quota tracking
                </div>
                <div className="sv-pill-item">
                  <CheckCircle2 size={16} color="#007BFF" /> SHA-256 integrity check on every retrieval
                </div>
              </div>
            </div>
          </section>

          {/* Section 4 — Intelligent File Management */}
          <section id="story-management" className="sv-chapter align-right">
            <div className="sv-chapter-panel">
              <div className="sv-chapter-step">04 • INTELLIGENT FILE MANAGEMENT</div>
              <h2 className="sv-chapter-title">Organized by explicit algorithms.</h2>
              <p className="sv-chapter-body">
                Navigate deep folder hierarchies, locate duplicate filenames across directories, and
                sort large drives with bounded complexity.
              </p>
              <div className="sv-pill-list">
                <div className="sv-pill-item">
                  <FolderTree size={16} color="#007BFF" /> Merge Sort for stable multi-field ordering
                </div>
                <div className="sv-pill-item">
                  <FolderTree size={16} color="#007BFF" /> Binary Search over cached filename index
                </div>
                <div className="sv-pill-item">
                  <FolderTree size={16} color="#007BFF" /> DFS cycle prevention, recursive size &amp; ZIP export
                </div>
              </div>
            </div>
          </section>

          {/* Section 5 — Version Control */}
          <section id="story-versions" className="sv-chapter">
            <div className="sv-chapter-panel">
              <div className="sv-chapter-step">05 • VERSION CONTROL &amp; LCS DIFF</div>
              <h2 className="sv-chapter-title">Every text revision compared line by line.</h2>
              <p className="sv-chapter-body">
                SmartVault retains immutable version snapshots and runs line-level Longest Common
                Subsequence dynamic programming to highlight unchanged, inserted, and deleted lines.
              </p>
              <div className="sv-pill-list">
                <div className="sv-pill-item">
                  <GitCompare size={16} color="#007BFF" /> Safe UTF-8 diffing &amp; one-click version restore
                </div>
              </div>
            </div>
          </section>

          {/* Section 6 — Final CTA */}
          <FinalCTA onStartUsing={() => onNavigateAuth('register')} />
        </div>
      </div>

      {/* Section 7 — Dedicated Algorithm Showcase */}
      <AlgorithmShowcase />

      {/* Section 8 — Product Dashboard Preview */}
      <DashboardPreview onGetStarted={() => onNavigateAuth('register')} />

      <Footer
        onSignIn={() => onNavigateAuth('login')}
        onGetStarted={() => onNavigateAuth('register')}
      />
    </div>
  );
};

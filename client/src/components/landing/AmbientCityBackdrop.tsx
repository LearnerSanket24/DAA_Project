import React, { Component, Suspense, lazy, useEffect, useRef } from 'react';
import { useDevicePerformance } from '../../hooks/useDevicePerformance.js';
import { SceneFallback } from './SceneFallback.js';

const LazyCloudCity = lazy(() => import('./CloudCity.js'));

class BackdropErrorBoundary extends Component<
  { children: React.ReactNode },
  { hasError: boolean }
> {
  state = { hasError: false };

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) {
      return <SceneFallback reason="unsupported" />;
    }
    return this.props.children;
  }
}

interface AmbientCityBackdropProps {
  enabled?: boolean;
  progress?: number;
  softOverlayOpacity?: number;
}

/**
 * Shared light 3D Cloud Storage Digital City backdrop for Auth and Workspace pages.
 */
export const AmbientCityBackdrop: React.FC<AmbientCityBackdropProps> = ({
  enabled = true,
  progress = 0.14,
  softOverlayOpacity = 0.56,
}) => {
  const perf = useDevicePerformance();
  const scrollProgressRef = useRef(progress);

  useEffect(() => {
    scrollProgressRef.current = progress;
  }, [progress]);

  return (
    <div className="sv-ambient-backdrop" aria-hidden="true">
      {enabled && perf.webglSupported && !perf.reducedMotion ? (
        <BackdropErrorBoundary>
          <Suspense fallback={<SceneFallback reason="unsupported" />}>
            <LazyCloudCity
              scrollProgressRef={scrollProgressRef}
              performance={{
                ...perf,
                enablePostprocessing: false,
                particleCount: Math.min(perf.particleCount, 18),
              }}
              isVisible
              onHoverChange={() => undefined}
            />
          </Suspense>
        </BackdropErrorBoundary>
      ) : (
        <SceneFallback reason="unsupported" />
      )}
      <div
        className="sv-ambient-veil"
        style={{ background: `rgba(240, 245, 250, ${softOverlayOpacity})` }}
      />
    </div>
  );
};

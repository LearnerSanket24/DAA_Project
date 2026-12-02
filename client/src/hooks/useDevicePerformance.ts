import { useEffect, useState } from 'react';

export type DeviceTier = 'desktop' | 'tablet' | 'mobile';

export interface DevicePerformanceProfile {
  webglSupported: boolean;
  reducedMotion: boolean;
  tier: DeviceTier;
  dpr: [number, number];
  particleCount: number;
  enablePostprocessing: boolean;
  enableShadows: boolean;
}

function detectWebGLSupport(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return false;
  }
  try {
    const canvas = document.createElement('canvas');
    const gl =
      canvas.getContext('webgl2', { failIfMajorPerformanceCaveat: false }) ||
      canvas.getContext('webgl', { failIfMajorPerformanceCaveat: false }) ||
      canvas.getContext('experimental-webgl');
    return Boolean(gl);
  } catch {
    return false;
  }
}

function computeProfile(): DevicePerformanceProfile {
  if (typeof window === 'undefined') {
    return {
      webglSupported: false,
      reducedMotion: false,
      tier: 'desktop',
      dpr: [1, 1.5],
      particleCount: 28,
      enablePostprocessing: false,
      enableShadows: false,
    };
  }

  const width = window.innerWidth;
  const tier: DeviceTier = width >= 1024 ? 'desktop' : width >= 768 ? 'tablet' : 'mobile';
  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  const webglSupported = detectWebGLSupport();

  const nav = navigator as Navigator & { deviceMemory?: number };
  const cores = nav.hardwareConcurrency ?? 4;
  const memory = nav.deviceMemory ?? 4;
  const lowEnd = cores <= 2 || memory <= 2;

  if (tier === 'mobile' || lowEnd) {
    return {
      webglSupported,
      reducedMotion,
      tier,
      dpr: [1, 1.25],
      particleCount: 14,
      enablePostprocessing: false,
      enableShadows: false,
    };
  }

  if (tier === 'tablet') {
    return {
      webglSupported,
      reducedMotion,
      tier,
      dpr: [1, 1.5],
      particleCount: 24,
      enablePostprocessing: false,
      enableShadows: true,
    };
  }

  return {
    webglSupported,
    reducedMotion,
    tier,
    dpr: [1, 2],
    particleCount: 44,
    enablePostprocessing: !reducedMotion,
    enableShadows: true,
  };
}

export function useDevicePerformance(): DevicePerformanceProfile {
  const [profile, setProfile] = useState<DevicePerformanceProfile>(() => computeProfile());

  useEffect(() => {
    const update = () => setProfile(computeProfile());
    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    window.addEventListener('resize', update);
    mq?.addEventListener?.('change', update);
    return () => {
      window.removeEventListener('resize', update);
      mq?.removeEventListener?.('change', update);
    };
  }, []);

  return profile;
}

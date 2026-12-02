import React, { useEffect, useMemo, useState } from 'react';
import { Canvas } from '@react-three/fiber';
import { ContactShadows, Environment, Lightformer } from '@react-three/drei';
import { Bloom, EffectComposer } from '@react-three/postprocessing';
import type { DevicePerformanceProfile } from '../../hooks/useDevicePerformance.js';
import { CameraController } from './CameraController.js';
import {
  type CityTooltipInfo,
  createCityMaterials,
  disposeCityMaterials,
} from './cityShared.js';
import { CompressionChamber } from './CompressionChamber.js';
import { DataHighway } from './DataHighway.js';
import { DataPackets } from './DataPackets.js';
import { GlassCloud } from './GlassCloud.js';
import { SceneFallback } from './SceneFallback.js';
import { ServerTower } from './ServerTower.js';

interface CloudCityProps {
  scrollProgressRef: React.MutableRefObject<number>;
  performance: DevicePerformanceProfile;
  isVisible: boolean;
  onHoverChange: (info: CityTooltipInfo | null) => void;
}

const TOWER_SPECS = [
  {
    pos: [-3.4, 0, -1.6] as [number, number, number],
    height: 4.8,
    title: 'Primary Storage Tower A',
    subtitle: 'Owner-scoped encrypted payload vault with atomic quota accounting.',
  },
  {
    pos: [3.2, 0, -2.8] as [number, number, number],
    height: 5.6,
    title: 'SHA-256 Deduplication Node',
    subtitle: 'Reuses identical ready objects per user with zero extra physical bytes.',
  },
  {
    pos: [5.4, 0, -1.4] as [number, number, number],
    height: 3.7,
    title: 'Integrity Verifier Tower',
    subtitle: 'Validates byte length & SHA-256 before serving every download.',
  },
  {
    pos: [-1.8, 0, 4.4] as [number, number, number],
    height: 3.4,
    title: 'Ingestion Gateway Tower',
    subtitle: 'Streams multi-file uploads into isolated temporary staging buffers.',
  },
  {
    pos: [1.6, 0, -5.8] as [number, number, number],
    height: 4.3,
    title: 'Version Snapshot Vault',
    subtitle: 'Retains immutable monotonic file versions for instant LCS diff & restore.',
  },
  {
    pos: [-6.4, 0, 3.2] as [number, number, number],
    height: 3.1,
    title: 'Edge Routing Tower',
    subtitle: 'Enforces Bearer session verification and rate-limited API access.',
  },
];

export const CloudCity: React.FC<CloudCityProps> = ({
  scrollProgressRef,
  performance,
  isVisible,
  onHoverChange,
}) => {
  const [contextLost, setContextLost] = useState(false);
  const materials = useMemo(() => createCityMaterials(), []);

  useEffect(() => {
    return () => {
      disposeCityMaterials(materials);
    };
  }, [materials]);

  if (contextLost) {
    return <SceneFallback reason="unsupported" />;
  }

  return (
    <Canvas
      shadows={performance.enableShadows}
      dpr={performance.dpr}
      frameloop={isVisible ? 'always' : 'demand'}
      camera={{ position: [12.5, 9.6, 13.5], fov: 36, near: 0.5, far: 120 }}
      gl={{
        antialias: true,
        powerPreference: 'high-performance',
        alpha: false,
      }}
      onCreated={({ gl }) => {
        gl.domElement.addEventListener('webglcontextlost', (e) => {
          e.preventDefault();
          setContextLost(true);
        });
      }}
    >
      <color attach="background" args={['#F0F5FA']} />
      <fog attach="fog" args={['#F0F5FA', 22, 54]} />

      {/* Studio Procedural Lighting (zero external HDRI dependencies) */}
      <hemisphereLight args={['#ffffff', '#d2e2f2', 1.1]} />
      <directionalLight
        position={[14, 22, 12]}
        intensity={1.65}
        color="#ffffff"
        castShadow={performance.enableShadows}
        shadow-mapSize-width={1024}
        shadow-mapSize-height={1024}
        shadow-camera-near={2}
        shadow-camera-far={50}
        shadow-camera-left={-14}
        shadow-camera-right={14}
        shadow-camera-top={14}
        shadow-camera-bottom={-14}
        shadow-bias={-0.0004}
      />
      <directionalLight position={[-12, 10, -10]} intensity={0.65} color="#7dd3fc" />

      <Environment resolution={128}>
        <Lightformer
          form="rect"
          intensity={1.8}
          position={[0, 12, 0]}
          rotation={[Math.PI / 2, 0, 0]}
          scale={[20, 20, 1]}
          color="#ffffff"
        />
        <Lightformer
          form="rect"
          intensity={1.4}
          position={[12, 5, 10]}
          rotation={[0, -Math.PI / 4, 0]}
          scale={[10, 6, 1]}
          color="#e0f2fe"
        />
        <Lightformer
          form="rect"
          intensity={1.1}
          position={[-12, 4, -8]}
          rotation={[0, Math.PI / 3, 0]}
          scale={[10, 6, 1]}
          color="#bae6fd"
        />
      </Environment>

      {/* Architectural Ground Plane & Stepped Plinths */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.02, 0]} receiveShadow>
        <planeGeometry args={[90, 90]} />
        <meshStandardMaterial color="#F0F5FA" roughness={0.85} metalness={0.05} />
      </mesh>
      <gridHelper args={[44, 22, '#c5d3e0', '#dde7f1']} position={[0, 0.005, 0]} />

      {/* Central Stepped Architectural Platform */}
      <mesh position={[0, 0.08, 0]} material={materials.plinthWhite} receiveShadow>
        <boxGeometry args={[17.5, 0.16, 15.5]} />
      </mesh>

      {/* Server Towers */}
      {TOWER_SPECS.map((t) => (
        <ServerTower
          key={t.title}
          position={t.pos}
          height={t.height}
          title={t.title}
          subtitle={t.subtitle}
          materials={materials}
          castShadow={performance.enableShadows}
          onHoverChange={onHoverChange}
        />
      ))}

      {/* Central Compression Chamber */}
      <CompressionChamber
        position={[0, 0.16, 0]}
        materials={materials}
        reducedMotion={performance.reducedMotion}
        onHoverChange={onHoverChange}
      />

      {/* Sculpted Transparent Blue Glass Clouds */}
      <GlassCloud
        position={[3.2, 6.7, -2.8]}
        rotationY={Math.PI / 6}
        scale={0.95}
        phaseOffset={0.4}
        reducedMotion={performance.reducedMotion}
        materials={materials}
        title="Private Object Cloud"
        subtitle="Encrypted Supabase bucket with zero public object exposure."
        onHoverChange={onHoverChange}
      />
      <GlassCloud
        position={[-4.9, 4.4, 2.8]}
        rotationY={-Math.PI / 5}
        scale={0.82}
        phaseOffset={2.1}
        reducedMotion={performance.reducedMotion}
        materials={materials}
        title="Lossless Cloud Ingress"
        subtitle="Files enter compression chamber before physical object commit."
        onHoverChange={onHoverChange}
      />
      <GlassCloud
        position={[6.2, 4.6, 1.4]}
        rotationY={Math.PI / 3}
        scale={0.78}
        phaseOffset={3.8}
        reducedMotion={performance.reducedMotion}
        materials={materials}
        title="Algorithmic Index Mesh"
        subtitle="Merge Sort & Binary Search index files in real time."
        onHoverChange={onHoverChange}
      />

      {/* Elevated Data Highways & Recessed Node Pods */}
      <DataHighway materials={materials} reducedMotion={performance.reducedMotion} />

      {/* Animated Data Packets, Files, Folder Nodes & LCS Monoliths */}
      <DataPackets
        count={performance.particleCount}
        materials={materials}
        reducedMotion={performance.reducedMotion}
      />

      {performance.enableShadows && (
        <ContactShadows
          position={[0, 0.02, 0]}
          opacity={0.28}
          scale={28}
          blur={2.1}
          far={12}
          color="#102a43"
        />
      )}

      <CameraController
        scrollProgressRef={scrollProgressRef}
        reducedMotion={performance.reducedMotion}
        tier={performance.tier}
      />

      {performance.enablePostprocessing && (
        <EffectComposer multisampling={0}>
          <Bloom
            intensity={0.32}
            luminanceThreshold={0.9}
            luminanceSmoothing={0.25}
            mipmapBlur
          />
        </EffectComposer>
      )}
    </Canvas>
  );
};
export default CloudCity;

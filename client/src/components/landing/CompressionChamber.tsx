import React, { useRef, useState } from 'react';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import type { CityMaterials, CityTooltipInfo } from './cityShared.js';

interface CompressionChamberProps {
  position?: [number, number, number];
  materials: CityMaterials;
  reducedMotion?: boolean;
  onHoverChange?: (info: CityTooltipInfo | null) => void;
}

export const CompressionChamber: React.FC<CompressionChamberProps> = ({
  position = [0, 0, 0],
  materials,
  reducedMotion = false,
  onHoverChange,
}) => {
  const outerRingRef = useRef<THREE.Mesh>(null);
  const innerRingRef = useRef<THREE.Mesh>(null);
  const payloadCubeRef = useRef<THREE.Mesh>(null);
  const [hovered, setHovered] = useState(false);

  useFrame(({ clock }) => {
    if (reducedMotion) return;
    const t = clock.getElapsedTime();

    if (outerRingRef.current) {
      outerRingRef.current.rotation.z = t * 0.55;
      outerRingRef.current.rotation.x = Math.PI / 2 + Math.sin(t * 0.8) * 0.12;
    }
    if (innerRingRef.current) {
      innerRingRef.current.rotation.z = -t * 0.85;
      innerRingRef.current.rotation.y = Math.cos(t * 0.7) * 0.16;
    }
    if (payloadCubeRef.current) {
      // Smoothly pulse between large raw payload and compact compressed block
      const cycle = (t * 0.45) % 1;
      const scale = cycle < 0.5 ? 1 - cycle * 0.7 : 0.65 + (cycle - 0.5) * 0.7;
      payloadCubeRef.current.scale.setScalar(scale);
      payloadCubeRef.current.rotation.y = t * 0.9;
      payloadCubeRef.current.position.y = 1.65 + Math.sin(t * 2) * 0.1;
    }
  });

  function handlePointerOver(e: ThreeEvent<PointerEvent>) {
    e.stopPropagation();
    setHovered(true);
    document.body.style.cursor = 'pointer';
    onHoverChange?.({
      title: 'C++17 Compression Chamber',
      subtitle:
        'Benchmarks Huffman, LZW & RLE with round-trip verification and STORE fallback.',
      x: e.nativeEvent.clientX,
      y: e.nativeEvent.clientY,
    });
  }

  function handlePointerOut() {
    setHovered(false);
    document.body.style.cursor = 'auto';
    onHoverChange?.(null);
  }

  return (
    <group
      position={position}
      onPointerOver={handlePointerOver}
      onPointerOut={handlePointerOut}
    >
      {/* Stepped Ceramic Pedestal */}
      <mesh position={[0, 0.16, 0]} material={materials.metalSilver} receiveShadow castShadow>
        <cylinderGeometry args={[2.05, 2.25, 0.32, 36]} />
      </mesh>
      <mesh position={[0, 0.42, 0]} material={materials.ceramicWhite} receiveShadow castShadow>
        <cylinderGeometry args={[1.68, 1.85, 0.24, 36]} />
      </mesh>

      {/* Glowing Intake Ring */}
      <mesh position={[0, 0.56, 0]} rotation={[Math.PI / 2, 0, 0]} material={materials.cyanGlow}>
        <torusGeometry args={[1.45, 0.045, 16, 48]} />
      </mesh>

      {/* Transparent Blue Glass Chamber Shell */}
      <mesh position={[0, 1.65, 0]} material={materials.glassBlue} castShadow>
        <cylinderGeometry args={[1.28, 1.28, 2.1, 36, 1, true]} />
      </mesh>

      {/* Top Ceramic Crown */}
      <mesh position={[0, 2.8, 0]} material={materials.ceramicWhite} castShadow>
        <cylinderGeometry args={[1.45, 1.35, 0.24, 36]} />
      </mesh>
      <mesh position={[0, 2.98, 0]} material={hovered ? materials.cyanGlow : materials.electricBlue}>
        <cylinderGeometry args={[0.52, 0.62, 0.14, 24]} />
      </mesh>

      {/* Precision Rotating Compression Rings */}
      <mesh ref={outerRingRef} position={[0, 1.65, 0]} rotation={[Math.PI / 2, 0, 0]} material={materials.metalSilver}>
        <torusGeometry args={[1.52, 0.045, 14, 48]} />
      </mesh>
      <mesh ref={innerRingRef} position={[0, 1.65, 0]} rotation={[Math.PI / 3, 0.4, 0]} material={materials.cyanGlow}>
        <torusGeometry args={[0.92, 0.03, 12, 42]} />
      </mesh>

      {/* Animated Payload Transforming Inside Chamber */}
      <mesh ref={payloadCubeRef} position={[0, 1.65, 0]} material={materials.electricBlue} castShadow>
        <boxGeometry args={[0.78, 0.78, 0.78]} />
      </mesh>
    </group>
  );
};

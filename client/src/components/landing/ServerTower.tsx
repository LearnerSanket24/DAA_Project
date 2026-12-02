import React, { useMemo, useRef, useState } from 'react';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import type { CityMaterials, CityTooltipInfo } from './cityShared.js';

interface ServerTowerProps {
  position: [number, number, number];
  height: number;
  width?: number;
  depth?: number;
  title: string;
  subtitle: string;
  materials: CityMaterials;
  castShadow?: boolean;
  onHoverChange?: (info: CityTooltipInfo | null) => void;
}

export const ServerTower: React.FC<ServerTowerProps> = ({
  position,
  height,
  width = 1.65,
  depth = 1.65,
  title,
  subtitle,
  materials,
  castShadow = true,
  onHoverChange,
}) => {
  const groupRef = useRef<THREE.Group>(null);
  const [hovered, setHovered] = useState(false);

  const ventOffsets = useMemo(() => [-0.28, -0.09, 0.09, 0.28], []);
  const louverRows = useMemo(() => {
    const count = Math.max(4, Math.floor(height * 1.4));
    return Array.from({ length: count }, (_, i) => -height * 0.36 + (i / count) * (height * 0.65));
  }, [height]);

  useFrame((_, delta) => {
    if (!groupRef.current) return;
    const targetY = hovered ? position[1] + 0.16 : position[1];
    groupRef.current.position.y = THREE.MathUtils.damp(groupRef.current.position.y, targetY, 8, delta);
  });

  function handlePointerOver(e: ThreeEvent<PointerEvent>) {
    e.stopPropagation();
    setHovered(true);
    document.body.style.cursor = 'pointer';
    onHoverChange?.({
      title,
      subtitle,
      x: e.nativeEvent.clientX,
      y: e.nativeEvent.clientY,
    });
  }

  function handlePointerMove(e: ThreeEvent<PointerEvent>) {
    if (!hovered) return;
    onHoverChange?.({
      title,
      subtitle,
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
      ref={groupRef}
      position={position}
      onPointerOver={handlePointerOver}
      onPointerMove={handlePointerMove}
      onPointerOut={handlePointerOut}
    >
      {/* Plinth Base */}
      <mesh
        position={[0, 0.14, 0]}
        material={materials.metalSilver}
        receiveShadow
        castShadow={castShadow}
      >
        <boxGeometry args={[width + 0.26, 0.28, depth + 0.26]} />
      </mesh>

      {/* Main Ceramic Tower Body */}
      <mesh
        position={[0, height / 2 + 0.28, 0]}
        material={materials.ceramicWhite}
        castShadow={castShadow}
        receiveShadow
      >
        <boxGeometry args={[width, height, depth]} />
      </mesh>

      {/* Top Roof Cap & Cooling Vent Louvers */}
      <mesh
        position={[0, height + 0.34, 0]}
        material={materials.plinthWhite}
        castShadow={castShadow}
      >
        <boxGeometry args={[width * 0.86, 0.12, depth * 0.86]} />
      </mesh>
      {ventOffsets.map((xOff, i) => (
        <mesh
          key={`vent-${i}`}
          position={[xOff * width * 0.65, height + 0.41, 0]}
          material={hovered ? materials.cyanGlow : materials.darkAccent}
        >
          <boxGeometry args={[0.08, 0.03, depth * 0.45]} />
        </mesh>
      ))}

      {/* Top Glowing Blue Disk / Node Cap */}
      <mesh
        position={[0, height + 0.42, depth * 0.24]}
        material={hovered ? materials.cyanGlow : materials.electricBlue}
      >
        <cylinderGeometry args={[0.24, 0.26, 0.08, 24]} />
      </mesh>

      {/* Front Vertical Glass Capsule Light Strip */}
      <mesh
        position={[0, height * 0.56 + 0.28, depth / 2 + 0.02]}
        material={hovered ? materials.cyanGlow : materials.glassBlue}
      >
        <capsuleGeometry args={[0.13, Math.max(0.6, height * 0.42), 8, 16]} />
      </mesh>

      {/* Side Metallic-Blue Circular Port Disk */}
      <mesh
        position={[width / 2 + 0.03, height * 0.48 + 0.28, 0]}
        rotation={[0, 0, Math.PI / 2]}
        material={materials.electricBlue}
      >
        <cylinderGeometry args={[0.24, 0.24, 0.07, 24]} />
      </mesh>

      {/* Architectural Horizontal Louver Bands */}
      {louverRows.map((yOff, idx) => (
        <mesh
          key={`louver-${idx}`}
          position={[-width / 2 - 0.01, height * 0.5 + 0.28 + yOff, 0]}
          material={materials.metalSilver}
        >
          <boxGeometry args={[0.02, 0.06, depth * 0.68]} />
        </mesh>
      ))}
    </group>
  );
};

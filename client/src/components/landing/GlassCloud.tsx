import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import type { CityMaterials, CityTooltipInfo } from './cityShared.js';

interface GlassCloudProps {
  position: [number, number, number];
  rotationY?: number;
  scale?: number;
  phaseOffset?: number;
  reducedMotion?: boolean;
  materials: CityMaterials;
  title?: string;
  subtitle?: string;
  onHoverChange?: (info: CityTooltipInfo | null) => void;
}

function buildCloudGeometry(): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-1.05, -0.35);
  shape.bezierCurveTo(-1.45, -0.35, -1.55, 0.2, -1.12, 0.34);
  shape.bezierCurveTo(-1.02, 0.84, -0.32, 0.96, 0.04, 0.68);
  shape.bezierCurveTo(0.32, 1.08, 1.08, 0.94, 1.15, 0.42);
  shape.bezierCurveTo(1.58, 0.34, 1.56, -0.35, 1.08, -0.35);
  shape.closePath();

  const geom = new THREE.ExtrudeGeometry(shape, {
    depth: 0.34,
    bevelEnabled: true,
    bevelSegments: 4,
    steps: 1,
    bevelSize: 0.09,
    bevelThickness: 0.09,
    curveSegments: 24,
  });
  geom.center();
  return geom;
}

export const GlassCloud: React.FC<GlassCloudProps> = ({
  position,
  rotationY = 0,
  scale = 1,
  phaseOffset = 0,
  reducedMotion = false,
  materials,
  title = 'Encrypted Cloud Node',
  subtitle = 'Private Supabase Storage & SHA-256 deduplicated object layer.',
  onHoverChange,
}) => {
  const groupRef = useRef<THREE.Group>(null);
  const [hovered, setHovered] = useState(false);

  const cloudGeom = useMemo(() => buildCloudGeometry(), []);
  useEffect(() => () => cloudGeom.dispose(), [cloudGeom]);

  useFrame(({ clock }, delta) => {
    if (!groupRef.current) return;
    const t = clock.getElapsedTime();
    const bob = reducedMotion ? 0 : Math.sin(t * 1.35 + phaseOffset) * 0.12;
    const hoverLift = hovered ? 0.14 : 0;
    groupRef.current.position.y = THREE.MathUtils.damp(
      groupRef.current.position.y,
      position[1] + bob + hoverLift,
      6,
      delta
    );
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

  function handlePointerOut() {
    setHovered(false);
    document.body.style.cursor = 'auto';
    onHoverChange?.(null);
  }

  return (
    <group
      ref={groupRef}
      position={position}
      rotation={[0, rotationY, 0]}
      scale={scale}
      onPointerOver={handlePointerOver}
      onPointerOut={handlePointerOut}
    >
      {/* Translucent Electric-Blue Glass Cloud */}
      <mesh geometry={cloudGeom} material={materials.glassBlue} castShadow />

      {/* Subtle Glowing Rail Beneath Cloud */}
      <mesh position={[0, -0.62, 0]} material={hovered ? materials.cyanGlow : materials.electricBlue}>
        <boxGeometry args={[2.5, 0.07, 0.14]} />
      </mesh>
    </group>
  );
};

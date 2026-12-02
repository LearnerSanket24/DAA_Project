import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { CityMaterials } from './cityShared.js';
import { HIGHWAY_CURVES } from './DataHighway.js';

interface DataPacketsProps {
  count: number;
  materials: CityMaterials;
  reducedMotion?: boolean;
}

export const DataPackets: React.FC<DataPacketsProps> = ({
  count,
  materials,
  reducedMotion = false,
}) => {
  const instancedRef = useRef<THREE.InstancedMesh>(null);
  const fileGroupRef = useRef<THREE.Group>(null);
  const versionDiffRef = useRef<THREE.Group>(null);

  const packetSeeds = useMemo(
    () =>
      Array.from({ length: count }, (_, i) => ({
        curveIndex: i % HIGHWAY_CURVES.length,
        offset: (i / count) % 1,
        speed: 0.08 + (i % 5) * 0.018,
        scale: 0.8 + (i % 3) * 0.25,
      })),
    [count]
  );

  const dummy = useMemo(() => new THREE.Object3D(), []);
  const tempPos = useMemo(() => new THREE.Vector3(), []);

  const packetGeom = useMemo(() => new THREE.BoxGeometry(0.18, 0.12, 0.26), []);
  useEffect(() => () => packetGeom.dispose(), [packetGeom]);

  useFrame(({ clock }) => {
    const t = clock.getElapsedTime();

    if (instancedRef.current) {
      for (let i = 0; i < packetSeeds.length; i++) {
        const seed = packetSeeds[i];
        const u = reducedMotion ? seed.offset : (seed.offset + t * seed.speed) % 1;
        const curve = HIGHWAY_CURVES[seed.curveIndex];
        curve.getPointAt(u, tempPos);
        dummy.position.set(tempPos.x, tempPos.y + 0.24, tempPos.z);
        dummy.rotation.set(0, t * 0.9 + i, 0);
        dummy.scale.setScalar(seed.scale);
        dummy.updateMatrix();
        instancedRef.current.setMatrixAt(i, dummy.matrix);
      }
      instancedRef.current.instanceMatrix.needsUpdate = true;
    }

    if (fileGroupRef.current && !reducedMotion) {
      fileGroupRef.current.children.forEach((child, idx) => {
        child.position.y = 1.85 + Math.sin(t * 1.4 + idx * 1.2) * 0.16;
        child.rotation.y = t * 0.35 + idx * 0.6;
      });
    }

    if (versionDiffRef.current && !reducedMotion) {
      versionDiffRef.current.position.y = 1.65 + Math.sin(t * 1.1) * 0.08;
    }
  });

  return (
    <group>
      {/* Instanced Animated Packets along Data Highways */}
      <instancedMesh
        ref={instancedRef}
        args={[packetGeom, materials.cyanGlow, packetSeeds.length]}
      />

      {/* Floating Digital File Objects (Document, Image, ZIP, Code) */}
      <group ref={fileGroupRef}>
        {/* Document Module */}
        <group position={[-4.8, 1.85, 2.4]}>
          <mesh material={materials.ceramicWhite} castShadow>
            <boxGeometry args={[0.72, 0.92, 0.1]} />
          </mesh>
          <mesh position={[0, 0.12, 0.06]} material={materials.electricBlue}>
            <boxGeometry args={[0.46, 0.07, 0.02]} />
          </mesh>
          <mesh position={[-0.06, -0.05, 0.06]} material={materials.glassBlue}>
            <boxGeometry args={[0.34, 0.07, 0.02]} />
          </mesh>
        </group>

        {/* Image Frame Module */}
        <group position={[-3.2, 2.1, -2.5]}>
          <mesh material={materials.ceramicWhite} castShadow>
            <boxGeometry args={[0.85, 0.68, 0.1]} />
          </mesh>
          <mesh position={[0, 0, 0.06]} material={materials.glassBlue}>
            <boxGeometry args={[0.66, 0.46, 0.03]} />
          </mesh>
        </group>

        {/* ZIP Archive Cube */}
        <group position={[3.6, 2.0, -3.2]}>
          <mesh material={materials.ceramicWhite} castShadow>
            <boxGeometry args={[0.65, 0.65, 0.65]} />
          </mesh>
          <mesh position={[0, 0, 0]} material={materials.electricBlue}>
            <boxGeometry args={[0.7, 0.12, 0.7]} />
          </mesh>
        </group>

        {/* Code Module */}
        <group position={[4.2, 1.9, 3.0]}>
          <mesh material={materials.ceramicWhite} castShadow>
            <boxGeometry args={[0.82, 0.64, 0.12]} />
          </mesh>
          <mesh position={[-0.12, 0.1, 0.07]} material={materials.cyanGlow}>
            <boxGeometry args={[0.36, 0.06, 0.02]} />
          </mesh>
          <mesh position={[0.04, -0.08, 0.07]} material={materials.electricBlue}>
            <boxGeometry args={[0.48, 0.06, 0.02]} />
          </mesh>
        </group>
      </group>

      {/* Folder Hierarchy District (Storytelling Section 4) */}
      <group position={[-6.8, 0.25, -4.6]}>
        <mesh position={[0, 0.45, 0]} material={materials.ceramicWhite} castShadow>
          <boxGeometry args={[1.6, 0.9, 1.2]} />
        </mesh>
        <mesh position={[-0.38, 0.98, -0.4]} material={materials.electricBlue}>
          <boxGeometry args={[0.72, 0.2, 0.35]} />
        </mesh>
        <mesh position={[1.4, 0.32, 0.9]} material={materials.glassBlue}>
          <boxGeometry args={[0.9, 0.64, 0.7]} />
        </mesh>
        <mesh position={[-1.3, 0.32, 1.1]} material={materials.glassBlue}>
          <boxGeometry args={[0.9, 0.64, 0.7]} />
        </mesh>
      </group>

      {/* Side-by-Side Version Control LCS Monoliths (Storytelling Section 5) */}
      <group ref={versionDiffRef} position={[6.8, 1.65, 4.8]} rotation={[0, -Math.PI / 5, 0]}>
        {/* Version 1 Document */}
        <group position={[-0.78, 0, 0]}>
          <mesh material={materials.ceramicWhite} castShadow>
            <boxGeometry args={[1.15, 1.55, 0.1]} />
          </mesh>
          <mesh position={[0, 0.35, 0.06]} material={materials.metalSilver}>
            <boxGeometry args={[0.82, 0.08, 0.02]} />
          </mesh>
          <mesh position={[0, 0.1, 0.06]} material={materials.diffRed}>
            <boxGeometry args={[0.82, 0.1, 0.025]} />
          </mesh>
          <mesh position={[0, -0.18, 0.06]} material={materials.metalSilver}>
            <boxGeometry args={[0.82, 0.08, 0.02]} />
          </mesh>
        </group>

        {/* Version 2 Document */}
        <group position={[0.78, 0, 0]}>
          <mesh material={materials.ceramicWhite} castShadow>
            <boxGeometry args={[1.15, 1.55, 0.1]} />
          </mesh>
          <mesh position={[0, 0.35, 0.06]} material={materials.metalSilver}>
            <boxGeometry args={[0.82, 0.08, 0.02]} />
          </mesh>
          <mesh position={[0, 0.1, 0.06]} material={materials.diffGreen}>
            <boxGeometry args={[0.82, 0.1, 0.025]} />
          </mesh>
          <mesh position={[0, -0.18, 0.06]} material={materials.diffGreen}>
            <boxGeometry args={[0.65, 0.1, 0.025]} />
          </mesh>
        </group>
      </group>
    </group>
  );
};

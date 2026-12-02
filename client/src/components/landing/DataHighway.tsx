import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { CityMaterials } from './cityShared.js';

export const HIGHWAY_CURVES = [
  new THREE.CatmullRomCurve3([
    new THREE.Vector3(-9.5, 0.35, 3.8),
    new THREE.Vector3(-5.2, 0.9, 2.2),
    new THREE.Vector3(-1.4, 1.35, 0.4),
    new THREE.Vector3(2.8, 1.1, -1.6),
    new THREE.Vector3(8.5, 0.45, -4.4),
  ]),
  new THREE.CatmullRomCurve3([
    new THREE.Vector3(-6.2, 0.35, -6.4),
    new THREE.Vector3(-3.0, 1.25, -3.2),
    new THREE.Vector3(0.0, 1.45, 0.0),
    new THREE.Vector3(3.4, 1.1, 3.6),
    new THREE.Vector3(7.5, 0.4, 6.2),
  ]),
  new THREE.CatmullRomCurve3([
    new THREE.Vector3(-8.0, 0.4, -1.2),
    new THREE.Vector3(-3.8, 0.4, 4.4),
    new THREE.Vector3(1.6, 0.4, 5.2),
    new THREE.Vector3(6.8, 0.4, 1.4),
  ]),
];

interface DataHighwayProps {
  materials: CityMaterials;
  reducedMotion?: boolean;
}

export const DataHighway: React.FC<DataHighwayProps> = ({ materials, reducedMotion = false }) => {
  const pulseMatRef = useRef<THREE.MeshStandardMaterial>(null);

  const geometries = useMemo(() => {
    return HIGHWAY_CURVES.map((curve) => ({
      deck: new THREE.TubeGeometry(curve, 64, 0.22, 10, false),
      core: new THREE.TubeGeometry(curve, 64, 0.055, 8, false),
    }));
  }, []);

  useEffect(() => {
    return () => {
      geometries.forEach((g) => {
        g.deck.dispose();
        g.core.dispose();
      });
    };
  }, [geometries]);

  const pulseMaterial = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#00c8ff',
        emissive: '#00c8ff',
        emissiveIntensity: 1.5,
        roughness: 0.15,
      }),
    []
  );

  useEffect(() => () => pulseMaterial.dispose(), [pulseMaterial]);

  useFrame(({ clock }) => {
    if (reducedMotion || !pulseMatRef.current) return;
    const t = clock.getElapsedTime();
    pulseMatRef.current.emissiveIntensity = 1.15 + Math.sin(t * 2.6) * 0.45;
  });

  // Recessed glowing stadium pods (like the right platform in the reference image)
  const podPositions: Array<[number, number, number]> = [
    [4.8, 0.06, 2.2],
    [6.6, 0.06, 3.8],
    [5.8, 0.06, -3.6],
    [-4.8, 0.06, -4.6],
  ];

  return (
    <group>
      {geometries.map((g, idx) => (
        <group key={`highway-${idx}`}>
          {/* Architectural White Viaduct Deck */}
          <mesh geometry={g.deck} material={materials.ceramicWhite} receiveShadow castShadow />
          {/* Illuminated Cyan Waveguide Strip */}
          <mesh geometry={g.core} position={[0, 0.19, 0]}>
            <primitive object={pulseMaterial} ref={idx === 0 ? pulseMatRef : undefined} attach="material" />
          </mesh>
        </group>
      ))}

      {/* Stepped Architectural Recessed Node Pods */}
      {podPositions.map(([x, y, z], idx) => (
        <group key={`pod-${idx}`} position={[x, y, z]} rotation={[0, Math.PI / 4, 0]}>
          <mesh material={materials.plinthWhite} receiveShadow>
            <boxGeometry args={[2.3, 0.14, 1.1]} />
          </mesh>
          <mesh position={[0, 0.08, 0]} material={materials.glassBlue}>
            <boxGeometry args={[1.9, 0.04, 0.65]} />
          </mesh>
          <mesh position={[0.35, 0.22, 0]} material={materials.electricBlue} castShadow>
            <cylinderGeometry args={[0.32, 0.34, 0.24, 24]} />
          </mesh>
        </group>
      ))}
    </group>
  );
};

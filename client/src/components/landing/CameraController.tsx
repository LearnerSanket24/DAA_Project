import React, { useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { DeviceTier } from '../../hooks/useDevicePerformance.js';

interface CameraWaypoint {
  position: THREE.Vector3;
  lookAt: THREE.Vector3;
}

const WAYPOINTS: CameraWaypoint[] = [
  // 0: Hero Isometric Overview
  { position: new THREE.Vector3(12.5, 9.6, 13.5), lookAt: new THREE.Vector3(-0.6, 1.4, 0.0) },
  // 1: Upload Stream entering city
  { position: new THREE.Vector3(-10.5, 7.2, 9.5), lookAt: new THREE.Vector3(-2.5, 1.6, 1.0) },
  // 2: Central Compression Chamber
  { position: new THREE.Vector3(4.8, 4.4, 6.2), lookAt: new THREE.Vector3(0.0, 1.7, 0.0) },
  // 3: Private Cloud Storage Server Towers
  { position: new THREE.Vector3(9.8, 6.6, -5.8), lookAt: new THREE.Vector3(2.8, 2.6, -2.5) },
  // 4: Intelligent Folder Hierarchy District
  { position: new THREE.Vector3(-9.5, 6.2, -9.2), lookAt: new THREE.Vector3(-6.2, 1.0, -4.4) },
  // 5: Side-by-Side LCS Version Control
  { position: new THREE.Vector3(10.8, 4.4, 9.2), lookAt: new THREE.Vector3(6.8, 1.6, 4.8) },
  // 6: Wide-Angle City Finale
  { position: new THREE.Vector3(15.2, 11.4, 15.8), lookAt: new THREE.Vector3(0.0, 1.2, 0.0) },
];

interface CameraControllerProps {
  scrollProgressRef: React.MutableRefObject<number>;
  reducedMotion: boolean;
  tier: DeviceTier;
}

export const CameraController: React.FC<CameraControllerProps> = ({
  scrollProgressRef,
  reducedMotion,
  tier,
}) => {
  const { camera, pointer } = useThree();
  const currentLookAt = useRef(new THREE.Vector3(-0.6, 1.4, 0.0));
  const desiredPos = useMemo(() => new THREE.Vector3(), []);
  const desiredLook = useMemo(() => new THREE.Vector3(), []);

  useFrame((_, delta) => {
    const p = THREE.MathUtils.clamp(scrollProgressRef.current, 0, 1);
    const scaled = p * (WAYPOINTS.length - 1);
    const idx = Math.min(WAYPOINTS.length - 2, Math.floor(scaled));
    const localT = scaled - idx;
    const smoothT = localT * localT * (3 - 2 * localT);

    const wpA = WAYPOINTS[idx];
    const wpB = WAYPOINTS[idx + 1];

    desiredPos.lerpVectors(wpA.position, wpB.position, smoothT);
    desiredLook.lerpVectors(wpA.lookAt, wpB.lookAt, smoothT);

    // Subtle mouse parallax on desktop/tablet when motion is allowed
    const parallaxScale = reducedMotion ? 0 : tier === 'desktop' ? 0.85 : 0.35;
    desiredPos.x += pointer.x * parallaxScale;
    desiredPos.y += pointer.y * (parallaxScale * 0.55);

    const dampFactor = reducedMotion ? 20 : 4.2;
    camera.position.x = THREE.MathUtils.damp(camera.position.x, desiredPos.x, dampFactor, delta);
    camera.position.y = THREE.MathUtils.damp(camera.position.y, desiredPos.y, dampFactor, delta);
    camera.position.z = THREE.MathUtils.damp(camera.position.z, desiredPos.z, dampFactor, delta);

    currentLookAt.current.x = THREE.MathUtils.damp(currentLookAt.current.x, desiredLook.x, dampFactor, delta);
    currentLookAt.current.y = THREE.MathUtils.damp(currentLookAt.current.y, desiredLook.y, dampFactor, delta);
    currentLookAt.current.z = THREE.MathUtils.damp(currentLookAt.current.z, desiredLook.z, dampFactor, delta);

    camera.lookAt(currentLookAt.current);
  });

  return null;
};

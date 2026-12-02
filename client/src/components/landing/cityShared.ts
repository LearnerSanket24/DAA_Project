import * as THREE from 'three';

export interface CityTooltipInfo {
  title: string;
  subtitle: string;
  x: number;
  y: number;
}

export interface CityMaterials {
  ceramicWhite: THREE.MeshPhysicalMaterial;
  plinthWhite: THREE.MeshStandardMaterial;
  metalSilver: THREE.MeshStandardMaterial;
  glassBlue: THREE.MeshPhysicalMaterial;
  cyanGlow: THREE.MeshStandardMaterial;
  electricBlue: THREE.MeshPhysicalMaterial;
  darkAccent: THREE.MeshStandardMaterial;
  diffGreen: THREE.MeshStandardMaterial;
  diffRed: THREE.MeshStandardMaterial;
}

export function createCityMaterials(): CityMaterials {
  return {
    ceramicWhite: new THREE.MeshPhysicalMaterial({
      color: '#ffffff',
      roughness: 0.22,
      metalness: 0.05,
      clearcoat: 0.7,
      clearcoatRoughness: 0.16,
    }),
    plinthWhite: new THREE.MeshStandardMaterial({
      color: '#e8eff7',
      roughness: 0.4,
      metalness: 0.12,
    }),
    metalSilver: new THREE.MeshStandardMaterial({
      color: '#c5d3e0',
      roughness: 0.28,
      metalness: 0.62,
    }),
    glassBlue: new THREE.MeshPhysicalMaterial({
      color: '#409eff',
      roughness: 0.08,
      metalness: 0.04,
      transmission: 0.62,
      transparent: true,
      opacity: 0.84,
      ior: 1.48,
      thickness: 0.9,
      clearcoat: 1,
      clearcoatRoughness: 0.08,
    }),
    cyanGlow: new THREE.MeshStandardMaterial({
      color: '#00c8ff',
      emissive: '#00c8ff',
      emissiveIntensity: 1.45,
      roughness: 0.18,
      metalness: 0.1,
    }),
    electricBlue: new THREE.MeshPhysicalMaterial({
      color: '#007bff',
      roughness: 0.2,
      metalness: 0.35,
      clearcoat: 0.85,
      emissive: '#0056b3',
      emissiveIntensity: 0.32,
    }),
    darkAccent: new THREE.MeshStandardMaterial({
      color: '#334e68',
      roughness: 0.45,
      metalness: 0.3,
    }),
    diffGreen: new THREE.MeshStandardMaterial({
      color: '#10b981',
      emissive: '#10b981',
      emissiveIntensity: 0.8,
      roughness: 0.25,
    }),
    diffRed: new THREE.MeshStandardMaterial({
      color: '#ef4444',
      emissive: '#ef4444',
      emissiveIntensity: 0.8,
      roughness: 0.25,
    }),
  };
}

export function disposeCityMaterials(mats: CityMaterials): void {
  Object.values(mats).forEach((m) => m.dispose());
}

import * as THREE from "three";

// All scene colors come from the global semantic palette, just like the HUD.
const colors = new Map<string, THREE.Color>();
export const LADDER_COLOR = "#a98252";
export function colorToken(name: string) {
  const cached = colors.get(name);
  if (cached) return cached.clone();
  const canvas = document.createElement("canvas"); canvas.width = canvas.height = 1;
  const ctx = canvas.getContext("2d");
  if (!ctx) return new THREE.Color();
  ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue(`--br-${name}`).trim();
  ctx.fillRect(0, 0, 1, 1); const data = ctx.getImageData(0, 0, 1, 1).data;
  const color = new THREE.Color().setRGB((data[0] ?? 0) / 255, (data[1] ?? 0) / 255, (data[2] ?? 0) / 255, THREE.SRGBColorSpace);
  colors.set(name, color);
  return color.clone();
}
export function shineKeyMaterial(source: THREE.Material) {
  const material = source.clone();
  if (material instanceof THREE.MeshStandardMaterial) {
    material.metalness = .95;
    material.roughness = .06;
    material.emissive.copy(colorToken("key"));
    material.emissiveIntensity = .55;
    material.envMapIntensity = 1.5;
    if (material instanceof THREE.MeshPhysicalMaterial) {
      material.clearcoat = .8;
      material.clearcoatRoughness = .06;
    }
  }
  return material;
}
export function surfaceTexture(name: string, pattern: "stripe" | "tile" | "noise") {
  const canvas = document.createElement("canvas"); canvas.width = canvas.height = 128;
  const ctx = canvas.getContext("2d");
  if (!ctx) return new THREE.CanvasTexture(canvas);
  const base = colorToken(name); ctx.fillStyle = base.getStyle(); ctx.fillRect(0, 0, 128, 128);
  let seed = 123;
  for (let i = 0; i < 4500; i++) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const k = .82 + (seed % 100) / 300;
    ctx.fillStyle = base.clone().multiplyScalar(k).getStyle();
    ctx.fillRect(seed % 128, (seed >>> 9) % 128, 1, 1);
  }
  ctx.fillStyle = base.clone().multiplyScalar(.65).getStyle();
  if (pattern === "stripe") for (let x = 0; x < 128; x += 16) ctx.fillRect(x, 0, 2, 128);
  if (pattern === "tile") { ctx.fillRect(0, 0, 128, 2); ctx.fillRect(0, 0, 2, 128); }
  const map = new THREE.CanvasTexture(canvas); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 4;
  return map;
}
export function makeMaterials(theme: string) {
  const family = theme === "pools" ? "pool" : theme === "hills" ? "hill" : ["garage", "pipes", "electrical"].includes(theme) ? "industrial" : theme === "run" ? "run" : "office";
  return {
    wall: new THREE.MeshStandardMaterial({ map: surfaceTexture(`${family}-wall`, family === "office" ? "stripe" : "tile"), roughness: .88 }),
    floor: new THREE.MeshStandardMaterial({ map: surfaceTexture(`${family}-floor`, family === "pool" ? "tile" : "noise"), roughness: family === "pool" ? .35 : 1 }),
    ceiling: new THREE.MeshStandardMaterial({ map: surfaceTexture("ceiling", "tile"), roughness: .9 }),
    metal: new THREE.MeshStandardMaterial({ color: colorToken("metal"), roughness: .6 }),
    wood: new THREE.MeshStandardMaterial({ map: surfaceTexture("wood", "noise"), roughness: .8 }),
    ladder: new THREE.MeshStandardMaterial({ color: LADDER_COLOR, emissive: "#49371f", emissiveIntensity: .2, roughness: .75 }),
    entity: new THREE.MeshStandardMaterial({ color: colorToken("entity"), roughness: .9 }),
    light: new THREE.MeshBasicMaterial({ color: colorToken("light") }),
    key: new THREE.MeshPhysicalMaterial({ color: colorToken("key"), metalness: .95, roughness: .06, emissive: colorToken("key"), emissiveIntensity: .55, clearcoat: .8, clearcoatRoughness: .06 }),
    exit: new THREE.MeshBasicMaterial({ color: colorToken("exit") }),
    water: new THREE.MeshStandardMaterial({ color: colorToken("water"), transparent: true, opacity: .65, roughness: .2 }),
    suit: new THREE.MeshStandardMaterial({ color: colorToken("suit"), roughness: .75 }),
  };
}
export type Materials = ReturnType<typeof makeMaterials>;
import { useEffect, useState } from "react";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { SkeletonUtils } from "three-stdlib";
import fists from "@/assets/models/supplied-fists.glb.asset.json";
import key from "@/assets/models/vent-key.glb.asset.json";
import { fireworkModelUrl, prepareFireworkModel } from "./FireworkModel";
import { colorToken, LADDER_COLOR, shineKeyMaterial } from "./materials";
import { isMesh, visibleBounds } from "./viewmodel-rig";
import type { ItemKind } from "./inventory";

const sources = { fists: fists.url, objective: key.url, firework: fireworkModelUrl };
const pictures = new Map<ItemKind, Promise<string>>();
let queue: Promise<unknown> = Promise.resolve();

// One still render per item, shared by hotbar and backpack; no extra live canvases.
async function renderItem(kind: ItemKind) {
  const object = new THREE.Group();
  if (kind === "rung") {
    object.add(new THREE.Mesh(new THREE.BoxGeometry(1, .12, .12), new THREE.MeshStandardMaterial({ color: LADDER_COLOR, emissive: "#49371f", emissiveIntensity: .2, roughness: .75 })));
  } else if (kind === "firework") {
    const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(sources.firework);
    object.add(prepareFireworkModel(gltf.scene, 1));
  } else {
    const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(sources[kind]);
    const clone = SkeletonUtils.clone(gltf.scene);
    clone.traverse(node => {
      if (!isMesh(node)) return;
      node.frustumCulled = false;
      const materials = Array.isArray(node.material) ? node.material : [node.material];
      if (kind === "fists") {
        node.visible = !materials.some(material => /skybox/i.test(material.name));
        // A material list draws nothing on geometry without groups, so keep a single material single.
        const swapped = materials.map(material => material.name === "Uniform" ? new THREE.MeshStandardMaterial({ color: colorToken("suit") }) : material);
        node.material = Array.isArray(node.material) ? swapped : (swapped[0] ?? node.material);
      } else if (kind === "objective") {
        node.material = Array.isArray(node.material)
          ? node.material.map(shineKeyMaterial)
          : shineKeyMaterial(node.material);
      }
    });
    const clip = gltf.animations.find(animation => /idle/i.test(animation.name));
    if (clip) { const mixer = new THREE.AnimationMixer(clone); mixer.clipAction(clip).play(); mixer.update(.01); }
    clone.updateMatrixWorld(true);
    // Freeze the authored idle pose into static geometry for the thumbnail only.
    // Skinning bind matrices must not inherit the thumbnail camera's normalization.
    const still = new THREE.Group();
    clone.traverseVisible(node => {
      if (!isMesh(node)) return;
      const skinned = node as THREE.SkinnedMesh;
      if (skinned.isSkinnedMesh) skinned.skeleton.update();
      const geometry = node.geometry.clone(), vertices = geometry.getAttribute("position");
      const point = new THREE.Vector3();
      for (let i = 0; i < vertices.count; i++) {
        node.getVertexPosition(i, point).applyMatrix4(node.matrixWorld);
        vertices.setXYZ(i, point.x, point.y, point.z);
      }
      geometry.computeVertexNormals(); geometry.computeBoundingBox(); geometry.computeBoundingSphere();
      const mesh = new THREE.Mesh(geometry, node.material); mesh.frustumCulled = false; still.add(mesh);
    });
    const bounds = visibleBounds(still), center = bounds.getCenter(new THREE.Vector3());
    still.position.copy(center).negate(); object.add(still);
    if (kind === "fists") object.rotation.y = Math.PI;
    if (kind === "objective") object.rotation.z = Math.PI / 2;
  }
  object.updateMatrixWorld(true);
  const bounds = visibleBounds(object), size = bounds.getSize(new THREE.Vector3());
  if (import.meta.env.DEV) console.debug("thumbnail", kind, size.toArray());
  object.scale.setScalar(1 / Math.max(size.x, size.y, size.z, .001));
  const scene = new THREE.Scene(); scene.add(object);
  scene.add(new THREE.HemisphereLight(colorToken("light"), colorToken("metal"), 3));
  const light = new THREE.DirectionalLight(colorToken("light"), 3); light.position.set(2, 3, 4); scene.add(light);
  const camera = new THREE.OrthographicCamera(-.72, .72, .72, -.72, .01, 20);
  camera.position.set(1.5, 1, 3); camera.lookAt(0, 0, 0);
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
  try {
    renderer.setSize(128, 128); renderer.setClearAlpha(0); renderer.render(scene, camera);
    return renderer.domElement.toDataURL("image/png");
  } finally { renderer.dispose(); renderer.forceContextLoss(); }
}
function picture(kind: ItemKind) {
  const cached = pictures.get(kind); if (cached) return cached;
  const result = queue.then(() => renderItem(kind));
  queue = result.catch(() => undefined); pictures.set(kind, result); return result;
}
// Draw every thumbnail during the briefing so a pickup never pauses play to render one.
export function preloadItemArtwork() {
  for (const kind of ["objective", "rung", "firework"] as const) void picture(kind).catch(() => undefined);
}
export function ItemArtwork({ kind, className }: { kind: ItemKind; className?: string }) {
  const [src, setSrc] = useState<string>();
  useEffect(() => {
    let active = true; setSrc(undefined);
    void picture(kind).then(url => { if (active) setSrc(url); }).catch(() => undefined);
    return () => { active = false; };
  }, [kind]);
  return src ? <img className={`br-item-artwork ${className ?? ""}`} src={src} alt="" draggable={false} data-item-artwork={kind} /> : null;
}
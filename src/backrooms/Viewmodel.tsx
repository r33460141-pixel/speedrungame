import { Suspense, useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { useGLTF } from "@react-three/drei";
import * as THREE from "three";
import { SkeletonUtils } from "three-stdlib";
import fistsAsset from "@/assets/models/supplied-fists.glb.asset.json";
import { colorToken } from "./materials";
import { FIST_WIDTH, FIST_DISTANCE, FIST_HEIGHT, fistDistance } from "./animation";
import { itemCount } from "./inventory";
import { isMesh, visibleBounds, ARM_LENGTH_SCALE, ARM_THICKNESS_SCALE } from "./viewmodel-rig";
import { FireworkModel } from "./FireworkModel";
import type { Live } from "./Scene";

function prepareMesh(o: THREE.Mesh, sleeves: boolean) {
  o.layers.set(1); o.frustumCulled = false;
  const copy = (original: THREE.Material) => {
    if (sleeves) return new THREE.MeshStandardMaterial({ color: colorToken("suit"), roughness: .85, metalness: 0, depthTest: true, depthWrite: true });
    const material = original.clone(); material.depthTest = true; material.depthWrite = true;
    if (material instanceof THREE.MeshStandardMaterial || material instanceof THREE.MeshPhongMaterial)
      material.emissiveIntensity = Math.min(material.emissiveIntensity, .2);
    return material;
  };
  o.material = Array.isArray(o.material) ? o.material.map(copy) : copy(o.material);
}
function transition(actions: Map<string, THREE.AnimationAction>, previous: string, next: string, once: boolean, restart: boolean) {
  if (next === previous && !restart) return;
  if (next !== previous) actions.get(previous)?.fadeOut(.08);
  const action = actions.get(next);
  if (!action) return;
  action.reset().setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, once ? 1 : Infinity);
  action.clampWhenFinished = once;
  action.fadeIn(.08).play();
}

function Fists({ live }: { live: Live }) {
  const gltf = useGLTF(fistsAsset.url);
  const model = useMemo(() => {
    const clone = SkeletonUtils.clone(gltf.scene), mixer = new THREE.AnimationMixer(clone);
    const actions = new Map(gltf.animations.map(clip => [clip.name, mixer.clipAction(clip)]));
    clone.traverse(o => {
      if (!isMesh(o)) return;
      const originals = Array.isArray(o.material) ? o.material : [o.material];
      if (originals.some(m => m.name === "Skybox" || m.name === "Baked_Skybox")) { o.visible = false; return; }
      prepareMesh(o, originals.some(m => m.name === "Uniform"));
    });
    actions.get("rig|Idle")?.play(); mixer.update(.01); clone.updateMatrixWorld(true);
    const box = visibleBounds(clone), center = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3());
    const wrapper = new THREE.Group(), offset = new THREE.Group(); wrapper.add(offset); offset.add(clone);
    // Visible meshes alone set the scale, never the hidden skybox or distant rig controls.
    const scale = FIST_WIDTH / Math.max(size.x, .1);
    wrapper.scale.set(scale * ARM_THICKNESS_SCALE, scale * ARM_LENGTH_SCALE, scale * ARM_LENGTH_SCALE); offset.position.copy(center).negate();
    wrapper.position.set(0, FIST_HEIGHT, -FIST_DISTANCE); wrapper.rotation.y = Math.PI;
    return { wrapper, mixer, actions };
  }, [gltf]);
  const state = useRef({ clip: "rig|Idle", punch: live.punch ?? 0, once: "", left: 0 });
  useFrame(({ gl, camera }, delta) => {
    gl.domElement.parentElement?.setAttribute("data-hand-ready", "1");
    model.wrapper.position.z = -fistDistance((camera as THREE.PerspectiveCamera).aspect);
    if (live.paused) return;
    const dt = Math.min(delta, .05), nextPunch = live.punch ?? 0;
    let restart = false;
    state.current.left = Math.max(0, state.current.left - dt);
    if (state.current.punch !== nextPunch) {
      state.current.punch = nextPunch;
      state.current.once = nextPunch % 2 ? "rig|Punch" : "rig|Punch_2";
      state.current.left = model.actions.get(state.current.once)?.getClip().duration ?? .7;
      restart = true;
    }
    const once = state.current.left > 0;
    const clip = once ? state.current.once : live.controls.forward || live.controls.strafe ? live.controls.sprint ? "rig|Run" : "rig|Walk" : "rig|Idle";
    transition(model.actions, state.current.clip, clip, once, restart);
    state.current.clip = clip;
    gl.domElement.parentElement?.setAttribute("data-viewmodel-animation", clip);
    gl.domElement.parentElement?.setAttribute("data-viewmodel-animation-time", String(model.actions.get(clip)?.time ?? 0));
    model.mixer.update(dt);
  });
  useEffect(() => {
    model.actions.get("rig|Idle")?.play();
    return () => { model.mixer.stopAllAction(); };
  }, [model]);
  return <primitive object={model.wrapper} />;
}

function HeldRung({ live }: { live: Live }) {
  const group = useRef<THREE.Group>(null), mesh = useRef<THREE.Mesh>(null);
  useEffect(() => { mesh.current?.layers.set(1); }, []);
  useFrame(() => {
    if (group.current) group.current.visible = live.heldItem === "rung" && itemCount(live.session, "rung") > 0;
  });
  return <group ref={group} position={[.22, -.2, -.52]} rotation={[0, -.2, Math.PI / 2 - .15]}>
    <mesh ref={mesh}><boxGeometry args={[.68, .09, .09]} /><meshStandardMaterial color={colorToken("wood")} depthTest depthWrite /></mesh>
  </group>;
}

function HeldFirework({ live }: { live: Live }) {
  const group = useRef<THREE.Group>(null);
  const motion = useRef({ serial: live.fireworkThrow ?? 0, age: 1 });
  useFrame((_, delta) => {
    const item = group.current;
    if (!item) return;
    if (motion.current.serial !== (live.fireworkThrow ?? 0)) {
      motion.current.serial = live.fireworkThrow ?? 0;
      motion.current.age = 0;
    } else motion.current.age += Math.min(delta, .05);
    const t = Math.max(0, 1 - motion.current.age / .28);
    item.visible = live.heldItem === "firework" && live.session.inv.fireworks > 0;
    item.position.set(.22 + t * .28, -.2 + t * .1, -.52 - t * .48);
    item.rotation.set(t * -.65, -.2, -.15 + t * .35);
  });
  return <group ref={group}>
    <FireworkModel size={.34} layer={1} />
  </group>;
}

// Draw hands with real depth relationships, but after the world so walls cannot cut them off.
function ViewmodelPass() {
  const initialized = useRef<THREE.Scene | null>(null);
  useFrame(({ gl, scene, camera }) => {
    const mask = camera.layers.mask, background = scene.background, fog = scene.fog, autoClear = gl.autoClear;
    if (initialized.current !== scene) {
      scene.traverse(o => { const light = o as THREE.Light & { isAmbientLight?: boolean; isHemisphereLight?: boolean; isDirectionalLight?: boolean }; if (light.isAmbientLight || light.isHemisphereLight || light.isDirectionalLight) o.layers.enable(1); });
      initialized.current = scene;
    }
    // Priority 1 replaces Fiber's automatic render; these are exactly two passes.
    // Count both passes so the hardware probe doesn't report only the hands.
    const autoReset = gl.info.autoReset;
    gl.info.autoReset = false; gl.info.reset();
    camera.layers.set(0); gl.autoClear = true; gl.render(scene, camera);
    gl.autoClear = false; gl.clearDepth(); scene.background = null; scene.fog = null;
    camera.layers.set(1); gl.render(scene, camera);
    camera.layers.mask = mask; scene.background = background; scene.fog = fog; gl.autoClear = autoClear;
    gl.info.autoReset = autoReset;
  }, 1);
  return null;
}
export function Viewmodel({ live }: { live: Live }) {
  return <><ViewmodelPass /><Fists live={live} /><HeldRung live={live} /><Suspense fallback={null}><HeldFirework live={live} /></Suspense></>;
}

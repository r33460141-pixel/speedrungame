import { getLevel } from "./rules";
import { Canvas, useFrame, useLoader } from "@react-three/fiber";
import { Suspense, useLayoutEffect, useMemo, useEffect, useRef } from "react";
import * as THREE from "three";
import { useGLTF, useAnimations } from "@react-three/drei";
import { USDLoader } from "three/examples/jsm/loaders/USDLoader.js";
import { SkeletonUtils } from "three-stdlib";
import { SIZE, WALL_H } from "@/game/maze";
import { LEVELS, PITWALL_TRAP_FALL_SECONDS, usesCaptainClark, lightState, advanceSession, dropPose, nearby, nearThing, rungCount, visibleProp, type Session, type Controls, type Player } from "./rules";
import { colorToken, makeMaterials, type Materials } from "./materials";
import entityModel from "@/assets/models/supplied-entity.glb.asset.json";
import clarkRunningAsset from "@/assets/models/supplied-clark.glb.asset.json";
import playerAsset from "@/assets/models/supplied-player.usdz.asset.json";
import mapAsset from "@/assets/models/supplied-lobby.glb.asset.json";
import fistsAsset from "@/assets/models/supplied-fists.glb.asset.json";
import exitSignUrl from "@/assets/models/exit_sign.glb?url";
import { AnimatedCharacter } from "./AnimatedCharacter";
import { HazmatAvatar, ImportedMap } from "./UploadedModels";
import { Viewmodel } from "./Viewmodel";
import { MAP_LADDER, VENT_DROP, VENT_DROP_HALF_DEPTH, VENT_DROP_HALF_WIDTH, VENT_END, VENT_FLOOR, VENT_START } from "./uploaded-map";
import { gameSound } from "./sound";
import { ModelBoundary } from "./ModelBoundary";
import { FallbackMap } from "./FallbackMap";
import { UploadedDesk, UploadedProp, deskAsset, keyAsset } from "./FurnitureModels";
import { RenderBudget } from "@/game/RenderBudget";
import { NearbyLights } from "./NearbyLights";
import { preloadItemArtwork } from "./ItemArtwork";
import { lightsLit } from "@/game/render-performance";
import { FireworkModel, fireworkModelUrl } from "./FireworkModel";
import type { ItemKind } from "./inventory";
import { drawEntitySkin, type EntitySkin } from "./entity-skin";
import { HUT_WALLS } from "./furniture";

function FallbackCharacter({ monster = false }: { monster?: boolean }) {
  return <mesh position={[0, monster ? 1.2 : .98, 0]}>
    <capsuleGeometry args={[.3, monster ? 1.8 : 1.35, 4, 8]} />
    <meshStandardMaterial color={colorToken(monster ? "entity" : "suit")} />
  </mesh>;
}

function MonsterModel({ url, skin }: { url: string; skin: EntitySkin | null }) {
  const { scene, animations } = useGLTF(url);
  const lastAnimatedFrame = useRef(0);
  const image = useMemo(() => {
    if (!skin) return null;
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 512;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Could not create an Entity 3 image canvas.");
    const source = new Image(), texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.flipY = false;
    return { context, source, texture };
  }, [skin?.url]);
  useEffect(() => {
    if (!image || !skin) return;
    const loaded = () => { drawEntitySkin(image.context, image.source); image.texture.needsUpdate = true; };
    const failed = () => console.error("Could not load the uploaded Entity 3 image.");
    image.source.addEventListener("load", loaded);
    image.source.addEventListener("error", failed);
    image.source.src = skin.url;
    return () => {
      image.source.removeEventListener("load", loaded);
      image.source.removeEventListener("error", failed);
      image.texture.dispose();
    };
  }, [image, skin?.url]);
  useFrame(({ clock }) => {
    if (!skin?.animated || !image || !image.source.complete || !image.source.naturalWidth) return;
    if (clock.elapsedTime - lastAnimatedFrame.current < 1 / 24) return;
    lastAnimatedFrame.current = clock.elapsedTime;
    drawEntitySkin(image.context, image.source);
    image.texture.needsUpdate = true;
  });
  const clone = useMemo(() => {
    const c = SkeletonUtils.clone(scene) as THREE.Group;
    const box = new THREE.Box3().setFromObject(c), size = box.getSize(new THREE.Vector3());
    c.scale.setScalar(2.4 / Math.max(size.x, size.y, size.z));
    const fit = new THREE.Box3().setFromObject(c), center = fit.getCenter(new THREE.Vector3());
    c.position.set(-center.x, -fit.min.y, -center.z);
    c.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      o.castShadow = true;
      if (url === entityModel.url && o.material instanceof THREE.MeshStandardMaterial) {
        const material = o.material.clone();
        if (image) { material.map = image.texture; material.needsUpdate = true; }
        if (material.name === "material_0") { material.emissive.copy(colorToken("light")); material.emissiveMap = material.map; material.emissiveIntensity = .85; }
        o.material = material;
      }
    });
    return c;
  }, [scene, image?.texture]);
  const { actions, names } = useAnimations(animations, clone);
  useEffect(() => {
    const clip = names.includes("run") ? "run" : names[0], action = clip ? actions[clip] : undefined;
    if (action) action.reset().setEffectiveTimeScale(1).fadeIn(0.3).play();
    return () => { action?.fadeOut(0.3); };
  }, [actions, names]);
  return <primitive object={clone} />;
}

export interface Live { session: Session; controls: Controls; pitch: number; paused: boolean; use: boolean; touchX: number; touchY: number; touchJump?: boolean; shot?: number; punch?: number; aiming?: boolean; unarmed?: boolean; heldItem?: ItemKind | null; fireworkThrow?: number }
function Architecture({ s, mats, revision }: { s: Session; mats: Materials; revision: number }) {
  const walls = useRef<THREE.InstancedMesh>(null), floors = useRef<THREE.InstancedMesh>(null), ceilings = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const matrix = new THREE.Matrix4();
    for (const [ref, kind] of [[walls, "wall"], [floors, "floor"], [ceilings, "ceiling"]] as const) {
      const mesh = ref.current; if (!mesh) continue; let count = 0;
      for (let y = -1; y <= WALL_H; y++) for (let z = 0; z < SIZE; z++) for (let x = 0; x < SIZE; x++) {
        if (!s.vox.get(x, y, z)) continue;
        if (kind === "floor" ? y !== -1 : kind === "ceiling" ? y !== WALL_H || s.vox.outdoor : y < 0 || y === WALL_H) continue;
        if (kind === "wall" && !s.vox.exposed(x, y, z)) continue;
        matrix.makeTranslation(x + .5, y + .5, z + .5); mesh.setMatrixAt(count++, matrix);
      }
      mesh.count = count; mesh.instanceMatrix.needsUpdate = true; mesh.computeBoundingSphere();
    }
  }, [s, revision]);
  return <group>
    <instancedMesh ref={walls} args={[undefined, mats.wall, 5000]}><boxGeometry /></instancedMesh>
    <instancedMesh ref={floors} args={[undefined, mats.floor, 2000]}><boxGeometry /></instancedMesh>
    {!s.vox.outdoor && <instancedMesh ref={ceilings} args={[undefined, mats.ceiling, 2000]}><boxGeometry /></instancedMesh>}
  </group>;
}
function Box({ at, size, material }: { at: [number, number, number]; size: [number, number, number]; material: THREE.Material }) {
  return <mesh position={at} material={material}><boxGeometry args={size} /></mesh>;
}

function RemotePlayer({ player }: { player: Player }) {
  const group = useRef<THREE.Group>(null);
  const target = useMemo(() => new THREE.Vector3(), []);
  useFrame((_, delta) => {
    if (!group.current) return;
    const blend = 1 - Math.exp(-delta * 14);
    group.current.position.lerp(target.set(player.x, player.y, player.z), blend);
    group.current.rotation.y = player.yaw; group.current.visible = player.alive;
  });
  return <group ref={group} position={[player.x, player.y, player.z]} visible={player.alive}><ModelBoundary assetUrl={playerAsset.url} fallback={<FallbackCharacter />}><Suspense fallback={<FallbackCharacter />}><HazmatAvatar player={player} /></Suspense></ModelBoundary></group>;
}

function KeyShape({ mats }: { mats: Materials }) {
  return <group rotation-x={-Math.PI / 2}>
    <mesh material={mats.key}><torusGeometry args={[.16, .045, 8, 16]} /></mesh>
    <Box at={[.29, 0, 0]} size={[.38, .06, .055]} material={mats.key} />
    <Box at={[.4, -.07, 0]} size={[.055, .15, .055]} material={mats.key} />
  </group>;
}
function ExitSignModel({ session }: { session: Session }) {
  const { scene } = useGLTF(exitSignUrl);
  const glow = useRef<THREE.PointLight>(null), lastLit = useRef<boolean | null>(null);
  const model = useMemo(() => {
    const clone = scene.clone(true), emissiveMaterials: THREE.MeshStandardMaterial[] = [];
    clone.traverse(object => {
      if (!(object instanceof THREE.Mesh)) return;
      const makeEmissive = (source: THREE.Material) => {
        const material = source.clone();
        if (material instanceof THREE.MeshStandardMaterial) {
          material.emissive.copy(material.color);
          material.emissiveMap = material.map;
          material.emissiveIntensity = .35;
          emissiveMaterials.push(material);
        }
        return material;
      };
      object.material = Array.isArray(object.material)
        ? object.material.map(makeEmissive)
        : makeEmissive(object.material);
      object.castShadow = true;
      object.receiveShadow = true;
    });
    clone.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(clone);
    const size = bounds.getSize(new THREE.Vector3()), center = bounds.getCenter(new THREE.Vector3());
    const scale = 1.25 / Math.max(size.x, size.y, size.z, .001);
    const holder = new THREE.Group();
    holder.add(clone);
    holder.scale.setScalar(scale);
    holder.position.set(-center.x * scale, -center.y * scale, -center.z * scale);
    return { holder, emissiveMaterials };
  }, [scene]);
  useFrame(() => {
    const lit = lightsLit(lightState(session.elapsed, session.timeLimit), session.elapsed);
    if (lit === lastLit.current) return;
    lastLit.current = lit;
    for (const material of model.emissiveMaterials) material.emissiveIntensity = lit ? .35 : 1.8;
    if (glow.current) glow.current.intensity = lit ? .35 : 2.5;
  });
  return <>
    <primitive object={model.holder} dispose={null} />
    <pointLight ref={glow} position={[0, 0, .2]} color="#8cffae" intensity={.35} distance={3.5} decay={2} />
  </>;
}
function ExitSignFallback() {
  return <group>
    <mesh><boxGeometry args={[1.25, .34, .06]} /><meshBasicMaterial color="#087d36" /></mesh>
    <mesh position={[0, 0, .035]}><boxGeometry args={[.82, .18, .012]} /><meshBasicMaterial color="white" /></mesh>
  </group>;
}
// Nine rung slots: three are gone until the found rungs are fitted, two stay chipped for good.
const LADDER_SLOTS = ["whole", "notched", "missing", "whole", "missing", "splintered", "whole", "missing", "whole"] as const;
function Ladder({ repaired, rungsPlaced, mats }: { repaired: boolean; rungsPlaced: number; mats: Materials }) {
  return <group scale-y={VENT_FLOOR / 3.4}>
    <Box at={[-.45, 1.7, 0]} size={[.09, 3.4, .12]} material={mats.ladder} /><Box at={[.45, 1.7, 0]} size={[.09, 3.4, .12]} material={mats.ladder} />
    {LADDER_SLOTS.map((slot, i) => {
      const missingIndex = slot === "missing" ? LADDER_SLOTS.slice(0, i + 1).filter(value => value === "missing").length - 1 : -1;
      const rungPlaced = slot === "missing" && (repaired || rungsPlaced > missingIndex);
      return <group key={i} position={[0, .25 + i * .35, 0]}>
      {(slot === "whole" || rungPlaced) && <Box at={[0, 0, 0]} size={[.9, .08, .12]} material={mats.ladder} />}
      {slot === "missing" && !rungPlaced && <>
        {/* Broken-off stubs show where a rung used to be. */}
        <group position={[-.37, 0, 0]} rotation-z={-.35}><Box at={[0, 0, 0]} size={[.1, .07, .11]} material={mats.ladder} /></group>
        <group position={[.38, -.01, 0]} rotation-z={.5}><Box at={[0, 0, 0]} size={[.07, .06, .1]} material={mats.ladder} /></group>
      </>}
      {slot === "notched" && <>
        {/* A bite out of the top edge, off-centre. */}
        <Box at={[-.26, 0, 0]} size={[.38, .08, .12]} material={mats.ladder} />
        <Box at={[.03, -.022, -.015]} size={[.2, .036, .09]} material={mats.ladder} />
        <Box at={[.29, 0, 0]} size={[.32, .08, .12]} material={mats.ladder} />
      </>}
      {slot === "splintered" && <>
        {/* The front face has split away near one rail, leaving a thin jagged end. */}
        <Box at={[-.14, 0, 0]} size={[.62, .08, .12]} material={mats.ladder} />
        <Box at={[.24, .012, -.03]} size={[.14, .05, .06]} material={mats.ladder} />
        <Box at={[.38, -.008, -.035]} size={[.14, .034, .05]} material={mats.ladder} />
        <group position={[.2, -.05, .05]} rotation-z={-.6}><Box at={[0, 0, 0]} size={[.12, .02, .02]} material={mats.ladder} /></group>
      </>}
    </group>;
    })}
  </group>;
}
// Interactions re-render in place: remounting would rebuild every prop model and blank it for a frame.
function Props({ s, mats }: { s: Session; mats: Materials }) {
  const level = getLevel(s.index);
  const ventLength = VENT_END.z - VENT_START.z + 1;
  const ventCenterZ = (VENT_START.z + VENT_END.z + 1) / 2;
  const dropStart = VENT_DROP.z - VENT_DROP_HALF_DEPTH;
  const dropEnd = VENT_DROP.z + VENT_DROP_HALF_DEPTH;
  const floorSegments = [
    { start: VENT_START.z, end: dropStart },
    { start: dropEnd, end: VENT_END.z + 1 },
  ];
  const ventEndOffset = ventLength / 2 + .1;
  const ventLightCount = Math.ceil(ventLength / 2.5);
  const ventLights = Array.from({ length: ventLightCount }, (_, i) =>
    -ventLength / 2 + 1.5 + i * (ventLength - 3) / (ventLightCount - 1))
    .filter(z => Math.abs(z - (VENT_DROP.z - ventCenterZ)) > VENT_DROP_HALF_DEPTH + .3);
  return <group>
    {s.index === 0 && <>
      <group position={[MAP_LADDER.x, VENT_FLOOR, ventCenterZ]}>
        {floorSegments.filter(({ start, end }) => end > start).map(({ start, end }, i) => {
          const length = end - start;
          return <Box key={`floor-${i}`} at={[0, -.1, (start + end) / 2 - ventCenterZ]} size={[2.6, .2, length]} material={mats.metal} />;
        })}
        {[-1, 1].map(side => <Box key={`drop-side-${side}`} at={[side * (VENT_DROP_HALF_WIDTH + (1.3 - VENT_DROP_HALF_WIDTH) / 2), -.1, VENT_DROP.z - ventCenterZ]} size={[1.3 - VENT_DROP_HALF_WIDTH, .2, VENT_DROP_HALF_DEPTH * 2]} material={mats.metal} />)}
        {[-1, 1].map((side) => <Box key={`vent-wall-${side}`} at={[side * 1.2, 1.1, 0]} size={[.2, 2.2, ventLength]} material={mats.metal} />)}
        <Box at={[0, 2.28, 0]} size={[2.6, .15, ventLength]} material={mats.metal} />
        <Box at={[0, 1.1, ventEndOffset]} size={[2.6, 2.2, .2]} material={mats.metal} />
        {dropStart > VENT_START.z && <Box at={[0, 1.1, -ventEndOffset]} size={[2.6, 2.2, .2]} material={mats.metal} />}
        {ventLights.map((z, i) => <Box key={i} at={[0, 2.16, z]} size={[2, .03, .15]} material={mats.light} />)}
      </group>
    </>}
    {s.props.filter((p) => visibleProp(s, p)).map((p) => {
      const pose = dropPose(s, p);
      return <group key={p.id} position={[pose.x, pose.y, pose.z]}>
      {p.kind === "objective" && (s.index === 0 ? <>
        <ModelBoundary assetUrl={keyAsset.url} fallback={<KeyShape mats={mats} />}><Suspense fallback={<KeyShape mats={mats} />}><UploadedProp kind="key" /></Suspense></ModelBoundary>
      </> : <><Box at={[0, 0, 0]} size={[.55, .65, .16]} material={mats.metal} /><Box at={[0, .06, .1]} size={[.3, .35, .06]} material={mats.key} /></>)}
      {p.kind === "rung" && <Box at={[0, 0, 0]} size={[.75, .09, .09]} material={mats.ladder} />}
      {p.kind === "firework" && <group rotation-z={Math.PI / 2}>
        <ModelBoundary assetUrl={fireworkModelUrl} fallback={<FireworkShape rotation={0} />}>
          <Suspense fallback={<FireworkShape rotation={0} />}><FireworkModel size={p.id.startsWith("drawer-loot-") ? .34 : .65} /></Suspense>
        </ModelBoundary>
      </group>}
      {p.kind === "ladder" && <Ladder repaired={s.repaired} rungsPlaced={s.rungsPlaced} mats={mats} />}
      {p.kind === "exit" && <>
        {s.index !== 0 && <Box at={[0, 1.15, .25]} size={[1.7, 2.3, .18]} material={mats.metal} />}
        <Box at={[0, 2.45, .12]} size={[1.5, .22, .07]} material={s.index === 0 ? mats.ceiling : mats.exit} />
        <group position={[0, 2.78, .18]}>
          <ModelBoundary assetUrl={exitSignUrl} fallback={<ExitSignFallback />}>
            <Suspense fallback={<ExitSignFallback />}><ExitSignModel session={s} /></Suspense>
          </ModelBoundary>
        </group>
      </>}
      </group>;
    })}
    {s.desks.map((desk, i) => <group key={`desk-${i}`} position={[desk.x, 0, desk.z]} rotation={[0, desk.rotation * Math.PI / 2, 0]}>
      <ModelBoundary assetUrl={deskAsset.url} fallback={null}><Suspense fallback={null}><UploadedDesk open={s.opened.includes(`drawer-${i}`)} /></Suspense></ModelBoundary>
    </group>)}
    {level.theme === "pools" && ([[12, 6], [20, 16], [13, 26]] as const).map(([x, z], i) => <Box key={i} at={[x, .015, z]} size={[7, .025, 5]} material={mats.water} />)}
    {["pipes", "electrical"].includes(level.theme) && [5, 15, 26].map((z) => <group key={z} position={[0, 0, z]}>
      <mesh position={[19, 3.7, 0]} rotation-z={Math.PI / 2} material={mats.metal}><cylinderGeometry args={[.22, .22, 34, 10]} /></mesh>
    </group>)}
    {level.theme === "hills" && HUT_WALLS.map(([x, z], i) => <group key={i} position={[x, 0, z]}>
      <Box at={[0, 1.5, 0]} size={[4, 3, 4]} material={mats.wall} />
      <mesh position={[0, 3.5, 0]} rotation-y={Math.PI / 4} material={mats.wood}><coneGeometry args={[3.5, 2, 4]} /></mesh>
      <Box at={[0, .9, 2.01]} size={[.8, 1.8, .06]} material={mats.metal} />
    </group>)}
  </group>;
}

function FireworkShape({ rotation }: { rotation: number }) {
  return <group rotation-z={rotation}>
    <mesh><cylinderGeometry args={[.1, .1, .55, 8]} /><meshStandardMaterial color="#a83232" /></mesh>
    <mesh position={[0, .3, 0]}><sphereGeometry args={[.07, 6, 4]} /><meshStandardMaterial color="#d5aa54" /></mesh>
  </group>;
}

function FireworkEffects({ session }: { session: Session }) {
  const projectiles = useRef(new Map<string, THREE.Group>());
  useFrame(() => {
    for (const projectile of session.projectiles) {
      const object = projectiles.current.get(projectile.id);
      if (!object) continue;
      object.position.set(projectile.x, projectile.y, projectile.z);
      object.rotation.set(projectile.age * 8, projectile.age * 11, projectile.age * 5);
    }
  });
  return <>
    {session.projectiles.map(projectile => <group key={projectile.id} ref={object => {
      if (object) projectiles.current.set(projectile.id, object);
      else projectiles.current.delete(projectile.id);
    }}>
      <FireworkModel size={.42} />
    </group>)}
    {session.explosions.map(effect => <FireworkBurst key={effect.id} effect={effect} />)}
  </>;
}

function FireworkBurst({ effect }: { effect: Session["explosions"][number] }) {
  const burst = useRef<THREE.Group>(null);
  useFrame(() => {
    const group = burst.current;
    if (!group) return;
    const progress = Math.min(effect.age / .42, 1);
    group.visible = effect.age < .42;
    group.scale.setScalar(.25 + progress * .9);
    group.rotation.y = progress * 1.2;
    group.traverse(object => {
      if (!(object instanceof THREE.Mesh)) return;
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      for (const material of materials) {
        if (!(material instanceof THREE.MeshBasicMaterial)) continue;
        material.opacity = material.name === "impact-core" ? 1 - Math.min(progress * 2, 1) : 1 - progress;
      }
    });
  });
  return <group ref={burst} position={[effect.x, effect.y + .08, effect.z]} visible={effect.age < .42}>
    <mesh>
      <sphereGeometry args={[.12, 8, 6]} />
      <meshBasicMaterial name="impact-core" color="#fff4b0" transparent depthWrite={false} toneMapped={false} />
    </mesh>
    <mesh rotation-x={Math.PI / 2}>
      <torusGeometry args={[.2, .035, 6, 12]} />
      <meshBasicMaterial color="#ffad32" transparent depthWrite={false} toneMapped={false} />
    </mesh>
    {Array.from({ length: 6 }, (_, i) => <group key={i} rotation-y={i * Math.PI / 3}>
      <mesh position={[.19, .035, 0]}>
        <boxGeometry args={[.24, .04, .04]} />
        <meshBasicMaterial color="#ffd45c" transparent depthWrite={false} toneMapped={false} />
      </mesh>
    </group>)}
  </group>;
}

function Scene({ live, revision, entitySkin, onInteraction, onEnd }: { live: Live; revision: number; entitySkin: EntitySkin | null; onInteraction: () => void; onEnd: () => void }) {
  const s = live.session, level = getLevel(s.index), mats = useMemo(() => makeMaterials(level.theme), [level.theme]);
  const entity = useRef<THREE.Group>(null), hand = useRef<THREE.Group>(null), lamps = useRef<THREE.Group>(null);
  const ambient = useRef<THREE.AmbientLight>(null), ready = useRef(false), ended = useRef(false), prompt = useRef("");
  const glReady = useRef<HTMLElement | null>(null);
  const soundState = useRef({ grounded: true, nextStep: 0 });
  const eyeHeight = useRef(live.controls.crouch ? .85 : 1.55);
  const deathPrepared = useRef(false);
  const warmed = useRef(0), warmTick = useRef(0);
  useFrame(({ gl, scene, camera }) => {
    // The creature stays hidden until it spawns. Build its shaders and textures as soon as
    // its model arrives, so the first sighting does not freeze the frame.
    if (entity.current && warmTick.current++ % 30 === 0) {
      let meshes = 0; entity.current.traverse(o => { if (o instanceof THREE.Mesh) meshes++; });
      if (meshes !== warmed.current) {
        warmed.current = meshes;
        if (meshes) {
          const renderer = gl as THREE.WebGLRenderer;
          renderer.compile(entity.current, camera, scene);
          entity.current.traverse(o => {
            if (!(o instanceof THREE.Mesh)) return;
            for (const material of Array.isArray(o.material) ? o.material : [o.material]) for (const value of Object.values(material)) if (value instanceof THREE.Texture) renderer.initTexture(value);
          });
        }
      }
    }
    glReady.current = gl.domElement.parentElement;
    if (import.meta.env.DEV) { const view = window as unknown as { __backroomsView?: { scene: THREE.Scene; gl: THREE.WebGLRenderer } }; if (view.__backroomsView?.scene !== scene) view.__backroomsView = { scene, gl: gl as THREE.WebGLRenderer }; }
    if (!ready.current && s.index !== 0) { gl.domElement.parentElement?.setAttribute("data-scene-ready", "1"); ready.current = true; }
  }, -2);
  useFrame(({ camera }, delta) => {
    if (!live.paused) {
      advanceSession(s, live.controls, delta);
      const moving = Math.hypot(s.body.vx ?? 0, s.body.vz ?? 0) > .5;
      if (soundState.current.grounded && !s.body.grounded && (s.body.vy ?? 0) > 0) gameSound("jump");
      if (!soundState.current.grounded && s.body.grounded) gameSound("land");
      if (s.body.grounded && moving && s.elapsed > soundState.current.nextStep) { gameSound(s.climbed ? "vent" : "step"); soundState.current.nextStep = s.elapsed + (live.controls.sprint ? .3 : .48); }
      soundState.current.grounded = s.body.grounded;
      if (live.use) { live.use = false; onInteraction(); }
      if ((s.dead || s.complete || s.failed) && !ended.current) { ended.current = true; onEnd(); }
    }
    const bob = live.controls.forward || live.controls.strafe ? Math.sin(s.elapsed * (live.controls.sprint ? 14 : 9)) * .04 : 0;
    eyeHeight.current += ((live.controls.crouch ? .85 : 1.55) - eyeHeight.current) * (1 - Math.exp(-12 * Math.min(delta, .05)));
    // Keep gait motion in the hands, not the player's entire view.
    camera.rotation.order = "YXZ"; camera.position.set(s.body.x, s.body.y + eyeHeight.current, s.body.z);
    camera.rotation.set(live.pitch, live.controls.yaw, 0, "YXZ");
    if (hand.current) { hand.current.position.copy(camera.position); hand.current.quaternion.copy(camera.quaternion); hand.current.rotateZ(bob * .6); }
    const lit = lightsLit(lightState(s.elapsed, s.timeLimit), s.elapsed);
    if (entity.current) {
      const fall = s.pitwallFallStarted === null ? 0 : Math.min(1, Math.max(0, (s.elapsed - s.pitwallFallStarted) / PITWALL_TRAP_FALL_SECONDS));
      entity.current.visible = s.monster.active;
      entity.current.position.set(s.monster.x, -fall * 2.5, s.monster.z);
      entity.current.rotation.y = usesCaptainClark(s) ? s.monster.yaw : Math.PI + s.monster.yaw;
    }
    if (lamps.current) lamps.current.visible = lit;
    if (ambient.current) ambient.current.intensity = lit ? .55 : .1;
    if (s.dead && entity.current) {
      const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
      entity.current.visible = true;
      entity.current.position.copy(camera.position).addScaledVector(forward, 1.5); entity.current.position.y -= 1.65;
      entity.current.rotation.y = (usesCaptainClark(s) ? 0 : Math.PI) + Math.atan2(camera.position.x - entity.current.position.x, camera.position.z - entity.current.position.z);
      if (hand.current) hand.current.visible = false;
      if (!deathPrepared.current) {
        entity.current.traverse(o => { if (o instanceof THREE.Mesh) { o.frustumCulled = false; o.renderOrder = 101; const materials = Array.isArray(o.material) ? o.material : [o.material]; for (const m of materials) { m.depthTest = false; m.depthWrite = false; if (m.name === "material_0") o.renderOrder = 102; } } });
        deathPrepared.current = true;
      }
      glReady.current?.setAttribute("data-death-ready", "1");
    }
    const p = nearby(s), thing = nearThing(s);
    const ladderPrompt = s.climbing
      ? s.climbing.direction === "up" ? "W · Climbing (S reverses)" : "S · Climbing (W reverses)"
      : s.body.y >= VENT_FLOOR - .1
          ? "S · Climb down"
        : "W · Climb ladder";
    const text = p ? p.kind === "exit" ? s.index === 0 ? "Q · Open exit door" : "Q · Exit" : p.kind === "ladder" ? s.repaired ? ladderPrompt : rungCount(s) > s.rungsPlaced ? `Q · Place rung (${s.rungsPlaced}/3)` : `Q · Find rungs (${s.rungsPlaced}/3)` : `Q · ${p.kind === "rung" ? "Ladder rung" : p.kind === "firework" ? "Firework" : level.item}` : thing ? s.opened.includes(`drawer-${thing.i}`) ? "Open drawer" : "Q · Open drawer" : "";
    if (text !== prompt.current) { prompt.current = text; const el = document.getElementById("backrooms-prompt"); if (el) el.textContent = text; }
  });
  const clark = usesCaptainClark(s);
  return <>
    <color attach="background" args={[colorToken(level.theme === "hills" ? "sky" : "fog")]} />
    <fog attach="fog" args={[colorToken(level.theme === "hills" ? "sky" : "fog"), 15, level.theme === "hills" ? 60 : 43]} />
    <ambientLight ref={ambient} intensity={.55} /><hemisphereLight args={[colorToken("light"), colorToken("metal"), .6]} />
    <directionalLight position={[10, 20, 5]} intensity={level.theme === "hills" ? 2 : .3} />
    {s.index === 0 ? <ModelBoundary assetUrl={mapAsset.url} fallback={<FallbackMap session={s} mats={mats} />}><Suspense fallback={<FallbackMap session={s} mats={mats} />}><ImportedMap session={s} /></Suspense></ModelBoundary> : <Architecture s={s} mats={mats} revision={revision} />}
    <Props s={s} mats={mats} />
    <FireworkEffects session={s} />
    {s.others.map((player) => <RemotePlayer key={player.id} player={player} />)}
    <group ref={lamps}>
      {[5, 16, 27, 34].flatMap((z) => [7, 27].map((x) => <group key={`${x},${z}`} position={[x, 4.85, z]}>
        <Box at={[0, 0, 0]} size={[2.4, .08, .55]} material={mats.metal} /><Box at={[0, -.055, 0]} size={[2.1, .035, .35]} material={mats.light} />
      </group>))}
    </group>
    <NearbyLights session={s} alarm={level.theme === "run"} />
    <group ref={entity} visible={false}>
      <ModelBoundary assetUrl={clark ? clarkRunningAsset.url : entityModel.url} fallback={<FallbackCharacter monster />}>
      {clark ? <Suspense fallback={null}><AnimatedCharacter monster={s.monster} /></Suspense> : <Suspense fallback={null}><MonsterModel url={entityModel.url} skin={s.index === 0 ? entitySkin : null} /></Suspense>}
      </ModelBoundary>
    </group>
    <group ref={hand}>
      <ModelBoundary assetUrl={fistsAsset.url} fallback={null}><Suspense fallback={null}><Viewmodel live={live} /></Suspense></ModelBoundary>
    </group>
  </>;
}
export function BackroomsCanvas(props: { live: Live; revision: number; entitySkin: EntitySkin | null; onInteraction: () => void; onEnd: () => void }) {
  // Fetch models that only appear mid-run while the briefing is still on screen.
  useEffect(() => {
    for (const url of [fistsAsset.url, keyAsset.url, fireworkModelUrl, exitSignUrl]) useGLTF.preload(url);
    // Other explorers wear this suit.
    useLoader.preload(USDLoader, playerAsset.url);
    preloadItemArtwork();
  }, []);
  return <Canvas dpr={1} camera={{ fov: 75, near: .05, far: 100 }} gl={{ antialias: false, powerPreference: "high-performance" }}><RenderBudget /><Scene key={props.live.session.index + ":" + props.live.session.seed} {...props} /></Canvas>;
}

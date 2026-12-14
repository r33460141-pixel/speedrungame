import { getLevel } from "./rules";
import { Canvas, useFrame, useLoader } from "@react-three/fiber";
import { Suspense, useLayoutEffect, useMemo, useEffect, useRef } from "react";
import * as THREE from "three";
import { useGLTF, useAnimations } from "@react-three/drei";
import { USDLoader } from "three/examples/jsm/loaders/USDLoader.js";
import { SkeletonUtils } from "three-stdlib";
import { SIZE, WALL_H } from "@/game/maze";
import { LEVELS, FIREWORK_EFFECT_SECONDS, PITWALL_TRAP_FALL_SECONDS, usesCaptainClark, lightState, advanceSession, dropPose, nearby, nearThing, rungCount, visibleProp, type Session, type Controls, type Player } from "./rules";
import { colorToken, makeMaterials, type Materials } from "./materials";
import entityModel from "@/assets/models/supplied-entity.glb.asset.json";
import clarkRunningAsset from "@/assets/models/supplied-clark.glb.asset.json";
import playerAsset from "@/assets/models/supplied-player.usdz.asset.json";
import mapAsset from "@/assets/models/supplied-lobby.glb.asset.json";
import fistsAsset from "@/assets/models/supplied-fists.glb.asset.json";
import { AnimatedCharacter } from "./AnimatedCharacter";
import { HazmatAvatar, ImportedMap } from "./UploadedModels";
import { Viewmodel } from "./Viewmodel";
import { MAP_LADDER, VENT_END, VENT_FLOOR } from "./uploaded-map";
import { gameSound } from "./sound";
import { ModelBoundary } from "./ModelBoundary";
import { FallbackMap } from "./FallbackMap";
import { UploadedDesk, UploadedProp, deskAsset, keyAsset } from "./FurnitureModels";
import { RenderBudget } from "@/game/RenderBudget";
import { NearbyLights } from "./NearbyLights";
import { preloadItemArtwork } from "./ItemArtwork";
import { lightsLit } from "@/game/render-performance";
import { FireworkModel, fireworkModelUrl } from "./FireworkModel";
import fireworkVideoUrl from "@/assets/models/vecteezy_bomb-throw-explosion-animation-effect-on-green-screen_60569406.mp4?url";
import type { ItemKind } from "./inventory";

function FallbackCharacter({ monster = false }: { monster?: boolean }) {
  return <mesh position={[0, monster ? 1.2 : .98, 0]}>
    <capsuleGeometry args={[.3, monster ? 1.8 : 1.35, 4, 8]} />
    <meshStandardMaterial color={colorToken(monster ? "entity" : "suit")} />
  </mesh>;
}

function MonsterModel({ url }: { url: string }) {
  const { scene, animations } = useGLTF(url);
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
        if (material.name === "material_0") { material.emissive.copy(colorToken("light")); material.emissiveMap = material.map; material.emissiveIntensity = .85; }
        o.material = material;
      }
    });
    return c;
  }, [scene]);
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
    <mesh material={mats.key}><torusGeometry args={[.12, .035, 8, 16]} /></mesh>
    <Box at={[.22, 0, 0]} size={[.28, .05, .045]} material={mats.key} />
    <Box at={[.33, -.06, 0]} size={[.045, .12, .045]} material={mats.key} />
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
  return <group>
    {s.index === 0 && <>
      <group position={[MAP_LADDER.x, VENT_FLOOR, (MAP_LADDER.z + VENT_END.z + 1) / 2]}>
        <Box at={[0, -.1, 0]} size={[2.6, .2, 9]} material={mats.metal} />
        {[-1, 1].map((side) => <Box key={side} at={[side * 1.2, 1.1, 0]} size={[.2, 2.2, 9]} material={mats.metal} />)}
        <Box at={[0, 2.28, 0]} size={[2.6, .15, 9]} material={mats.metal} />
        <Box at={[0, 1.1, 4.6]} size={[2.6, 2.2, .2]} material={mats.metal} />
        <Box at={[0, 1.1, -4.6]} size={[2.6, 2.2, .2]} material={mats.metal} />
        {[0, 2, 4, 6].map((z) => <Box key={z} at={[0, 2.16, z - 3]} size={[2, .03, .15]} material={mats.light} />)}
      </group>
    </>}
    {s.props.filter((p) => visibleProp(s, p)).map((p) => {
      const pose = dropPose(s, p);
      return <group key={p.id} position={[pose.x, pose.y, pose.z]}>
      {p.kind === "objective" && (s.index === 0 ? <>
        <ModelBoundary assetUrl={keyAsset.url} fallback={<KeyShape mats={mats} />}><Suspense fallback={<KeyShape mats={mats} />}><UploadedProp kind="key" /></Suspense></ModelBoundary>
      </> : <><Box at={[0, 0, 0]} size={[.55, .65, .16]} material={mats.metal} /><Box at={[0, .06, .1]} size={[.3, .35, .06]} material={mats.key} /></>)}
      {p.kind === "rung" && <Box at={[0, 0, 0]} size={[.75, .09, .09]} material={mats.wood} />}
      {p.kind === "firework" && <group rotation-z={Math.PI / 2}>
        <ModelBoundary assetUrl={fireworkModelUrl} fallback={<FireworkShape rotation={0} />}>
          <Suspense fallback={<FireworkShape rotation={0} />}><FireworkModel size={p.id.startsWith("drawer-loot-") ? .34 : .65} /></Suspense>
        </ModelBoundary>
      </group>}
      {p.kind === "ladder" && <Ladder repaired={s.repaired} rungsPlaced={s.rungsPlaced} mats={mats} />}
      {p.kind === "exit" && <>
        {s.index !== 0 && <Box at={[0, 1.15, .25]} size={[1.7, 2.3, .18]} material={mats.metal} />}
        <Box at={[0, 2.45, .12]} size={[1.5, .22, .07]} material={s.index === 0 ? mats.ceiling : mats.exit} />
      </>}
      </group>;
    })}
    {s.desks.map(({ x, z }, i) => <group key={`desk-${i}`} position={[x, 0, z]}>
      <ModelBoundary assetUrl={deskAsset.url} fallback={null}><Suspense fallback={null}><UploadedDesk open={s.opened.includes(`drawer-${i}`)} /></Suspense></ModelBoundary>
    </group>)}
    {level.theme === "pools" && ([[12, 6], [20, 16], [13, 26]] as const).map(([x, z], i) => <Box key={i} at={[x, .015, z]} size={[7, .025, 5]} material={mats.water} />)}
    {["pipes", "electrical"].includes(level.theme) && [5, 15, 26].map((z) => <group key={z} position={[0, 0, z]}>
      <mesh position={[19, 3.7, 0]} rotation-z={Math.PI / 2} material={mats.metal}><cylinderGeometry args={[.22, .22, 34, 10]} /></mesh>
    </group>)}
    {level.theme === "hills" && ([[5, 12], [25, 15], [8, 29]] as const).map(([x, z], i) => <group key={i} position={[x, 0, z]}>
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

function FireworkExplosion({ effect, session }: { effect: Session["explosions"][number]; session: Session }) {
  const mesh = useRef<THREE.Mesh>(null), flash = useRef<THREE.Mesh>(null), smoke = useRef<THREE.Mesh>(null);
  const light = useRef<THREE.PointLight>(null);
  const y = Math.max(effect.y + .65, .9);
  const video = useMemo(() => {
    const element = document.createElement("video");
    element.src = fireworkVideoUrl; element.muted = true; element.loop = false; element.playsInline = true; element.preload = "auto";
    return element;
  }, []);
  const texture = useMemo(() => {
    const result = new THREE.VideoTexture(video); result.colorSpace = THREE.SRGBColorSpace; return result;
  }, [video]);
  const material = useMemo(() => new THREE.ShaderMaterial({
    uniforms: { map: { value: texture }, fade: { value: 1 } },
    vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: "uniform sampler2D map; uniform float fade; varying vec2 vUv; void main() { vec4 color = texture2D(map, vUv); float green = max(0.0, color.g - max(color.r, color.b)); float alpha = 1.0 - smoothstep(0.08, 0.24, green); gl_FragColor = vec4(color.rgb, color.a * alpha * fade); }",
    transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
  }), [texture]);
  useEffect(() => {
    void video.play().catch(error => console.error("Could not play the Backrooms firework animation", error));
    return () => { video.pause(); video.removeAttribute("src"); video.load(); texture.dispose(); material.dispose(); };
  }, [video, texture, material]);
  useFrame(({ camera }) => {
    if (mesh.current) mesh.current.quaternion.copy(camera.quaternion);
    material.uniforms["fade"].value = video.ended ? 0 : Math.max(0, Math.min(1, (FIREWORK_EFFECT_SECONDS - effect.age) / .5));
    const flashProgress = Math.max(0, 1 - effect.age / .35);
    if (flash.current) {
      flash.current.scale.setScalar(.2 + flashProgress * 1.4);
      (flash.current.material as THREE.MeshBasicMaterial).opacity = flashProgress * .9;
    }
    const smokeProgress = Math.min(effect.age / 1.6, 1);
    if (smoke.current) {
      smoke.current.position.y = y + .25 + smokeProgress * .85;
      smoke.current.scale.setScalar(.3 + smokeProgress * .9);
      (smoke.current.material as THREE.MeshBasicMaterial).opacity = .5 * (1 - smokeProgress);
    }
    if (light.current) {
      const inDarkness = lightState(session.elapsed, session.timeLimit) === "dark";
      light.current.intensity = inDarkness ? 24 * Math.max(0, 1 - effect.age / 1.75) : 0;
    }
  });
  return <>
    <pointLight ref={light} position={[effect.x, y, effect.z]} color="#ffb45c" intensity={0} distance={16} decay={2} />
    <mesh ref={flash} position={[effect.x, y, effect.z]} renderOrder={19}>
      <sphereGeometry args={[.45, 12, 10]} /><meshBasicMaterial color="#ffb238" transparent opacity={.9} depthWrite={false} toneMapped={false} />
    </mesh>
    <mesh ref={mesh} position={[effect.x, y, effect.z]} renderOrder={20}>
      <planeGeometry args={[4.5, 4.5]} /><primitive object={material} attach="material" />
    </mesh>
    <mesh ref={smoke} position={[effect.x, y + .25, effect.z]} renderOrder={21}>
      <sphereGeometry args={[.42, 12, 10]} /><meshBasicMaterial color="#b9b7b0" transparent opacity={.5} depthWrite={false} />
    </mesh>
  </>;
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
    {session.explosions.map(effect => <FireworkExplosion key={effect.id} effect={effect} session={session} />)}
  </>;
}

function Scene({ live, revision, onInteraction, onEnd }: { live: Live; revision: number; onInteraction: () => void; onEnd: () => void }) {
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
      entity.current.rotation.y = usesCaptainClark(s) ? s.monster.yaw : Math.PI + Math.atan2(s.body.x - s.monster.x, s.body.z - s.monster.z);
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
    const text = p ? p.kind === "exit" ? s.index === 0 ? "Q · Open exit door" : "Q · Exit" : p.kind === "ladder" ? s.repaired ? s.body.y >= VENT_FLOOR - .1 ? "Q · Descend ladder" : "Q · Climb ladder" : rungCount(s) > s.rungsPlaced ? `Q · Place rung ${s.rungsPlaced + 1}/3` : `Q · Find rungs (${s.rungsPlaced}/3)` : `Q · ${p.kind === "rung" ? "Ladder rung" : p.kind === "firework" ? "Firework" : level.item}` : thing ? s.opened.includes(`drawer-${thing.i}`) ? "Open drawer" : "Q · Open drawer" : "";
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
      {clark ? <Suspense fallback={null}><AnimatedCharacter monster={s.monster} /></Suspense> : <Suspense fallback={null}><MonsterModel url={entityModel.url} /></Suspense>}
      </ModelBoundary>
    </group>
    <group ref={hand}>
      <ModelBoundary assetUrl={fistsAsset.url} fallback={null}><Suspense fallback={null}><Viewmodel live={live} /></Suspense></ModelBoundary>
    </group>
  </>;
}
export function BackroomsCanvas(props: { live: Live; revision: number; onInteraction: () => void; onEnd: () => void }) {
  // Fetch models that only appear mid-run while the briefing is still on screen.
  useEffect(() => {
    for (const url of [fistsAsset.url, keyAsset.url, fireworkModelUrl]) useGLTF.preload(url);
    // Other explorers wear this suit.
    useLoader.preload(USDLoader, playerAsset.url);
    preloadItemArtwork();
  }, []);
  return <Canvas dpr={1} camera={{ fov: 75, near: .05, far: 100 }} gl={{ antialias: false, powerPreference: "high-performance" }}><RenderBudget /><Scene key={props.live.session.index + ":" + props.live.session.seed} {...props} /></Canvas>;
}

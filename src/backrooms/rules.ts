import { rng, SIZE, WALL_H } from "@/game/maze";
import { Voxels, stepBody, PLAYER_H, PLAYER_R, SPEED, SPRINT, type Body } from "@/game/sim";
import { DESK_TOP, DRAWER_X, HUT_WALLS, TABLE_PARTS, deskLocalToWorld, deskWorldToLocal, drawerParts, overlapsFurniture, placeDesksAgainstWalls, placeFurniturePart, voxelCollision, type DeskPosition } from "./furniture";
import { MAP_TRANSFORM } from "./map-data";
import { configureUploadedMap, overlapsPitwallHole, MAP_START, MAP_KEY_SPOTS, MAP_LADDER, MAP_EXIT, VENT_FLOOR } from "./uploaded-map";
import { DEFAULT_TIME_LIMIT, validTimeLimitSeconds } from "./timer";

export const LEVEL_IDS = ["0", "1", "2", "3", "4.2", "37", "94", "!"] as const;
export type LevelId = typeof LEVEL_IDS[number];
export const PHASE_SECONDS = 60;
export const ENTITY_HUNT_SPEED = SPEED * SPRINT;
export const BACKROOMS_JUMP_V = 9.5;
const BACKROOMS_WALK_JUMP_IMPULSE = 3.2;
export const PITWALL_TRAP_BONUS_POINTS = 500;
export const PITWALL_TRAP_FALL_SECONDS = 1.25;
const LADDER_CLIMB_SECONDS = VENT_FLOOR / 2.4;
const LOBBY_RUNG_DESK_ZONES = [
  [0, 3, 4, 9],
  [1, 5, 6, 10],
  [2, 7, 8, 11],
] as const;
export const LEVELS = [
  { id: "0", name: "The Lobby", task: "Find 3 ladder rungs and repair the ladder. Collect the key in the vent, then open the door beyond the pitfalls.", item: "Key", required: 1, theme: "office", entity: "Entity 3" },
  { id: "1", name: "Habitable Zone", task: "Restore power with 3 fuses, then open the service door.", item: "Fuse", required: 3, theme: "garage", entity: "Captain Clark-inspired" },
  { id: "2", name: "Pipe Dreams", task: "Close 3 steam valves, then reach the maintenance door.", item: "Valve", required: 3, theme: "pipes", entity: "Bacteria-inspired" },
  { id: "3", name: "Electrical Station", task: "Reset 4 breakers and find the emergency exit.", item: "Breaker", required: 4, theme: "electrical", entity: "Bacteria-inspired" },
  { id: "4.2", name: "Abandoned Offices", task: "Collect 3 access cards and unlock the stairwell.", item: "Access card", required: 3, theme: "offices", entity: "Captain Clark-inspired" },
  { id: "37", name: "Sublimity", task: "Drain 3 pools using the controls, then leave through the tiled arch.", item: "Pool control", required: 3, theme: "pools", entity: "Bacteria-inspired" },
  { id: "94", name: "Motion", task: "Find 3 house emblems before entering the distant house.", item: "Emblem", required: 3, theme: "hills", entity: "Captain Clark-inspired" },
  { id: "!", name: "Run for Your Life", task: "Keep running. Reach the exit before the entity catches you.", item: "", required: 0, theme: "run", entity: "Bacteria-inspired" },
] as const;
export function getLevel(index: number) {
  const level = LEVELS[index];
  if (!level) throw new RangeError("Unknown Backrooms level");
  return level;
}
export const PHASES = [
  { name: "It hears you", info: "Lights go out every 30 s. Walk quietly or crouch." },
  { name: "It smells you", info: "It tracks sound and scent. Keep your distance." },
  { name: "Aggression", info: "It is faster and remembers you longer." },
  { name: "Full pursuit", info: "It hears, smells and sees you." },
  { name: "Final hunt", info: "It will not give up. Get out now." },
] as const;
export const DESK_SURVIVAL = 0.75, PEEK_SECONDS = 3;
export interface Prop { id: string; kind: "objective" | "rung" | "firework" | "ladder" | "exit" | Loot; x: number; y: number; z: number }
export interface Spot { x: number; z: number }
export interface Player { id: string; name: string; x: number; y: number; z: number; yaw: number; alive: boolean; hide: string | null; moving: boolean; sprint: boolean; crouch: boolean }
export interface Monster {
  x: number; z: number; yaw: number; active: boolean; state: "wander" | "hunt" | "peek" | "stun" | "investigate"; timer: number; tx: number; tz: number;
  memory: number; victim: string | null; passed: string[]; cycle: number; distracted: boolean; provokedBy: string | null;
  clarkHits: number; crouched: boolean;
}
export type Loot = "gun" | "ammo";
export const AMMO_PACK = 10, MAGAZINE_SIZE = 10, RELOAD_SECONDS = 2.4;
export { DESK_TOP } from "./furniture";
export interface Inventory { gun: boolean; ammo: number; loaded: number; reloadLeft: number; fireworks: number }
export interface FireworkProjectile { id: string; owner: string; x: number; y: number; z: number; vx: number; vy: number; vz: number; age: number }
export interface FireworkExplosion { id: string; x: number; y: number; z: number; age: number }
interface PitwallTrapTarget extends Spot { owner: string; expiresAt: number }
interface LadderClimb { direction: "up" | "down"; elapsed: number; startX: number; startY: number; startZ: number }
export type GameEvent =
  | { type: "spawn" } | { type: "kill"; id: string } | { type: "found"; id: string } | { type: "missed"; id: string }
  | { type: "scare" } | { type: "noise" }
  | { type: "firework-thrown"; projectile: FireworkProjectile }
  | { type: "firework-exploded"; id: string; x: number; y: number; z: number }
  | { type: "entity-skin"; url: string | null; animated: boolean }
  | { type: "pitwall-trap"; owner: string }
  | { type: "player-stunned"; id: string; shooter: string };
export interface Session {
  index: number; seed: number; elapsed: number; timeLimit: number; collected: string[]; rungsPlaced: number; repaired: boolean; climbed: boolean;
  dead: boolean; complete: boolean; failed: boolean; body: Body; monster: Monster; props: Prop[]; vox: BackroomsVoxels;
  // Shared-world state. The host owns the character, the clock and the dead list.
  host: boolean; me: Player; others: Player[]; kills: string[]; hide: string | null;
  lockers: Spot[]; desks: DeskPosition[]; opened: string[]; inv: Inventory;
  projectiles: FireworkProjectile[]; explosions: FireworkExplosion[]; nextFireworkId: number;
  noises: { x: number; z: number; r: number }[]; events: GameEvent[]; rand: () => number; goal: { x: number; z: number } | null;
  playerStunUntil: number;
  scareAt: number; dropTimes: Record<string, number>;
  pitwallTrapTarget: PitwallTrapTarget | null; pitwallTrapOwner: string | null; pitwallFallStarted: number | null;
  climbing: LadderClimb | null;
}
export class BackroomsVoxels extends Voxels {
  size = SIZE;
  outdoor = false;
  override idx(x: number, y: number, z: number) { return ((y + 1) * this.size + z) * this.size + x; }
  override inside(x: number, y: number, z: number) { return x >= 0 && z >= 0 && x < this.size && z < this.size && y >= -1 && y <= WALL_H; }
  override get(x: number, y: number, z: number) {
    if (x < 0 || z < 0 || x >= this.size || z >= this.size) return 1;
    if (this.outdoor && y >= WALL_H) return 0;
    if (y < -1) return 0;
    return super.get(x, y, z);
  }
}
export function createSession(index = 0, seed = 1, timeLimit = DEFAULT_TIME_LIMIT): Session {
  if (!validTimeLimitSeconds(timeLimit)) throw new RangeError("Time limit must be a positive multiple of 5 seconds");
  const level = getLevel(index);
  const v = new BackroomsVoxels(), r = rng(seed + index * 977);
  v.outdoor = level.theme === "hills";
  for (let z = 0; z < SIZE; z++) for (let x = 0; x < SIZE; x++) {
    v.set(x, -1, z, 1);
    if (!v.outdoor) v.set(x, WALL_H, z, 1);
    if (x === 0 || x === SIZE - 1 || z === 0 || z === SIZE - 1) for (let y = 0; y < WALL_H; y++) v.set(x, y, z, 1);
  }
  // Broad, connected liminal chambers; gaps alternate, never wrapping.
  if (level.theme !== "run" && level.theme !== "hills") {
    for (const z of [10, 21, 30]) {
      const gap = z === 21 ? 26 : 5;
      for (let x = 1; x < SIZE - 1; x++) if (x < gap || x > gap + 6)
        for (let y = 0; y < WALL_H; y++) v.set(x, y, z, 1);
    }
    for (const [x, z] of ([[17, 5], [21, 15], [13, 26], [23, 34]] as const))
      for (let y = 0; y < WALL_H; y++) { v.set(x, y, z, 1); v.set(x + 1, y, z, 1); }
  }
  const props: Prop[] = [];
  const locations: [number, number][] = ([[9, 5], [27, 17], [10, 27], [28, 33]] as const);
  for (let i = 0; i < level.required; i++) {
    const location = locations[i]; if (!location) throw new Error("Missing objective location");
    const [x, z] = location;
    props.push({ id: `item-${i}`, kind: "objective", x: x + r() * 0.6, y: 0.8, z });
  }
  if (index === 0) {
    props.push({ id: "rung-0", kind: "rung", x: 8, y: 0.6, z: 7 }, { id: "rung-1", kind: "rung", x: 29, y: 0.6, z: 17 }, { id: "rung-2", kind: "rung", x: 12, y: 0.6, z: 27 });
    props.push({ id: "ladder", kind: "ladder", x: 34.5, y: 0, z: 35.5 });
  }
  if (level.theme === "run") {
    // A straight escape corridor with alternating obstacles and passable sides.
    for (let z = 1; z < SIZE - 1; z++) for (const x of [13, 23]) for (let y = 0; y < WALL_H; y++) v.set(x, y, z, 1);
    for (const [x, z] of ([[15, 10], [19, 17], [15, 24], [19, 31]] as const)) for (let dx = 0; dx < 3; dx++) v.set(x + dx, 0, z, 1);
  }
  props.push({ id: "exit", kind: "exit", x: index === 7 ? 18 : 34.5, y: index === 0 ? 3.1 : 0, z: 36.5 });
  const run = level.theme === "run", spots = (list: [number, number][]) => run ? [] : list.map(([x, z]) => ({ x, z, rotation: 0 as const }));
  const body = { x: index === 7 ? 18 : 7, y: 0, z: index === 7 ? 5 : 4, vy: 0, grounded: true };
  const mx = index === 7 ? 18 : 29, mz = index === 7 ? 1.5 : 28;
  const session: Session = { index, seed, elapsed: 0, timeLimit, collected: [], rungsPlaced: 0, repaired: false, climbed: false, dead: false, complete: false, failed: false,
    body, props, vox: v,
    monster: { x: mx, z: mz, yaw: 0, active: run, state: run ? "hunt" : "wander", timer: 0, tx: mx, tz: mz, memory: 0, victim: null, passed: [], cycle: -1, distracted: false, provokedBy: null, clarkHits: 0, crouched: false },
    host: true, me: { id: "local", name: "You", x: body.x, y: 0, z: body.z, yaw: Math.PI, alive: true, hide: null, moving: false, sprint: false, crouch: false },
    others: [], kills: [], hide: null,
    lockers: [], desks: spots(([[13, 6], [31, 25], [21, 12], [8, 33]] as const)),
    opened: [],
    inv: { gun: false, ammo: 0, loaded: 0, reloadLeft: 0, fireworks: 0 }, projectiles: [], explosions: [], nextFireworkId: 0,
    noises: [], events: [], rand: rng(seed * 31 + index + 7), goal: null,
    playerStunUntil: 0, dropTimes: {}, scareAt: 10 + r() * 8, pitwallTrapTarget: null, pitwallTrapOwner: null, pitwallFallStarted: null, climbing: null };
  if (index === 0) {
    v.size = MAP_TRANSFORM.size; v.data = new Uint8Array(v.size * v.size * (WALL_H + 2));
    configureUploadedMap(v);
    Object.assign(body, MAP_START); Object.assign(session.me, MAP_START);
    const keySpots = MAP_KEY_SPOTS;
    session.props = keySpots.map((p, i) => ({ ...p, id: `item-${i}`, kind: "objective", y: VENT_FLOOR + .08 }));
    session.desks = [{ x: 28, z: 200, rotation: 0 }, { x: 48, z: 150, rotation: 0 }, { x: 68, z: 100, rotation: 0 }];
    session.desks.push(... [
      [50.5, 225], [28, 180], [58, 160], [48, 130], [68, 110], [28, 90],
      [28, 190], [48, 140], [28, 100],
    ].map(([x, z]) => ({ x, z, rotation: 0 as const })));
    for (const [i, zone] of LOBBY_RUNG_DESK_ZONES.entries()) {
      const deskIndex = zone[Math.floor(session.rand() * zone.length)];
      const spawn = deskIndex === undefined ? undefined : session.desks[deskIndex];
      if (!spawn) throw new Error("Missing ladder rung spawn location");
      session.props.push({ id: `rung-${i}`, kind: "rung", x: spawn.x, y: .6, z: spawn.z });
    }
    session.props.push({ ...MAP_LADDER, id: "ladder", kind: "ladder", y: 0 }, { ...MAP_EXIT, id: "exit", kind: "exit", y: 0 });
    Object.assign(session.monster, { x: 28, z: 100 });
  }
  // Collectibles rest on table tops; no raised parkour objectives.
  for (const p of session.props) {
    if ((p.kind !== "objective" && p.kind !== "rung") || (index === 0 && p.kind === "objective")) continue;
    session.desks.push({ x: p.x, z: p.z, rotation: 0 }); p.y = DESK_TOP + (p.kind === "rung" || index === 0 ? .045 : .325);
  }
  session.desks = session.desks.filter((d, i, list) => list.findIndex(other => other.x === d.x && other.z === d.z) === i);
  const originalDesks = session.desks;
  const fireworkDeskPool = originalDesks.map((_, index) => index).filter(index => {
    const desk = originalDesks[index];
    return !!desk && !session.props.some(p =>
      (p.kind === "objective" || p.kind === "rung") && Math.hypot(p.x - desk.x, p.z - desk.z) < 2.6);
  });
  const deskKeepouts = [
    { x: body.x, z: body.z, radius: 1.2 },
    { x: session.monster.x, z: session.monster.z, radius: 1.2 },
    ...session.props.filter(p => p.kind !== "objective" && p.kind !== "rung").map(p => ({
      x: p.x, z: p.z, radius: p.kind === "exit" || p.kind === "ladder" ? 1 : .5,
    })),
  ];
  session.desks = placeDesksAgainstWalls(v, originalDesks, level.theme === "hills" ? HUT_WALLS : [], deskKeepouts);
  for (const p of session.props) {
    if (p.kind !== "objective" && p.kind !== "rung") continue;
    const deskIndex = originalDesks.findIndex(d => d.x === p.x && d.z === p.z);
    const desk = session.desks[deskIndex];
    if (desk) { p.x = desk.x; p.z = desk.z; }
  }
  for (let slot = 0; slot < 2 && fireworkDeskPool.length; slot++) {
    const poolIndex = Math.floor(session.rand() * fireworkDeskPool.length);
    const deskIndex = fireworkDeskPool.splice(poolIndex, 1)[0];
    if (deskIndex === undefined) throw new Error("Missing firework desk spawn location");
    const desk = session.desks[deskIndex];
    if (!desk) continue;
    const drawer = deskLocalToWorld(desk, DRAWER_X, .65);
    session.props.push(
      { id: `firework-table-${slot}`, kind: "firework", x: desk.x, y: DESK_TOP + .08, z: desk.z },
      { id: `drawer-loot-${deskIndex}`, kind: "firework", x: drawer.x, y: .69, z: drawer.z },
    );
  }
  const baseCollision = v.collisionAt;
  v.collisionAt = (x, y, z) => {
    if (baseCollision ? baseCollision(x, y, z) : voxelCollision(v, x, y, z)) return true;
    const height = session.me.crouch ? .95 : PLAYER_H;
    if (session.desks.some((d, i) => [...TABLE_PARTS, ...drawerParts(session.opened.includes(`drawer-${i}`))].some(part => overlapsFurniture(x, y, z, d.x, d.z, placeFurniturePart(d, part), height)))) return true;
    if (level.theme === "hills" && HUT_WALLS.some(([ox, oz]) => overlapsFurniture(x, y, z, ox, oz, { at: [0, 1.5, 0], size: [4, 3, 4], material: "wood" }, height))) return true;
    return false;
  };
  return session;
}
export function completionScreen(s: Pick<Session, "index" | "dead" | "failed">): "dead" | "timeout" | "finished" | "escaped" {
  return s.dead ? "dead" : s.failed ? "timeout" : s.index === 0 || s.index === 7 ? "finished" : "escaped";
}
export function phaseAt(seconds: number, timeLimit = DEFAULT_TIME_LIMIT) { return Math.min(5, 1 + Math.floor(Math.max(0, seconds) / (timeLimit / 5))); }
export function usesCaptainClark(s: Pick<Session, "index" | "elapsed"> & Partial<Pick<Session, "timeLimit">>) {
  return getLevel(s.index).entity.startsWith("Captain") || (s.index !== 7 && phaseAt(s.elapsed, s.timeLimit) >= 3);
}
export function shouldShowEntity3Jumpscare(s: Pick<Session, "index" | "elapsed" | "timeLimit">) {
  return s.index === 0 && !usesCaptainClark(s);
}
// Lights flicker for a few seconds, then go out. From phase 1 that happens every 30 s.
export function lightState(seconds: number, timeLimit = DEFAULT_TIME_LIMIT): "on" | "flicker" | "dark" {
  const phaseSeconds = timeLimit / 5;
  if (seconds < phaseSeconds - 2.5) { const c = seconds % 20; return seconds > 10 && c > 14 && c < 15.2 ? "flicker" : "on"; }
  const c = (seconds - phaseSeconds + 2.5) % 30;
  return c < 2.5 ? "flicker" : c < 5.5 ? "dark" : "on";
}
export function objectiveCount(s: Session) { return s.collected.filter((id) => id.startsWith("item-")).length; }
export function rungCount(s: Session) { return s.collected.filter((id) => id.startsWith("rung-")).length; }
export function nextObjective(s: Session) {
  if (s.index === 0) {
    if (!s.repaired) return `${rungCount(s) > s.rungsPlaced ? "Place" : "Find"} ladder rungs · ${s.rungsPlaced}/3`;
    if (s.climbing?.direction === "up") return "Climb up to the vent";
    if (s.climbing?.direction === "down") return "Climb down to the lobby";
    if (s.body.y >= VENT_FLOOR - .1) return objectiveCount(s) ? "Climb down the ladder" : "Find the key in the vent";
    if (!s.climbed) return "Climb up the ladder to the vent";
    return objectiveCount(s) ? "Reach and unlock the exit" : "Return to the vent for the key";
  }
  const level = getLevel(s.index);
  if (s.index === 7 || objectiveCount(s) >= level.required) return "Reach the exit";
  return `Find ${level.item.toLowerCase()}s · ${objectiveCount(s)}/${level.required}`;
}
export function canLeave(s: Session) {
  return objectiveCount(s) >= getLevel(s.index).required && (s.index !== 0 || (s.repaired && s.climbed));
}
export function visibleProp(s: Session, p: Prop) {
  return p.kind !== "gun" && p.kind !== "ammo" && !s.collected.includes(p.id) && (!p.id.startsWith("drawer-loot-") || s.opened.includes(p.id.replace("drawer-loot-", "drawer-")));
}
export function dropPose(s: Session, p: Prop) {
  if (!p.id.startsWith("drawer-loot-")) return { x: p.x, y: p.y, z: p.z };
  const d = s.desks[Number(p.id.slice(12))];
  if (!d) return { x: p.x, y: p.y, z: p.z };
  const drawer = deskLocalToWorld(d, DRAWER_X, .65);
  return { x: drawer.x, y: p.y, z: drawer.z };
}
export function nearby(s: Session) {
  return s.props.filter((p) => visibleProp(s, p)).find((p) => Math.hypot(p.x - s.body.x, p.z - s.body.z) < 2 && (Math.abs(p.y - s.body.y) < 2 || (p.kind === "ladder" && s.climbed && s.body.y >= VENT_FLOOR - .1)));
}
export function nearThing(s: Session): { kind: "drawer"; i: number } | null {
  const b = s.desks.findIndex(d => {
    const drawer = deskLocalToWorld(d, DRAWER_X, .5);
    return Math.hypot(drawer.x - s.body.x, drawer.z - s.body.z) < 1.6;
  });
  return b >= 0 ? { kind: "drawer", i: b } : null;
}
export function interact(s: Session): string {
  if (s.dead || playerIsStunned(s)) return "";
  const p = nearby(s);
  if (!p) {
    const t = nearThing(s);
    if (!t) return "";
    const id = `drawer-${t.i}`;
    if (s.opened.includes(id)) return "This drawer is open";
    s.opened.push(id);
    return "Drawer opened";
  }
  if (p.kind === "objective" || p.kind === "rung") {
    s.collected.push(p.id);
    return p.kind === "rung" ? "Ladder rung found" : `${getLevel(s.index).item} ${objectiveCount(s)}/${getLevel(s.index).required}`;
  }
  if (p.kind === "firework") {
    s.collected.push(p.id);
    s.inv.fireworks++;
    return "Firework picked up";
  }
  if (p.kind === "ladder") {
    if (!s.repaired) {
      if (rungCount(s) <= s.rungsPlaced) return s.rungsPlaced ? "Find another ladder rung first" : "Find a ladder rung first";
      s.rungsPlaced++;
      s.repaired = s.rungsPlaced === 3;
      return s.repaired ? "Ladder repaired. Move forward to climb" : `Ladder rung placed · ${s.rungsPlaced}/3`;
    }
    return s.body.y >= VENT_FLOOR - .1
      ? "Move backward to climb down"
      : "Move forward to climb the ladder";
  }
  if (!canLeave(s)) return s.index === 0 ? "Door locked. Find the key in the vent first" : getLevel(s.index).task;
  s.complete = true;
  return s.index === 0 ? "Door unlocked. You escaped" : "Level escaped";
}
const forward = (yaw: number, pitch = 0): [number, number, number] => [-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)];
export function sees(v: Voxels, ax: number, az: number, bx: number, bz: number) {
  const d = Math.hypot(bx - ax, bz - az), n = Math.ceil(d / 0.25);
  for (let i = 1; i < n; i++) if (v.get(Math.floor(ax + (bx - ax) * i / n), 1, Math.floor(az + (bz - az) * i / n))) return false;
  return true;
}
export function reload(s: Session) {
  if (s.dead || playerIsStunned(s) || s.hide || !s.inv.gun || s.inv.reloadLeft > 0 || s.inv.loaded >= MAGAZINE_SIZE || s.inv.ammo <= 0) return false;
  s.inv.reloadLeft = RELOAD_SECONDS; return true;
}
export function stepReload(s: Session, dt: number) {
  if (s.inv.reloadLeft <= 0) return;
  s.inv.reloadLeft = Math.max(0, s.inv.reloadLeft - dt);
  if (s.inv.reloadLeft === 0) {
    const rounds = Math.min(MAGAZINE_SIZE - s.inv.loaded, s.inv.ammo);
    s.inv.loaded += rounds; s.inv.ammo -= rounds;
  }
}
export const PLAYER_STUN_SECONDS = 5;
export function playerIsStunned(s: Session, now = Date.now()) { return now < s.playerStunUntil; }
export const FIREWORK_STUN_SECONDS = 5, FIREWORK_BLAST_RADIUS = 2.8, FIREWORK_EFFECT_SECONDS = 4;
export interface PlayerShot { shooter: string; target: string; index: number; seed: number }
export function applyPlayerShot(s: Session, shot: PlayerShot, now = Date.now()) {
  if (shot.index !== s.index || shot.seed !== s.seed || shot.target !== s.me.id || shot.shooter === s.me.id ||
      s.dead || s.complete || s.failed || !s.others.some(p => p.id === shot.shooter && p.alive)) return false;
  s.playerStunUntil = now + PLAYER_STUN_SECONDS * 1000;
  s.body.vx = s.body.vz = 0;
  s.me.moving = s.me.sprint = false;
  return true;
}
export function createFirework(s: Session, shooter: string, yaw: number, pitch: number): FireworkProjectile | null {
  if (s.inv.fireworks <= 0 || s.dead || s.complete || s.failed) return null;
  const player = shooter === s.me.id ? s.me : s.others.find(p => p.id === shooter);
  if (!player?.alive) return null;
  const [fx, fy, fz] = forward(yaw, pitch);
  s.inv.fireworks--;
  return {
    id: `fw-${s.seed}-${s.nextFireworkId++}`, owner: shooter,
    x: player.x, y: player.y + (player.crouch ? .65 : .95), z: player.z,
    vx: fx * 12, vy: fy * 12 + 2.4, vz: fz * 12, age: 0,
  };
}
function explodeFirework(s: Session, p: FireworkProjectile) {
  s.projectiles = s.projectiles.filter(projectile => projectile.id !== p.id);
  const m = s.monster, monsterDistance = Math.hypot(m.x - p.x, m.z - p.z);
  m.tx = p.x; m.tz = p.z; m.memory = 0; m.distracted = true;
  if (m.state !== "stun") { m.state = "hunt"; m.timer = 0; }
  s.pitwallTrapTarget = s.index === 0 && m.active && overlapsPitwallHole(p.x, p.z, .4)
    ? { x: p.x, z: p.z, owner: p.owner, expiresAt: s.elapsed + 12 }
    : null;
  if (m.active) {
    if (monsterDistance <= FIREWORK_BLAST_RADIUS) stunMonster(s, FIREWORK_STUN_SECONDS, p.owner);
    else if (m.state !== "stun") m.state = "hunt";
  }
  s.events.push({ type: "firework-exploded", id: p.id, x: p.x, y: p.y, z: p.z });
  for (const player of [s.me, ...s.others]) {
    if (!player.alive || Math.abs(player.y - p.y) > 2.2 ||
        Math.hypot(player.x - p.x, player.z - p.z) > FIREWORK_BLAST_RADIUS) continue;
    s.events.push({ type: "player-stunned", id: player.id, shooter: p.owner });
  }
}
export function stepFireworks(s: Session, dt: number, authoritative = s.host) {
  const h = Math.max(0, Math.min(dt, .05));
  for (const effect of s.explosions) effect.age += h;
  s.explosions = s.explosions.filter(effect => effect.age < FIREWORK_EFFECT_SECONDS);
  for (const projectile of [...s.projectiles]) {
    const steps = Math.max(1, Math.ceil(h / .01)), slice = h / steps;
    let impact = false;
    let fallingIntoPit = s.index === 0 && projectile.y < 0;
    for (let i = 0; i < steps; i++) {
      projectile.age += slice;
      projectile.x += projectile.vx * slice;
      projectile.y += projectile.vy * slice;
      projectile.z += projectile.vz * slice;
      projectile.vy -= 9.8 * slice;
      if (!authoritative) continue;
      if (!fallingIntoPit && projectile.y <= .08 && s.index === 0 &&
          overlapsPitwallHole(projectile.x, projectile.z, .4)) {
        fallingIntoPit = true;
        projectile.vx = projectile.vz = 0;
      }
      const blocked = fallingIntoPit
        ? projectile.y <= -.55
        : projectile.y <= .08 || s.vox.get(Math.floor(projectile.x), Math.floor(projectile.y), Math.floor(projectile.z));
      const hitsMonster = s.monster.active && projectile.y < 2.6 &&
        Math.hypot(projectile.x - s.monster.x, projectile.z - s.monster.z) < .85;
      const hitsPlayer = [s.me, ...s.others].some(player =>
        player.alive && player.id !== projectile.owner &&
        projectile.y >= player.y && projectile.y <= player.y + (player.crouch ? .95 : PLAYER_H) &&
        Math.hypot(projectile.x - player.x, projectile.z - player.z) < .7);
      if (blocked || hitsMonster || hitsPlayer || projectile.age >= 2.4) {
        impact = true;
        break;
      }
    }
    if (impact) explodeFirework(s, projectile);
    else if (!authoritative && projectile.age >= 2.5) s.projectiles = s.projectiles.filter(p => p.id !== projectile.id);
  }
}
// The nearest unobstructed player or character is hit; pistol shots never kill.
export function shoot(s: Session, yaw: number, pitch: number): { fired: boolean; hit: boolean; playerId?: string } {
  if (s.dead || playerIsStunned(s) || s.hide || !s.inv.gun || (s.inv.loaded <= 0 || s.inv.reloadLeft > 0)) return { fired: false, hit: false };
  s.inv.loaded--;
  const m = s.monster, [fx, fy, fz] = forward(yaw, pitch), dx = m.x - s.body.x, dz = m.z - s.body.z, along = dx * fx + dz * fz;
  const flat = Math.hypot(fx, fz) || 1, side = Math.abs(dx * fz - dz * fx) / flat;
  const monsterHit = m.active && along > 0 && along / flat < 24 && side < 0.75 && sees(s.vox, s.body.x, s.body.z, m.x, m.z);
  let nearest = monsterHit ? along / (flat * flat) : 24, playerId: string | undefined;
  const eyeY = s.body.y + (s.me.crouch ? .85 : 1.55);
  for (const p of s.others) {
    if (!p.alive || p.id === s.me.id) continue;
    const px = p.x - s.body.x, pz = p.z - s.body.z, distance = (px * fx + pz * fz) / (flat * flat);
    const lateral = Math.abs(px * fz - pz * fx) / flat, y = eyeY + fy * distance;
    if (distance > 0 && distance < nearest && lateral < .45 && y >= p.y && y <= p.y + (p.crouch ? .95 : PLAYER_H) &&
        sees(s.vox, s.body.x, s.body.z, p.x, p.z)) { nearest = distance; playerId = p.id; }
  }
  return playerId ? { fired: true, hit: false, playerId } : { fired: true, hit: monsterHit };
}
export function stunMonster(s: Session, seconds: number, provokedBy?: string) {
  const m = s.monster; if (!m.active) return;
  const remaining = m.state === "stun" ? m.timer : 0;
  if (provokedBy) m.provokedBy = provokedBy;
  m.state = "stun"; m.timer = Math.max(remaining, seconds); m.victim = null;
}
// Only confirmed pistol hits count; the host owns this counter for all room members.
export function hitMonster(s: Session, attackerId?: string) {
  if (!s.monster.active || s.dead) return;
  if (usesCaptainClark(s)) {
    s.monster.clarkHits = Math.min(5, s.monster.clarkHits + 1);
    s.monster.crouched = s.monster.clarkHits === 5;
  }
  stunMonster(s, 3, attackerId);
}
export function makeNoise(s: Session, x: number, z: number, r: number) { s.noises.push({ x, z, r }); }

function route(v: Voxels, sx: number, sz: number, tx: number, tz: number, through: boolean) {
  const SIZE = v instanceof BackroomsVoxels ? v.size : 38;
  const clamp = (n: number) => Math.max(1, Math.min(SIZE - 2, Math.floor(n)));
  const start = clamp(sz) * SIZE + clamp(sx), end = clamp(tz) * SIZE + clamp(tx);
  const prev = new Int32Array(SIZE * SIZE).fill(-1), queue = [start]; prev[start] = start;
  const blocked = (x: number, z: number) => {
    const block = v.get(x, 0, z);
    return !!block && !(through && block === 2);
  };
  for (let n = 0; n < queue.length; n++) {
    const at = queue[n]; if (at === undefined) break; if (at === end) break;
    const x = at % SIZE, z = Math.floor(at / SIZE);
    for (const [dx, dz] of ([[1,0],[-1,0],[0,1],[0,-1],[1,1],[1,-1],[-1,1],[-1,-1]] as const)) {
      const nx = x + dx, nz = z + dz, next = nz * SIZE + nx;
      if (nx < 1 || nz < 1 || nx >= SIZE-1 || nz >= SIZE-1 || (prev[next] ?? -1) >= 0) continue;
      if (blocked(nx, nz) || (dx !== 0 && dz !== 0 && (blocked(x + dx, z) || blocked(x, z + dz)))) continue;
      prev[next] = at; queue.push(next);
    }
  }
  if ((prev[end] ?? -1) < 0 || end === start) return null;
  let node = end; while (prev[node] !== start) { const parent = prev[node]; if (parent === undefined || parent < 0) return null; node = parent; }
  return { x: node % SIZE, z: Math.floor(node / SIZE) };
}
function spawnPoint(s: Session, players: Player[], min: number, max: number, exhaustive = false, avoidVisible = false) {
  const SIZE = s.vox.size;
  for (let i = 0; i < 80; i++) {
    const x = 1 + Math.floor(s.rand() * (SIZE - 2)), z = 1 + Math.floor(s.rand() * (SIZE - 2));
    if (s.vox.get(x, 0, z) || s.vox.get(x, 1, z) || !s.vox.get(x, -1, z)) continue;
    const d = players.map((p) => Math.hypot(p.x - x - .5, p.z - z - .5));
    if (d.every((n) => n >= min) && (!d.length || d.some((n) => n <= max)) &&
        (!avoidVisible || players.every(p => !sees(s.vox, p.x, p.z, x + .5, z + .5)))) return { x: x + .5, z: z + .5 };
  }
  // A deadline must not depend on lucky random samples. Search valid floor cells.
  if (exhaustive) {
    let visibleFallback: { x: number; z: number; distance: number } | null = null;
    for (let z = 1; z < SIZE - 1; z++) for (let x = 1; x < SIZE - 1; x++) {
      if (s.vox.get(x, 0, z) || s.vox.get(x, 1, z) || !s.vox.get(x, -1, z)) continue;
      const d = players.map(p => Math.hypot(p.x - x - .5, p.z - z - .5));
      if (!d.every(n => n >= min)) continue;
      if (!avoidVisible || players.every(p => !sees(s.vox, p.x, p.z, x + .5, z + .5))) return { x: x + .5, z: z + .5 };
      const nearest = d.length ? Math.min(...d) : Infinity;
      if (!visibleFallback || nearest > visibleFallback.distance) visibleFallback = { x: x + .5, z: z + .5, distance: nearest };
    }
    if (visibleFallback) return { x: visibleFallback.x, z: visibleFallback.z };
  }
  return null;
}
function kill(s: Session, p: Player) {
  const m = s.monster;
  p.alive = false; s.kills.push(p.id); s.events.push({ type: "kill", id: p.id });
  m.state = "stun"; m.timer = 3; m.victim = null;
}
// The character: only the host runs this. A desk is a 75% roll.
export function stepWorld(s: Session, players: Player[], h: number) {
  const m = s.monster, phase = phaseAt(s.elapsed, s.timeLimit), light = lightState(s.elapsed, s.timeLimit);
  for (const p of players) if (s.kills.includes(p.id)) p.alive = false;
  const alive = players.filter((p) => p.alive);
  if (!alive.length) { if (players.length) s.failed = true; return; }
  if (s.pitwallTrapOwner) {
    if (s.pitwallFallStarted !== null && s.elapsed - s.pitwallFallStarted >= PITWALL_TRAP_FALL_SECONDS) {
      m.active = false;
      s.pitwallFallStarted = null;
    }
    return;
  }
  // The quiet minute still has distant noises and occasional corner scares,
  // but the character itself cannot exist until a dark phase.
  if (s.elapsed >= s.scareAt) {
    const corner = alive.some((p) => {
      const x = Math.floor(p.x), z = Math.floor(p.z);
      return ([[1, 0], [-1, 0], [0, 1], [0, -1]] as const).filter(([dx, dz]) => s.vox.get(x + dx, 1, z + dz)).length >= 2;
    });
    s.events.push({ type: corner || s.rand() < .35 ? "scare" : "noise" });
    s.scareAt = s.elapsed + 14 + s.rand() * 18;
  }
  if (!m.active) {
    // Earlier arrivals require darkness; Clark must be present by phase three.
    const captain = usesCaptainClark(s), deadline = phase >= 3 && captain;
    if (phase < 1 || (!deadline && light !== "dark")) return;
    const at = spawnPoint(s, alive, captain ? 20 : 12, 99, captain, captain)
      ?? (captain ? spawnPoint(s, alive, 14, 99, true, true) : null);
    if (!at) return;
    m.x = at.x; m.z = at.z;
    if (!m.distracted) {
      const target = alive.reduce<Player | null>((nearest, p) =>
        !nearest || Math.hypot(p.x - m.x, p.z - m.z) < Math.hypot(nearest.x - m.x, nearest.z - m.z) ? p : nearest, null);
      m.tx = target?.x ?? at.x; m.tz = target?.z ?? at.z;
      m.state = target ? "hunt" : "wander"; m.memory = target ? phase >= 3 ? 10 : phase === 2 ? 8 : 6 : 0;
    }
    else m.state = "hunt";
    m.active = true; s.events.push({ type: "spawn" });
  }
  m.passed = m.passed.filter((id) => players.find((p) => p.id === id)?.hide?.startsWith("desk"));
  const dist = (p: { x: number; z: number }) => Math.hypot(p.x - m.x, p.z - m.z);
  if (m.state === "stun") { m.timer -= h; if (m.timer <= 0) { m.state = m.distracted ? "hunt" : "wander"; m.timer = 0; } s.noises.length = 0; return; }
  if (m.state === "peek") {
    const v = alive.find((p) => p.id === m.victim);
    if (v && dist(v) < 2.6) {
      // It stops beside the desk, looks down slowly, then grabs.
      m.yaw = Math.atan2(v.x - m.x, v.z - m.z); m.timer -= h;
      if (m.timer <= 0) kill(s, v);
      return;
    }
    m.state = "hunt"; m.victim = null; if (v) { m.tx = v.x; m.tz = v.z; m.memory = 6; }
  }
  const provoker = m.provokedBy ? alive.find(p => p.id === m.provokedBy) ?? null : null;
  if (m.provokedBy && !provoker) m.provokedBy = null;
  let closest: Player | null = null, closestDistance = Infinity;
  for (const p of alive) {
    const distance = dist(p);
    if (distance < closestDistance) { closest = p; closestDistance = distance; }
  }
  s.noises.length = 0;
  const target = provoker ?? closest;
  const followingPitwallFirework = !!s.pitwallTrapTarget && m.distracted;
  let investigating = m.state === "investigate";
  if (investigating) {
    m.timer -= h;
    m.yaw = Math.atan2(m.tx - m.x, m.tz - m.z) + Math.sin(s.elapsed * 3.2) * .75;
    if (m.timer <= 0) { m.distracted = false; m.state = "hunt"; m.memory = 0; investigating = false; }
  }
  if (!investigating) {
    if (m.distracted) {
      if (Math.hypot(m.tx - m.x, m.tz - m.z) < .75) { m.state = "investigate"; m.timer = 3; investigating = true; }
      else m.state = "hunt";
    } else if (target) { m.tx = target.x; m.tz = target.z; m.memory = phase >= 3 ? 10 : phase === 2 ? 8 : 6; m.state = "hunt"; }
    else if (m.state === "hunt") { m.memory -= h; if (m.memory <= 0 || Math.hypot(m.tx - m.x, m.tz - m.z) < .6) { m.state = "wander"; m.timer = 0; } }
  }
  if (!investigating && m.state === "wander") {
    const cycle = Math.floor((s.elapsed - s.timeLimit / 5 + 2.5) / 30);
    if (light === "dark" && m.cycle !== cycle && alive.every((p) => dist(p) > 18)) {
      // Lights out: it may reappear somewhere closer.
      m.cycle = cycle; const at = spawnPoint(s, alive, 9, 16);
      if (at) { m.x = m.tx = at.x; m.z = m.tz = at.z; }
    }
    m.timer -= h;
    if (m.timer <= 0 || Math.hypot(m.tx - m.x, m.tz - m.z) < .6) { const at = spawnPoint(s, [], 0, 99); if (at) { m.tx = at.x; m.tz = at.z; } m.timer = 12; }
  }
  if (!investigating) {
    const speed = ENTITY_HUNT_SPEED * (phase === 2 ? 1.15 : 1);
    const next = route(s.vox, m.x, m.z, m.tx, m.tz, false);
    const gx = next ? next.x + .5 : m.tx, gz = next ? next.z + .5 : m.tz;
    const dx = gx - m.x, dz = gz - m.z, length = Math.hypot(dx, dz);
    if (length > .02) {
      const nx = m.x + dx / length * Math.min(length, speed * h), nz = m.z + dz / length * Math.min(length, speed * h);
      if (next || !s.vox.get(Math.floor(nx), 0, Math.floor(nz))) { m.x = nx; m.z = nz; }
      m.yaw = Math.atan2(dx, dz);
    }
  }
  const trapTarget = s.pitwallTrapTarget;
  if (trapTarget) {
    if (s.elapsed > trapTarget.expiresAt) s.pitwallTrapTarget = null;
    else if (followingPitwallFirework && Math.hypot(m.x - trapTarget.x, m.z - trapTarget.z) <= 1.8 && overlapsPitwallHole(m.x, m.z, .8)) {
      s.pitwallTrapOwner = trapTarget.owner;
      s.pitwallTrapTarget = null;
      s.pitwallFallStarted = s.elapsed;
      m.distracted = false; m.state = "stun"; m.timer = PITWALL_TRAP_FALL_SECONDS; m.memory = 0; m.victim = null;
      s.events.push({ type: "pitwall-trap", owner: trapTarget.owner });
      return;
    }
  }
  for (const p of alive) {
    const d = dist(p);
    if (p.hide?.startsWith("desk")) {
      if (m.state !== "hunt" || d > 1.8 || m.passed.includes(p.id)) continue;
      if (s.rand() < DESK_SURVIVAL) { m.passed.push(p.id); m.state = "wander"; m.timer = 0; s.events.push({ type: "missed", id: p.id }); }
      else { m.state = "peek"; m.victim = p.id; m.timer = PEEK_SECONDS; s.events.push({ type: "found", id: p.id }); }
      break;
    }
    if (!p.hide && d < .8 && p.y < 2) { kill(s, p); break; }
  }
  if (players.every((p) => !p.alive)) s.failed = true;
}
export interface Controls { forward: number; strafe: number; yaw: number; sprint: boolean; jump: boolean; crouch: boolean }
export function movement(c: Controls) {
  return { x: -Math.sin(c.yaw) * c.forward + Math.cos(c.yaw) * c.strafe, z: -Math.cos(c.yaw) * c.forward - Math.sin(c.yaw) * c.strafe };
}
function stepSelf(s: Session, c: Controls, h: number) {
  const atVentHeight = s.body.y >= VENT_FLOOR - .1;
  const ladderDistance = Math.hypot(s.body.x - MAP_LADDER.x, s.body.z - MAP_LADDER.z);
  if (!s.climbing && s.index === 0 && s.repaired && s.body.grounded && ladderDistance < 1.1) {
    const direction = atVentHeight
      ? c.forward < -.1 ? "down" : null
      : c.forward > .1 ? "up" : null;
    if (direction) s.climbing = { direction, elapsed: 0, startX: s.body.x, startY: s.body.y, startZ: s.body.z };
  }
  if (s.climbing) {
    const climb = s.climbing;
    const inputDirection = c.forward > .1 ? "up" : c.forward < -.1 ? "down" : null;
    if (!playerIsStunned(s) && inputDirection && inputDirection !== climb.direction) {
      climb.direction = inputDirection;
      climb.elapsed = 0;
      climb.startX = s.body.x;
      climb.startY = s.body.y;
      climb.startZ = s.body.z;
    }
    const climbingInput = !playerIsStunned(s) && inputDirection === climb.direction;
    const monsterBelow = s.monster.active && Math.hypot(s.monster.x - MAP_LADDER.x, s.monster.z - MAP_LADDER.z) < 1.5;
    if (c.jump && !playerIsStunned(s)) {
      const awayX = monsterBelow ? s.body.x - s.monster.x : 0;
      const awayZ = monsterBelow ? s.body.z - s.monster.z : 0;
      const awayLength = Math.hypot(awayX, awayZ);
      s.body.vx = awayLength > .1 ? awayX / awayLength * 3 : -Math.sin(c.yaw) * 3;
      s.body.vz = awayLength > .1 ? awayZ / awayLength * 3 : -Math.cos(c.yaw) * 3;
      s.body.vy = BACKROOMS_JUMP_V;
      s.body.grounded = false;
      s.climbing = null;
      s.hide = null;
      c = { ...c, forward: 0, strafe: 0, jump: false, sprint: false, crouch: false };
    } else {
      const endY = climb.direction === "up" ? VENT_FLOOR : 0;
      const climbDuration = LADDER_CLIMB_SECONDS * Math.abs(endY - climb.startY) / VENT_FLOOR;
      if (climbingInput) climb.elapsed = Math.min(climbDuration, climb.elapsed + h);
      const progress = climbDuration > 0 ? climb.elapsed / climbDuration : 1;
      const endZ = MAP_LADDER.z + (climb.direction === "up" ? .5 : -.5);
      s.body.x = climb.startX + (MAP_LADDER.x - climb.startX) * progress;
      s.body.y = climb.startY + (endY - climb.startY) * progress;
      s.body.z = climb.startZ + (endZ - climb.startZ) * progress;
      s.body.vx = s.body.vy = s.body.vz = 0;
      s.body.grounded = progress >= 1;
      s.hide = null;
      Object.assign(s.me, { x: s.body.x, y: s.body.y, z: s.body.z, yaw: c.yaw, hide: null, moving: climbingInput && progress < 1, sprint: false, crouch: false });
      if (progress >= 1) {
        s.climbing = null;
        s.climbed = true;
        s.body.grounded = true;
      }
      return;
    }
  }
  if (playerIsStunned(s)) {
    s.body.vx = s.body.vz = 0;
    c = { ...c, forward: 0, strafe: 0, jump: false, sprint: false, crouch: s.me.crouch };
  }
  const m = movement(c);
  s.me.crouch = c.crouch;
  const movementLength = Math.hypot(m.x, m.z);
  if (c.jump && s.body.grounded && !c.sprint && movementLength > 0) {
    const impulse = BACKROOMS_WALK_JUMP_IMPULSE / movementLength;
    s.body.vx = (s.body.vx ?? 0) + m.x * impulse;
    s.body.vz = (s.body.vz ?? 0) + m.z * impulse;
  }
  // The vent shares ordinary movement, with exact raised-floor collision.
  stepBody(s.vox, s.body, m.x * (c.crouch ? .45 : 1), m.z * (c.crouch ? .45 : 1), c.jump, h, c.sprint, undefined, BACKROOMS_JUMP_V);
  if (s.body.y < -3) { Object.assign(s.body, s.index === 0 ? MAP_START : { x: 7, z: 11 }); s.body.y = 0; s.body.vy = 0; }
  if (s.index > 0 && canLeave(s)) {
    const exit = s.props.find((p) => p.kind === "exit");
    if (exit && Math.hypot(exit.x - s.body.x, exit.z - s.body.z) < 1.1) s.complete = true;
  }
  if (s.index === 7 && s.body.z >= 35.5) s.complete = true;
  {
    const d = c.crouch && s.body.y < .5 ? s.desks.findIndex((k) => {
      const local = deskWorldToLocal(k, s.body.x, s.body.z);
      return Math.abs(local.x) < 1.15 && Math.abs(local.z) < .65;
    }) : -1;
    s.hide = d >= 0 ? `desk:${d}` : null;
  }
  Object.assign(s.me, { x: s.body.x, y: s.body.y, z: s.body.z, yaw: c.yaw, hide: s.hide, moving: Math.hypot(m.x, m.z) > .1, sprint: c.sprint && !c.crouch, crouch: c.crouch });
}
// An open drawer never traps a player: whoever it slid into is moved to the nearest free spot beside it.
export function freeFromDrawers(s: Session) {
  if (s.hide) return;
  const b = s.body, height = s.me.crouch ? .95 : PLAYER_H, blocked = (x: number, z: number) => s.vox.collisionAt ? s.vox.collisionAt(x, b.y, z) : voxelCollision(s.vox, x, b.y, z);
  s.desks.forEach((d, i) => {
    if (!s.opened.includes(`drawer-${i}`) || !drawerParts(true).some(part => overlapsFurniture(b.x, b.y, b.z, d.x, d.z, placeFurniturePart(d, part), height))) return;
    const gap = PLAYER_R + .01, local = deskWorldToLocal(d, b.x, b.z);
    const localSpots: [number, number][] = [
      [local.x, 1.03 + gap], [DRAWER_X - .325 - gap, local.z],
      [DRAWER_X + .325 + gap, local.z], [DRAWER_X, 1.03 + gap],
    ];
    const spots = localSpots.map(([x, z]) => deskLocalToWorld(d, x, z))
      .filter(({ x, z }) => !blocked(x, z))
      .sort((a, q) => Math.hypot(a.x - b.x, a.z - b.z) - Math.hypot(q.x - b.x, q.z - b.z));
    const spot = spots[0]; if (spot) { b.x = spot.x; b.z = spot.z; b.vx = b.vz = 0; }
  });
}
export function stepSession(s: Session, c: Controls, dt: number) {
  if (s.complete || s.failed) return;
  const h = Math.min(dt, 0.05);
  const nextElapsed = s.elapsed + h;
  if (nextElapsed >= s.timeLimit - 1e-8) { s.elapsed = s.timeLimit; s.failed = true; return; }
  s.elapsed = nextElapsed;
  if (!s.dead) stepReload(s, h);
  if (!s.dead) { freeFromDrawers(s); stepSelf(s, c, h); }
  if (s.complete) return;
  s.me.alive = !s.dead;
  if (s.host) stepWorld(s, [s.me, ...s.others], h);
  else if (s.goal) { const m = s.monster, k = Math.min(1, h * 12); m.x += (s.goal.x - m.x) * k; m.z += (s.goal.z - m.z) * k; }
  stepFireworks(s, h);
  if (s.kills.includes(s.me.id)) { s.dead = true; s.me.alive = false; s.hide = null; }
}
// A slow frame runs several short steps, so the clock and movement keep real-time pace
// down to 4 fps without letting one long step tunnel through walls.
export function advanceSession(s: Session, c: Controls, dt: number) {
  for (let rest = Math.min(dt, .25); rest > 1e-6; rest -= .05) stepSession(s, c, Math.min(rest, .05));
}
// What the host sends to everyone else, and how the others take it in.
export interface Snapshot { i: number; sd: number; e: number; timeLimit: number; m: Monster; c: string[]; o: string[]; r: boolean; rp?: number; cl?: boolean; k: string[]; fw: number; pt?: string | null; pf?: number | null; done: boolean; failed: boolean }
export function snapshot(s: Session): Snapshot {
  return { i: s.index, sd: s.seed, e: s.elapsed, timeLimit: s.timeLimit, m: s.monster, c: s.collected, o: s.opened, r: s.repaired, rp: s.rungsPlaced, cl: s.climbed, k: s.kills, fw: s.inv.fireworks, pt: s.pitwallTrapOwner, pf: s.pitwallFallStarted, done: s.complete, failed: s.failed };
}
const union = (a: string[], b: string[]) => [...new Set([...a, ...b])];
export function applySnapshot(s: Session, w: Snapshot) {
  if (w.i !== s.index || w.sd !== s.seed || !validTimeLimitSeconds(w.timeLimit)) return false;
  s.elapsed = w.e; s.timeLimit = w.timeLimit; s.collected = union(s.collected, w.c); s.opened = union(s.opened, w.o); s.inv.fireworks = w.fw;
  s.pitwallTrapOwner = w.pt ?? null;
  s.pitwallFallStarted = w.pf ?? null;
  s.climbed ||= w.cl ?? false;
  s.rungsPlaced = Math.max(s.rungsPlaced, w.rp ?? 0, w.r ? 3 : 0);
  s.repaired ||= w.r || s.rungsPlaced >= 3; s.kills = w.k; s.failed = w.failed; if (w.done) s.complete = true;
  const jump = !s.monster.active || Math.hypot(w.m.x - s.monster.x, w.m.z - s.monster.z) > 6;
  s.goal = { x: w.m.x, z: w.m.z };
  s.monster = { ...w.m, x: jump ? w.m.x : s.monster.x, z: jump ? w.m.z : s.monster.z };
  if (s.kills.includes(s.me.id)) { s.dead = true; s.me.alive = false; s.hide = null; }
  return true;
}
export interface Claim { c: string[]; o: string[]; r: boolean; rp?: number; cl?: boolean; done: boolean }
export function claim(s: Session): Claim { return { c: s.collected, o: s.opened, r: s.repaired, rp: s.rungsPlaced, cl: s.climbed, done: s.complete }; }
export function applyClaim(s: Session, k: Claim) {
  const known = new Set([...s.props.map((p) => p.id), ...s.desks.map((_, i) => `drawer-${i}`)]);
  const newFireworks = k.c.filter(id => !s.collected.includes(id) && s.props.some(p => p.id === id && p.kind === "firework")).length;
  s.collected = union(s.collected, k.c.filter((id) => known.has(id))); s.opened = union(s.opened, k.o.filter((id) => known.has(id)));
  s.inv.fireworks += newFireworks;
  s.rungsPlaced = Math.max(s.rungsPlaced, k.rp ?? 0, k.r ? 3 : 0);
  s.repaired ||= !!k.r || s.rungsPlaced >= 3;
  s.climbed ||= !!k.cl; if (k.done) s.complete = true;
}

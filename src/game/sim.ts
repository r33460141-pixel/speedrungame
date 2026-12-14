import { SIZE, TILES, B, WALL_H, wrap, type ChestDef, type Layout } from "./maze";
// Voxel world, y from -1 (floor) to WALL_H (ceiling). 1 = map block, 2 = placed block.
const YL = WALL_H + 2;
export class Voxels {
  collisionAt?: (x: number, y: number, z: number) => boolean;
  data = new Uint8Array(SIZE * SIZE * YL);
  revision = 0;
  // x/z wrap: the maze repeats forever in every direction
  idx(x: number, y: number, z: number) { return ((y + 1) * SIZE + wrap(z)) * SIZE + wrap(x); }
  inside(_x: number, y: number, _z: number) { return y >= -1 && y <= WALL_H; }
  get(x: number, y: number, z: number) { return this.inside(x, y, z) ? (this.data[this.idx(x, y, z)] ?? 1) : 1; }
  set(x: number, y: number, z: number, v: number) {
    if (!this.inside(x, y, z)) return;
    const i = this.idx(x, y, z);
    if (this.data[i] !== v) { this.data[i] = v; this.revision++; }
  }
  empty(x: number, y: number, z: number) { return this.inside(x, y, z) && this.data[this.idx(x, y, z)] === 0; }
  exposed(x: number, y: number, z: number) {
    return this.empty(x + 1, y, z) || this.empty(x - 1, y, z) || this.empty(x, y + 1, z) || this.empty(x, y - 1, z) || this.empty(x, y, z + 1) || this.empty(x, y, z - 1);
  }
}

export function buildVoxels(layout: Layout) {
  const v = new Voxels();
  for (let z = 0; z < SIZE; z++) for (let x = 0; x < SIZE; x++) {
    v.set(x, -1, z, 1); v.set(x, WALL_H, z, 1);
    if (layout.tiles[Math.floor(z / B) * TILES + Math.floor(x / B)]) for (let y = 0; y < WALL_H; y++) v.set(x, y, z, 1);
  }
  return v;
}

export const PLAYER_R = 0.3, PLAYER_H = 1.7, EYE = 1.55;
export const CHEST_H = 0.8;
// Java-style ordinary block movement, in blocks/seconds. Stone markers retain
// this game's deliberate speed bonus; full blocks never auto-step.
export const SPEED = 4.317, PATH_BOOST = 1.6, SPRINT = 1.3;
export const GRAVITY = 32, JUMP_V = 8.4;
export const GROUND_FRICTION = 0.546, AIR_FRICTION = 0.91, VERTICAL_DRAG = 0.98;
export const AIR_ACCEL = 0.02 * 0.98 * 20, SPRINT_JUMP_IMPULSE = 4;
export const JUMP_REPEAT_DELAY = 0.5;

function overlapsChest(x: number, y: number, z: number, ch: ChestDef) {
  const hx = ch.nx ? 0.3 : 0.4, hz = ch.nz ? 0.3 : 0.4;
  return x + PLAYER_R > ch.x - hx && x - PLAYER_R < ch.x + hx && z + PLAYER_R > ch.z - hz && z - PLAYER_R < ch.z + hz && y + PLAYER_H > 0 && y < CHEST_H;
}

export function collides(v: Voxels, x: number, y: number, z: number, chests?: readonly ChestDef[]) {
  if (v.collisionAt) return v.collisionAt(x, y, z);
  for (let bx = Math.floor(x - PLAYER_R); bx <= Math.floor(x + PLAYER_R - 1e-4); bx++)
    for (let by = Math.floor(y); by <= Math.floor(y + PLAYER_H - 1e-4); by++)
      for (let bz = Math.floor(z - PLAYER_R); bz <= Math.floor(z + PLAYER_R - 1e-4); bz++)
        if (v.get(bx, by, bz)) return true;
  if (chests?.some((ch) => overlapsChest(x, y, z, ch))) return true;
  return false;
}

export interface Body { x: number; y: number; z: number; vy: number; grounded: boolean; vx?: number; vz?: number; jumpCooldown?: number }

export function onPath(v: Voxels, p: Body) {
  return p.grounded && v.get(Math.floor(p.x), Math.floor(p.y - 0.05), Math.floor(p.z)) === 2;
}

export function moveSpeed(v: Voxels, p: Body, sprint: boolean) {
  return SPEED * (onPath(v, p) ? PATH_BOOST : 1) * (sprint ? SPRINT : 1);
}

export function stepBody(v: Voxels, p: Body, mx: number, mz: number, jump: boolean, dt: number, sprint = false, chests?: readonly ChestDef[], jumpVelocity = JUMP_V) {
  if (dt <= 0) return;
  const length = Math.hypot(mx, mz);
  if (length > 1) { mx /= length; mz /= length; }
  if (!jump) p.jumpCooldown = 0;
  // Fractional integration of Minecraft's 20 Hz velocity recurrence avoids
  // a 20 Hz camera while preserving its acceleration, drag and jump arc.
  for (let remaining = Math.min(dt, 0.05); remaining > 1e-8;) {
    const h = Math.min(remaining, 1 / 120), ticks = h * 20;
    remaining -= h;
    p.jumpCooldown = Math.max(0, (p.jumpCooldown ?? 0) - h);
    if (jump && p.grounded && p.jumpCooldown === 0) {
      p.vy = jumpVelocity;
      p.jumpCooldown = JUMP_REPEAT_DELAY;
      if (sprint && length > 0) {
        p.vx = (p.vx ?? 0) + mx * SPRINT_JUMP_IMPULSE;
        p.vz = (p.vz ?? 0) + mz * SPRINT_JUMP_IMPULSE;
      }
      p.grounded = false;
    }
    const friction = p.grounded ? GROUND_FRICTION : AIR_FRICTION;
    const decay = friction ** ticks;
    const speed = moveSpeed(v, p, sprint);
    const integrate = (velocity: number, axis: number) => {
      const target = p.grounded ? axis * speed * friction : axis * AIR_ACCEL * (sprint ? SPRINT : 1) * friction / (1 - friction);
      return {
        distance: (target / friction * ticks + (velocity - target) * (1 - decay) / (1 - friction)) / 20,
        velocity: target + (velocity - target) * decay,
      };
    };
    const x = integrate(p.vx ?? 0, mx), z = integrate(p.vz ?? 0, mz);
    const moveAxis = (axis: "x" | "y" | "z", distance: number) => {
      const start = p[axis];
      const blocked = (fraction: number) => collides(v, axis === "x" ? start + distance * fraction : p.x, axis === "y" ? start + distance * fraction : p.y, axis === "z" ? start + distance * fraction : p.z, chests);
      if (!blocked(1)) { p[axis] += distance; return false; }
      let lo = 0, hi = 1;
      for (let i = 0; i < 16; i++) { const mid = (lo + hi) / 2; if (blocked(mid)) hi = mid; else lo = mid; }
      p[axis] += distance * lo;
      return true;
    };
    p.vx = moveAxis("x", x.distance) ? 0 : x.velocity;
    p.vz = moveAxis("z", z.distance) ? 0 : z.velocity;
    const terminal = -(GRAVITY / 20) * VERTICAL_DRAG / (1 - VERTICAL_DRAG);
    const verticalDecay = VERTICAL_DRAG ** ticks;
    // Integrate the exponential curve for fractional ticks. Using the discrete
    // geometric-series denominator here creates phantom upward motion at vy = 0,
    // which used to pin a player against the ceiling after stacking blocks.
    const dy = (terminal * ticks + (p.vy - terminal) * (1 - verticalDecay) / -Math.log(VERTICAL_DRAG)) / 20;
    p.vy = terminal + (p.vy - terminal) * verticalDecay;
    if (moveAxis("y", dy)) { p.grounded = dy < 0; p.vy = 0; }
    else p.grounded = false;
  }
}

export function raycast(v: Voxels, o: [number, number, number], d: [number, number, number], max = 5) {
  let prev: [number, number, number] | null = null;
  let last = "";
  for (let t = 0; t < max; t += 0.02) {
    const c: [number, number, number] = [Math.floor(o[0] + d[0] * t), Math.floor(o[1] + d[1] * t), Math.floor(o[2] + d[2] * t)];
    const k = c.join();
    if (k === last) continue;
    last = k;
    if (v.get(...c)) return { hit: c, prev, type: v.get(...c) };
    prev = c;
  }
  return null;
}

export function bodyOverlapsBlock(p: Body, c: [number, number, number]) {
  return p.x + PLAYER_R > c[0] && p.x - PLAYER_R < c[0] + 1 && p.z + PLAYER_R > c[2] && p.z - PLAYER_R < c[2] + 1 && p.y + PLAYER_H > c[1] && p.y < c[1] + 1;
}

export function canPlaceBlock(v: Voxels, p: Body, c: [number, number, number], layout: Layout) {
  if (c[1] < 0 || c[1] >= WALL_H || !v.empty(...c) || bodyOverlapsBlock(p, c)) return false;
  const px = Math.round((layout.portal.x - 3) / 4) * 4 + 3;
  const pz = Math.round((layout.portal.z - 3) / 4) * 4 + 3;
  if (c[0] + 1 > px - 2.75 && c[0] < px + 2.75 && c[2] + 1 > pz - 2.75 && c[2] < pz + 2.75) return false;
  return !layout.chests.some((ch) => {
    const x = c[0], z = c[2];
    return c[1] === 0 && x + 1 > ch.x - 0.42 && x < ch.x + 0.42 && z + 1 > ch.z - 0.42 && z < ch.z + 0.42;
  });
}
export function underfootBlock(p: Body): [number, number, number] {
  return [Math.floor(p.x), Math.floor(p.y) - 1, Math.floor(p.z)];
}

export const BREAK_TIME = 2;
export const PLACED_BREAK_TIME = 0.5;
export const BREAK_STAGES = 10;
export interface BreakState { target: [number, number, number] | null; elapsed: number }

export function canBreakBlock(v: Voxels, c: [number, number, number]) {
  return c[1] >= 0 && c[1] < WALL_H && v.get(c[0], c[1], c[2]) !== 0;
}

export function breakDuration(blockType: number) {
  return blockType === 2 ? PLACED_BREAK_TIME : BREAK_TIME;
}

export function breakStage(elapsed: number, duration = BREAK_TIME) {
  if (elapsed <= 0) return -1;
  return Math.min(BREAK_STAGES - 1, Math.floor((elapsed / duration) * BREAK_STAGES));
}

export function stepBreak(state: BreakState, target: [number, number, number] | null, holding: boolean, dt: number, duration = BREAK_TIME) {
  if (!holding || !target) {
    state.target = null; state.elapsed = 0;
    return { broken: null as [number, number, number] | null, stage: -1 };
  }
  if (!state.target || state.target[0] !== target[0] || state.target[1] !== target[1] || state.target[2] !== target[2]) {
    state.target = [target[0], target[1], target[2]];
    state.elapsed = 0;
  }
  state.elapsed += Math.max(0, dt);
  if (state.elapsed >= duration) {
    const broken: [number, number, number] = [state.target[0], state.target[1], state.target[2]];
    state.target = null; state.elapsed = 0;
    return { broken, stage: -1 };
  }
  return { broken: null as [number, number, number] | null, stage: breakStage(state.elapsed, duration) };
}

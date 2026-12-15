import { PLAYER_H, PLAYER_R, type Voxels } from "@/game/sim";

export const DESK_TOP = 1.175;
export const DRAWER_Y = .76;
export const DRAWER_X = -.75;
export const DRAWER_TRAVEL = .55;
const DESK_WALL_CLEARANCE = .2;
const DESK_WALL_CHECK_DEPTH = .2;
export interface DeskPosition { x: number; z: number; rotation: 0 | 1 | 2 | 3 }
export type WallArea = readonly [number, number, number, number];
export interface DeskKeepout { x: number; z: number; radius: number }
export const HUT_WALLS: WallArea[] = [[5, 12, 2, 2], [25, 15, 2, 2], [8, 29, 2, 2]];
export interface FurnitureBox { at: [number, number, number]; size: [number, number, number]; material: "wood" | "metal" }
export const TABLE_PARTS: FurnitureBox[] = [
  { at: [0, DESK_TOP - .075, 0], size: [2.4, .15, 1.3], material: "wood" },
  ...[-1, 1].flatMap(x => [-.5, .5].map(z => ({ at: [x, .5, z] as [number, number, number], size: [.12, 1, .12] as [number, number, number], material: "metal" as const }))),
  { at: [DRAWER_X, .5, -.05], size: [.65, 1, .95], material: "wood" },
];
export const LOCKER_PARTS: FurnitureBox[] = [
  { at: [0, 1.25, 0], size: [.9, 2.5, .65], material: "metal" },
  { at: [0, 1.25, .34], size: [.78, 2.35, .03], material: "wood" },
];
export function drawerParts(open: boolean): FurnitureBox[] {
  const z = .45 + (open ? DRAWER_TRAVEL : 0);
  return [
    { at: [DRAWER_X, .61, z - .35], size: [.6, .06, .7], material: "wood" },
    { at: [DRAWER_X, .77, z], size: [.65, .32, .06], material: "wood" },
    ...[-1, 1].map(side => ({ at: [DRAWER_X + side * .29, .75, z - .35] as [number, number, number], size: [.04, .26, .7] as [number, number, number], material: "wood" as const })),
  ];
}
export function deskLocalToWorld(desk: DeskPosition, x: number, z: number) {
  switch (desk.rotation) {
    case 1: return { x: desk.x + z, z: desk.z - x };
    case 2: return { x: desk.x - x, z: desk.z - z };
    case 3: return { x: desk.x - z, z: desk.z + x };
    default: return { x: desk.x + x, z: desk.z + z };
  }
}
export function deskWorldToLocal(desk: DeskPosition, x: number, z: number) {
  const dx = x - desk.x, dz = z - desk.z;
  switch (desk.rotation) {
    case 1: return { x: -dz, z: dx };
    case 2: return { x: -dx, z: -dz };
    case 3: return { x: dz, z: -dx };
    default: return { x: dx, z: dz };
  }
}
function isWall(v: Voxels, x: number, z: number, wallAreas: readonly WallArea[]) {
  return !!v.get(Math.floor(x), 0, Math.floor(z)) ||
    wallAreas.some(([wx, wz, hx, hz]) => Math.abs(x - wx) < hx && Math.abs(z - wz) < hz);
}
export function deskWallContact(v: Voxels, desk: DeskPosition, wallAreas: readonly WallArea[] = []) {
  return [-1, -.5, 0, .5, 1].every(x => {
    const edge = deskLocalToWorld(desk, x, -.65);
    const gap = deskLocalToWorld(desk, x, -.65 - DESK_WALL_CLEARANCE);
    const behind = deskLocalToWorld(desk, x, -.65 - DESK_WALL_CLEARANCE - DESK_WALL_CHECK_DEPTH);
    return !isWall(v, edge.x, edge.z, wallAreas) &&
      !isWall(v, gap.x, gap.z, wallAreas) &&
      isWall(v, behind.x, behind.z, wallAreas);
  });
}
export function deskOpenSideClear(v: Voxels, desk: DeskPosition, wallAreas: readonly WallArea[] = []) {
  return [DRAWER_X - .3, DRAWER_X, DRAWER_X + .3].every(x => {
    const point = deskLocalToWorld(desk, x, 1.3);
    return !isWall(v, point.x, point.z, wallAreas) && !!v.get(Math.floor(point.x), -1, Math.floor(point.z));
  });
}
function deskFits(v: Voxels, desk: DeskPosition, previous: DeskPosition[], wallAreas: readonly WallArea[], keepouts: readonly DeskKeepout[]) {
  if (!deskWallContact(v, desk, wallAreas)) return false;
  for (const x of [-1.1, -.55, 0, .55, 1.1]) for (const z of [-.55, -.25, 0, .25, .55]) {
    const point = deskLocalToWorld(desk, x, z), cellX = Math.floor(point.x), cellZ = Math.floor(point.z);
    if (isWall(v, point.x, point.z, wallAreas) || !v.get(cellX, -1, cellZ)) return false;
  }
  if (!deskOpenSideClear(v, desk, wallAreas)) return false;
  if (keepouts.some(point => {
    const local = deskWorldToLocal(desk, point.x, point.z);
    return Math.abs(local.x) < 1.2 + point.radius && Math.abs(local.z) < .65 + point.radius;
  })) return false;
  const width = desk.rotation % 2 ? 1.3 : 2.4, depth = desk.rotation % 2 ? 2.4 : 1.3;
  return previous.every(other => {
    const otherWidth = other.rotation % 2 ? 1.3 : 2.4, otherDepth = other.rotation % 2 ? 2.4 : 1.3;
    return Math.abs(desk.x - other.x) >= (width + otherWidth) / 2 + .1 ||
      Math.abs(desk.z - other.z) >= (depth + otherDepth) / 2 + .1;
  });
}
export function placeDesksAgainstWalls(v: Voxels, desks: DeskPosition[], wallAreas: readonly WallArea[] = [], keepouts: readonly DeskKeepout[] = []) {
  const placed: DeskPosition[] = [];
  const step = .125, maxSteps = Math.floor(Math.min(v.size / 2, v.size > 80 ? 24 : 20) / step);
  for (const source of desks) {
    let result: DeskPosition | null = null;
    for (let ring = 0; ring <= maxSteps && !result; ring++) {
      let bestDistance = Infinity;
      for (let dx = -ring; dx <= ring; dx++) for (let dz = -ring; dz <= ring; dz++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== ring) continue;
        const x = source.x + dx * step, z = source.z + dz * step;
        for (const rotation of [0, 1, 2, 3] as const) {
          const candidate = { x, z, rotation };
          if (!deskFits(v, candidate, placed, wallAreas, keepouts)) continue;
          const distance = (x - source.x) ** 2 + (z - source.z) ** 2;
          if (distance < bestDistance) { result = candidate; bestDistance = distance; }
        }
      }
    }
    if (!result) throw new Error(`Could not place desk against a wall near (${source.x}, ${source.z}).`);
    placed.push(result);
  }
  return placed;
}
export function placeFurniturePart(desk: DeskPosition, part: FurnitureBox): FurnitureBox {
  const at = deskLocalToWorld(desk, part.at[0], part.at[2]);
  const size: [number, number, number] = desk.rotation % 2
    ? [part.size[2], part.size[1], part.size[0]]
    : part.size;
  return { ...part, at: [at.x - desk.x, part.at[1], at.z - desk.z], size };
}
export function overlapsFurniture(x: number, y: number, z: number, ox: number, oz: number, part: FurnitureBox, height = PLAYER_H) {
  const [px, py, pz] = part.at, [sx, sy, sz] = part.size;
  return x + PLAYER_R > ox + px - sx / 2 && x - PLAYER_R < ox + px + sx / 2 &&
    z + PLAYER_R > oz + pz - sz / 2 && z - PLAYER_R < oz + pz + sz / 2 &&
    y + height > py - sy / 2 && y < py + sy / 2;
}
export function voxelCollision(v: Voxels, x: number, y: number, z: number) {
  for (let bx = Math.floor(x - PLAYER_R); bx <= Math.floor(x + PLAYER_R - 1e-4); bx++)
    for (let by = Math.floor(y); by <= Math.floor(y + PLAYER_H - 1e-4); by++)
      for (let bz = Math.floor(z - PLAYER_R); bz <= Math.floor(z + PLAYER_R - 1e-4); bz++)
        if (v.get(bx, by, bz)) return true;
  return false;
}
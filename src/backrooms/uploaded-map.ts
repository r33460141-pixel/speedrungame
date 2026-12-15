import { MAP_CEILING, MAP_FLOORS, MAP_TRANSFORM, MAP_WALLS } from "./map-data";
import { PLAYER_H, PLAYER_R, type Voxels } from "@/game/sim";

export const mapPoint = (x: number, z: number) => ({ x: x * MAP_TRANSFORM.scale + MAP_TRANSFORM.position[0], z: z * MAP_TRANSFORM.scale + MAP_TRANSFORM.position[2] });
export const MAP_START = { x: 48, z: 230 };
export const MAP_LADDER = { x: 48, z: 80 };
export const VENT_FLOOR = MAP_CEILING + .4;
export const VENT_START = { x: MAP_LADDER.x, z: MAP_LADDER.z - 12 };
export const VENT_END = { x: MAP_LADDER.x, z: MAP_LADDER.z + 16 };
export const VENT_DROP = { x: MAP_LADDER.x, z: MAP_LADDER.z - 10 };
export const VENT_DROP_HALF_WIDTH = .9;
export const VENT_DROP_HALF_DEPTH = .9;
export const MAP_KEY_SPOTS = [{ x: MAP_LADDER.x, z: VENT_END.z - 1.5 }] as const;
// Supplied door and frame at the far side of the pitfall corridor.
export const MAP_EXIT = { x: 48.1, z: 36.9 };
const PITWALL_BOUNDS = {
  minX: MAP_EXIT.x - 12, maxX: MAP_EXIT.x + 12,
  minZ: MAP_EXIT.z + 2, maxZ: MAP_EXIT.z + 24,
};
export function inVent(x: number, z: number) {
  return Math.abs(x - MAP_LADDER.x) < 1.1 && z >= VENT_START.z && z <= VENT_END.z + 1;
}
export function inVentDrop(x: number, z: number) {
  return Math.abs(x - VENT_DROP.x) < VENT_DROP_HALF_WIDTH &&
    Math.abs(z - VENT_DROP.z) < VENT_DROP_HALF_DEPTH;
}

const floorBins = new Map<string, [number, number, number, number, number, number][]>();
for (const triangle of MAP_FLOORS) {
  const [ax, az, bx, bz, cx, cz] = triangle;
  for (let x = Math.floor(Math.min(ax, bx, cx) / 4); x <= Math.floor(Math.max(ax, bx, cx) / 4); x++)
    for (let z = Math.floor(Math.min(az, bz, cz) / 4); z <= Math.floor(Math.max(az, bz, cz) / 4); z++) {
      const key = `${x},${z}`, list = floorBins.get(key) ?? [];
      list.push(triangle); floorBins.set(key, list);
    }
}
export function onMapFloor(x: number, z: number) {
  return (floorBins.get(`${Math.floor(x / 4)},${Math.floor(z / 4)}`) ?? []).some(([ax, az, bx, bz, cx, cz]) => {
    const a = (bx - ax) * (z - az) - (bz - az) * (x - ax);
    const b = (cx - bx) * (z - bz) - (cz - bz) * (x - bx);
    const c = (ax - cx) * (z - cz) - (az - cz) * (x - cx);
    return (a >= -1e-5 && b >= -1e-5 && c >= -1e-5) || (a <= 1e-5 && b <= 1e-5 && c <= 1e-5);
  });
}
export function isPitwallHole(x: number, z: number) {
  if (x < PITWALL_BOUNDS.minX || x > PITWALL_BOUNDS.maxX ||
      z < PITWALL_BOUNDS.minZ || z > PITWALL_BOUNDS.maxZ || onMapFloor(x, z)) return false;
  return Number(onMapFloor(x - 1.25, z)) + Number(onMapFloor(x + 1.25, z)) +
    Number(onMapFloor(x, z - 1.25)) + Number(onMapFloor(x, z + 1.25)) >= 2;
}
const PITWALL_SAMPLE_DIRECTIONS = [[1, 0], [-1, 0], [0, 1], [0, -1], [.7071, .7071], [.7071, -.7071], [-.7071, .7071], [-.7071, -.7071]] as const;
export function overlapsPitwallHole(x: number, z: number, radius: number) {
  if (isPitwallHole(x, z)) return true;
  for (const scale of [.5, 1]) for (const [dx, dz] of PITWALL_SAMPLE_DIRECTIONS) {
    if (isPitwallHole(x + dx * radius * scale, z + dz * radius * scale)) return true;
  }
  return false;
}

// Spatial bins keep the supplied thin walls exact without changing Classic physics.
const bins = new Map<string, [number, number, number, number, number, number][]>();
for (const box of MAP_WALLS) {
  for (let x = Math.floor(box[0] / 4); x <= Math.floor(box[3] / 4); x++)
    for (let z = Math.floor(box[2] / 4); z <= Math.floor(box[5] / 4); z++) {
      const key = `${x},${z}`, list = bins.get(key) ?? [];
      list.push(box); bins.set(key, list);
    }
}
export function mapCollision(x: number, y: number, z: number, throughVentDrop = false) {
  // Missing floor is a pit, not an invisible vertical barrier.
  if ((onMapFloor(x, z) && y < -0.0001) || (!throughVentDrop && y + PLAYER_H > MAP_CEILING)) return true;
  for (let bx = Math.floor((x - PLAYER_R) / 4); bx <= Math.floor((x + PLAYER_R) / 4); bx++)
    for (let bz = Math.floor((z - PLAYER_R) / 4); bz <= Math.floor((z + PLAYER_R) / 4); bz++)
      for (const [x0, y0, z0, x1, y1, z1] of bins.get(`${bx},${bz}`) ?? []) {
        if (x + PLAYER_R > x0 && x - PLAYER_R < x1 && z + PLAYER_R > z0 && z - PLAYER_R < z1 && y + PLAYER_H > y0 && y < y1) return true;
      }
  return false;
}

let cachedData: Uint8Array | undefined;
export function configureUploadedMap(v: Voxels) {
  if (cachedData) v.data = cachedData.slice();
  else {
  for (let z = 0; z < MAP_TRANSFORM.size; z++) for (let x = 0; x < MAP_TRANSFORM.size; x++) {
    const floor = onMapFloor(x + .5, z + .5), wall = mapCollision(x + .5, 0, z + .5);
    if (floor) v.set(x, -1, z, 1);
    if (wall) for (let y = 0; y < 5; y++) v.set(x, y, z, 1);
  }
  cachedData = v.data.slice();
  }
  v.collisionAt = (x, y, z) => {
    const throughVentDrop = inVentDrop(x, z);
    if (y > MAP_CEILING - .1 && !throughVentDrop) {
      return !inVent(x, z) || Math.abs(x - MAP_LADDER.x) + PLAYER_R > 1.1 ||
        z - PLAYER_R < VENT_START.z || z + PLAYER_R > VENT_END.z + 1 ||
        y < VENT_FLOOR - 1e-4 || y + PLAYER_H > VENT_FLOOR + 2.2;
    }
    return mapCollision(x, y, z, throughVentDrop);
  };
}
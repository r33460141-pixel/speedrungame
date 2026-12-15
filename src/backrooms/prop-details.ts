// Presentation dimensions in metres; furniture collision remains unchanged.
export const KEY_LENGTH = .2;
// Magazines lie on their side, on the ground and in inventory artwork alike.
export const AMMO_TILT = Math.PI / 2;
export const LOCKER_SLIT_HEIGHTS = [1.45, 1.55, 1.65] as const;
export const LOCKER_SLIT_HALF_WIDTH = .3;
export const LOCKER_SLIT_HALF_HEIGHT = .0225;
export const LOCKER_FRONT_DEPTH = .16;

export function isLockerOpening(x: number, y: number, z: number) {
  return Math.abs(x) < LOCKER_SLIT_HALF_WIDTH && z > LOCKER_FRONT_DEPTH &&
    LOCKER_SLIT_HEIGHTS.some(height => Math.abs(y - height) < LOCKER_SLIT_HALF_HEIGHT);
}
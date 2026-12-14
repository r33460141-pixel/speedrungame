import * as THREE from "three";

// Clip names verified against the uploaded rigs. These choices never change gameplay.
export const CLARK_RUN_CLIP = "mixamo.com";
export function clarkRunningClip(supplied: THREE.AnimationClip) {
  const clip = supplied.clone();
  clip.tracks = clip.tracks.map(track => {
    if (track.name !== "Hips_00.position") return track;
    const copy = track.clone();
    // Keep authored vertical bounce; the simulation owns horizontal travel.
    for (let i = 0; i < copy.values.length; i += 3) {
      copy.values[i] = (copy.values[0] ?? 0); copy.values[i + 1] = (copy.values[1] ?? 0);
    }
    return copy;
  });
  return clip;
}
export const GUN_CLIPS = {
  idle: "root|MC_X4_idle", walk: "root|MC_X4_walk_fwd_loop", run: "root|MC_X4_run_loop",
  fire: "root|MC_X4_shoot", reload: "root|MC_X4_reload",
} as const;
export function locomotionClip(moving: boolean, sprint: boolean, aiming: boolean) {
  return moving ? sprint && !aiming ? GUN_CLIPS.run : GUN_CLIPS.walk : GUN_CLIPS.idle;
}
export function playerAnimation(moving: boolean, sprint: boolean, crouch: boolean) {
  return { moving, speed: crouch ? .65 : sprint ? 1.6 : 1, mode: moving ? sprint && !crouch ? "run" : "walk" : "idle" };
}
// Close foreground framing; keep the supplied rig and clips unchanged.
export const FIST_WIDTH = .48;
export const FIST_DISTANCE = .32;
export const FIST_HEIGHT = -.18;
export function fistDistance(aspect: number) {
  return FIST_DISTANCE * Math.max(1, .95 / Math.max(aspect, .1));
}
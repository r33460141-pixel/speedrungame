import { beforeEach, describe, expect, it } from "vitest";
import { isTypingTarget } from "@/backrooms/input";
import { defaultBackroomsSettings, loadBackroomsSettings, saveBackroomsSettings, setBackroomsBind } from "@/backrooms/controls";
import { canLeave, completionScreen, createSession, interact, shouldShowEntity3Jumpscare, stepSession } from "@/backrooms/rules";
import { DESK_TOP, deskLocalToWorld, deskWorldToLocal } from "@/backrooms/furniture";
import { MAP_EXIT, MAP_LADDER, VENT_DROP, VENT_END, VENT_FLOOR } from "@/backrooms/uploaded-map";
import { INVENTORY_KEY, INTERACT_KEY, hotbarIndex, cycleSlot, swapSlots } from "@/backrooms/inventory";
import { collides } from "@/game/sim";

describe("Backrooms requested controls and escape", () => {
  beforeEach(() => localStorage.clear());
  it("supports rebindable controls, preserves unique bindings, and saves sensitivity", () => {
    const defaults = defaultBackroomsSettings();
    expect(defaults.binds.sprint).toBe("ShiftLeft");
    expect(defaults.jumpscareEnabled).toBe(true);
    const rebound = setBackroomsBind(defaults, "forward", "KeyS");
    expect(rebound.binds.forward).toBe("KeyS");
    expect(rebound.binds.back).toBe("KeyW");
    expect(setBackroomsBind(rebound, "forward", "Digit1")).toBe(rebound);
    expect(setBackroomsBind(rebound, "forward", "ArrowUp")).toBe(rebound);
    expect(setBackroomsBind(rebound, "jump", "Mouse1")).toBe(rebound);
    const customized = { ...rebound, sensitivity: 1.75, jumpscareEnabled: false };
    expect(saveBackroomsSettings(customized)).toBe(true);
    expect(loadBackroomsSettings()).toEqual(customized);
  });
  it("limits the screenshot jumpscare to Entity 3, not Captain Clark", () => {
    const entity3 = createSession(0);
    expect(shouldShowEntity3Jumpscare(entity3)).toBe(true);
    entity3.elapsed = 120;
    expect(shouldShowEntity3Jumpscare(entity3)).toBe(false);
    expect(shouldShowEntity3Jumpscare(createSession(1))).toBe(false);
  });
  it("opens inventory with E and interacts with Q", () => {
    expect(INVENTORY_KEY).toBe("KeyE");
    expect(INTERACT_KEY).toBe("KeyQ");
    expect(hotbarIndex("Digit1")).toBe(0);
    expect(hotbarIndex("Digit9")).toBe(8);
    expect(hotbarIndex("KeyE")).toBeNull();
  });
  it("cycles nine hotbar slots and swaps equipped items with backpack slots", () => {
    expect(cycleSlot(8, 1)).toBe(0);
    expect(cycleSlot(0, -1)).toBe(8);
    expect(swapSlots(["fists", "objective", null], 1, 2)).toEqual(["fists", null, "objective"]);
  });
  it("jumps onto a desk backed against a wall", () => {
    const s = createSession(1);
    s.host = false;
    const desk = s.desks[0];
    if (!desk) throw new Error("Missing desk");
    const start = deskLocalToWorld(desk, 0, 2), front = deskLocalToWorld(desk, 0, 1);
    const yaw = Math.atan2(front.x - desk.x, front.z - desk.z);
    Object.assign(s.body, { x: start.x, z: start.z, y: 0, vy: 0, grounded: true, vx: 0, vz: 0 });
    let highest = s.body.y;
    for (let i = 0; i < 40; i++) {
      stepSession(s, { forward: 1, strafe: 0, yaw, sprint: false, jump: i === 0, crouch: false }, .05);
      highest = Math.max(highest, s.body.y);
    }
    expect(highest).toBeGreaterThan(DESK_TOP);
    expect(deskWorldToLocal(desk, s.body.x, s.body.z).z).toBeLessThan(2);
  });
  it("isolates room code typing from game keybinds", () => {
    expect(isTypingTarget(document.createElement("input"))).toBe(true);
    expect(isTypingTarget(document.createElement("textarea"))).toBe(true);
    expect(isTypingTarget(document.createElement("canvas"))).toBe(false);
  });
  it("keeps the roof vent enclosed and lets the player descend without finishing", () => {
    const s = createSession();
    s.host = false;
    s.collected = ["rung-0", "rung-1", "rung-2"];
    Object.assign(s.body, MAP_LADDER);
    interact(s); interact(s); interact(s);
    for (let t = 0; t < 100 && !s.climbed; t++) {
      stepSession(s, { forward: 1, strafe: 0, yaw: 0, sprint: false, jump: false, crouch: false }, .05);
    }
    expect(s.body.y).toBe(VENT_FLOOR);
    expect(VENT_FLOOR).toBeGreaterThan(6.65);
    expect(collides(s.vox, MAP_LADDER.x, VENT_FLOOR, MAP_LADDER.z + 2)).toBe(false);
    expect(collides(s.vox, MAP_LADDER.x + 1, VENT_FLOOR, MAP_LADDER.z + 2)).toBe(true);
    expect(collides(s.vox, VENT_END.x, VENT_FLOOR, VENT_END.z + 1)).toBe(true);
    expect(collides(s.vox, VENT_DROP.x, VENT_FLOOR - .5, VENT_DROP.z)).toBe(false);
    for (let t = 0; t < 200; t++) stepSession(s, { forward: 1, strafe: 0, yaw: Math.PI, sprint: false, jump: false, crouch: false }, .05);
    expect(s.complete).toBe(false);
    expect(s.body.z).toBeGreaterThan(VENT_END.z);
    expect(s.body.y).toBeCloseTo(VENT_FLOOR, 3);
    Object.assign(s.body, { x: MAP_LADDER.x, z: MAP_LADDER.z + .5 });
    for (let t = 0; t < 100 && s.body.y > 0; t++) {
      stepSession(s, { forward: -1, strafe: 0, yaw: 0, sprint: false, jump: false, crouch: false }, .05);
    }
    expect(s.body.y).toBe(0);
    expect(s.complete).toBe(false);
  });
  it("lets a player fall through the vent opening onto the map below", () => {
    const s = createSession();
    s.host = false;
    Object.assign(s.body, { x: VENT_DROP.x, y: VENT_FLOOR, z: VENT_DROP.z, grounded: false, vy: 0 });
    const idle = { forward: 0, strafe: 0, yaw: 0, sprint: false, jump: false, crouch: false };
    for (let t = 0; t < 200 && s.body.y > .01; t++) stepSession(s, idle, .05);
    expect(s.body.y).toBeCloseTo(0, 2);
    expect(s.body.z).toBe(VENT_DROP.z);
  });
  it("locks the pitfall door until the vent key is collected", () => {
    const s = createSession();
    Object.assign(s.body, { ...MAP_EXIT, z: MAP_EXIT.z + 1 });
    expect(interact(s)).toContain("Door locked");
    expect(s.complete).toBe(false);
    s.collected = ["item-0"]; s.repaired = s.climbed = true;
    interact(s);
    expect(s.complete).toBe(true);
    expect(completionScreen(s)).toBe("finished");
  });
  it("escapes later levels by walking out once the objectives are complete", () => {
    const s = createSession(1), exit = s.props.find((p) => p.kind === "exit");
    if (!exit) throw new Error("Missing exit");
    Object.assign(s.body, { x: exit.x, z: exit.z, y: 0 });
    stepSession(s, { forward: 0, strafe: 0, yaw: 0, sprint: false, jump: false, crouch: false }, .05);
    expect(s.complete).toBe(false);
    s.collected = ["item-0", "item-1", "item-2"];
    stepSession(s, { forward: 0, strafe: 0, yaw: 0, sprint: false, jump: false, crouch: false }, .05);
    expect(s.complete).toBe(true);
  });

});

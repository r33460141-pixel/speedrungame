import { beforeEach, describe, expect, it } from "vitest";
import { isTypingTarget } from "@/backrooms/input";
import { defaultBackroomsSettings, loadBackroomsSettings, saveBackroomsSettings, setBackroomsBind } from "@/backrooms/controls";
import { canLeave, completionScreen, createSession, interact, stepSession } from "@/backrooms/rules";
import { MAP_EXIT, MAP_LADDER, VENT_END, VENT_FLOOR } from "@/backrooms/uploaded-map";
import { INVENTORY_KEY, INTERACT_KEY, hotbarIndex, cycleSlot, swapSlots } from "@/backrooms/inventory";
import { collides } from "@/game/sim";

describe("Backrooms requested controls and escape", () => {
  beforeEach(() => localStorage.clear());
  it("supports rebindable controls, preserves unique bindings, and saves sensitivity", () => {
    const defaults = defaultBackroomsSettings();
    expect(defaults.binds.sprint).toBe("ShiftLeft");
    const rebound = setBackroomsBind(defaults, "forward", "KeyS");
    expect(rebound.binds.forward).toBe("KeyS");
    expect(rebound.binds.back).toBe("KeyW");
    expect(setBackroomsBind(rebound, "forward", "Digit1")).toBe(rebound);
    expect(setBackroomsBind(rebound, "forward", "ArrowUp")).toBe(rebound);
    expect(setBackroomsBind(rebound, "jump", "Mouse1")).toBe(rebound);
    expect(saveBackroomsSettings({ ...rebound, sensitivity: 1.75 })).toBe(true);
    expect(loadBackroomsSettings()).toEqual({ ...rebound, sensitivity: 1.75 });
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
  it("isolates room code typing from game keybinds", () => {
    expect(isTypingTarget(document.createElement("input"))).toBe(true);
    expect(isTypingTarget(document.createElement("textarea"))).toBe(true);
    expect(isTypingTarget(document.createElement("canvas"))).toBe(false);
  });
  it("keeps the roof vent enclosed and lets the player descend without finishing", () => {
    const s = createSession();
    s.collected = ["rung-0", "rung-1", "rung-2"];
    Object.assign(s.body, MAP_LADDER);
    interact(s); interact(s); interact(s); interact(s);
    expect(s.body.y).toBe(VENT_FLOOR);
    expect(VENT_FLOOR).toBeGreaterThan(6.65);
    expect(collides(s.vox, MAP_LADDER.x, VENT_FLOOR, MAP_LADDER.z + 2)).toBe(false);
    expect(collides(s.vox, MAP_LADDER.x + 1, VENT_FLOOR, MAP_LADDER.z + 2)).toBe(true);
    expect(collides(s.vox, VENT_END.x, VENT_FLOOR, VENT_END.z + 1)).toBe(true);
    for (let t = 0; t < 200; t++) stepSession(s, { forward: 1, strafe: 0, yaw: Math.PI, sprint: false, jump: false, crouch: false }, .05);
    expect(s.complete).toBe(false);
    expect(s.body.z).toBeGreaterThan(VENT_END.z);
    expect(s.body.y).toBeCloseTo(VENT_FLOOR, 3);
    Object.assign(s.body, { x: MAP_LADDER.x, z: MAP_LADDER.z + .5 });
    interact(s);
    expect(s.body.y).toBe(0);
    expect(s.complete).toBe(false);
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

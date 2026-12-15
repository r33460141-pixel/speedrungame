import { describe, expect, it } from "vitest";
import { makeRoomCode, normalizeRoomCode, ROOM_CODE_LENGTH, playerSchema, snapshotSchema, actionSchema, effectSchema } from "@/backrooms/network";
import { applyClaim, applySnapshot, createSession, snapshot, stepWorld, stunMonster } from "@/backrooms/rules";

describe("Backrooms shared rooms", () => {
  it("synchronizes players and monsters across the larger supplied map", () => {
    const s = createSession(0);
    expect(s.me).toMatchObject({ x: 48, z: 230 });
    expect(playerSchema.safeParse(s.me).success).toBe(true);
    s.monster.x = s.monster.tx = 146;
    expect(snapshotSchema.safeParse(snapshot(s)).success).toBe(true);
    expect(actionSchema.safeParse({ kind: "flash", x: 146, z: 21.4 }).success).toBe(false);
    expect(playerSchema.safeParse({ ...s.me, x: 253 }).success).toBe(false);
  });
  it("accepts a typed room code in lowercase and strips spaces and punctuation", () => {
    expect(normalizeRoomCode(" ab-34 cd ")).toBe("AB34CD");
    expect(normalizeRoomCode("abc123456")).toBe("ABC123");
    expect(ROOM_CODE_LENGTH).toBe(6);
  });

  it("creates six-character codes from the unambiguous room alphabet", () => {
    expect(makeRoomCode(() => 0)).toBe("AAAAAA");
    expect(makeRoomCode(() => .999999)).toBe("999999");
  });

  it("applies the host's world snapshot to a guest on the same level and seed", () => {
    const host = createSession(0, 123), guest = createSession(0, 123);
    guest.host = false;
    host.collected.push("item-0"); host.opened.push("drawer-2"); host.rungsPlaced = 1;
    host.monster.active = true; host.monster.x = 12; host.monster.z = 14; host.monster.distracted = true; host.monster.provokedBy = "player-2";
    host.inv.fireworks = 2;
    expect(applySnapshot(guest, snapshot(host))).toBe(true);
    expect(guest.collected).toContain("item-0");
    expect(guest.opened).toContain("drawer-2");
    expect(guest.goal).toEqual({ x: 12, z: 14 });
    expect(guest.monster.active).toBe(true);
    expect(guest.monster.distracted).toBe(true);
    expect(guest.monster.provokedBy).toBe("player-2");
    expect(guest.inv.fireworks).toBe(2);
    expect(guest.rungsPlaced).toBe(1);
    expect(guest.repaired).toBe(false);
    host.climbed = true;
    expect(applySnapshot(guest, snapshot(host))).toBe(true);
    expect(guest.climbed).toBe(true);
    host.pitwallTrapOwner = host.me.id;
    host.pitwallFallStarted = host.elapsed;
    expect(applySnapshot(guest, snapshotSchema.parse(snapshot(host)))).toBe(true);
    expect(guest.pitwallTrapOwner).toBe(host.me.id);
    expect(guest.pitwallFallStarted).toBe(host.elapsed);
    host.rungsPlaced = 3; host.repaired = true;
    expect(applySnapshot(guest, snapshot(host))).toBe(true);
    expect(guest.rungsPlaced).toBe(3);
    expect(guest.repaired).toBe(true);
    expect(applySnapshot(guest, { ...snapshot(host), sd: 999 })).toBe(false);
  });

  it("merges known guest claims without accepting invented objects", () => {
    const host = createSession(0, 5);
    applyClaim(host, { c: ["item-0", "rung-0", "rung-1", "rung-2", "not-a-real-object"], o: ["drawer-1", "drawer-999"], r: false, rp: 1, done: false });
    expect(host.collected).toEqual(["item-0", "rung-0", "rung-1", "rung-2"]);
    expect(host.opened).toEqual(["drawer-1"]);
    expect(host.rungsPlaced).toBe(1);
    expect(host.repaired).toBe(false);
    applyClaim(host, { c: [], o: [], r: true, cl: true, done: false });
    expect(host.repaired).toBe(true);
    expect(host.rungsPlaced).toBe(3);
    expect(host.climbed).toBe(true);
  });

  it("allows quiet-minute scares without spawning the character", () => {
    const s = createSession(0, 2);
    s.elapsed = 1; s.scareAt = 0;
    stepWorld(s, [s.me], .05);
    expect(s.events.some((event) => event.type === "scare" || event.type === "noise")).toBe(true);
    expect(s.monster.active).toBe(false);
    expect(s.kills).toEqual([]);
  });

  it("rejects removed block placement packets", () => {
    expect(actionSchema.safeParse({ kind: "block", key: "5,0,5" }).success).toBe(false);
  });
  it("accepts only bounded multiplayer firework throws", () => {
    const action = { kind: "firework", shooter: "player-1", index: 0, seed: 5, yaw: 0, pitch: .4 };
    expect(actionSchema.safeParse(action).success).toBe(true);
    expect(actionSchema.safeParse({ ...action, pitch: 2 }).success).toBe(false);
    expect(actionSchema.safeParse({ ...action, seed: -1 }).success).toBe(false);
  });

  it("accepts bounded image data for shared Entity 3 skins", () => {
    const skin = { type: "entity-skin", url: "data:image/webp;base64,AA==", animated: false };
    expect(effectSchema.safeParse(skin).success).toBe(true);
    expect(effectSchema.safeParse({ ...skin, url: "https://example.com/image.png" }).success).toBe(false);
    expect(effectSchema.safeParse({ ...skin, url: "data:image/svg+xml;base64,PHN2Zy8+" }).success).toBe(false);
    expect(effectSchema.safeParse({ ...skin, url: `data:image/gif;base64,${"A".repeat(850_001)}` }).success).toBe(false);
  });

  it("replaces an old wander timer with the intended stun duration", () => {
    const s = createSession(0, 2);
    s.monster.active = true; s.monster.state = "wander"; s.monster.timer = 12;
    stunMonster(s, 3);
    expect(s.monster.state).toBe("stun");
    expect(s.monster.timer).toBe(3);
  });
});

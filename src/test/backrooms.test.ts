import { requireValue } from "@/lib/required-value";
import { describe, expect, it } from "vitest";
import { LEVEL_IDS, LEVELS, completionScreen, createSession, canLeave, interact, movement, phaseAt, stepSession } from "@/backrooms/rules";
import { MAP_LADDER, MAP_EXIT, VENT_END, VENT_FLOOR } from "@/backrooms/uploaded-map";
describe("Backrooms campaign", () => {
    it("contains the requested levels in order", () => {
        expect(LEVEL_IDS).toEqual(["0", "1", "2", "3", "4.2", "37", "94", "!"]);
        expect(LEVELS.map((l) => l.id)).toEqual(LEVEL_IDS);
    });
    it("repairs and climbs the ladder with rungs before collecting the key", () => {
        const s = createSession();
        Object.assign(s.body, MAP_LADDER);
        expect(interact(s)).toBe("Find a ladder rung first");
        s.collected = ["rung-0", "rung-1", "rung-2"];
        expect(interact(s)).toBe("Ladder rung placed · 1/3");
        expect(s.rungsPlaced).toBe(1);
        expect(s.repaired).toBe(false);
        expect(interact(s)).toBe("Ladder rung placed · 2/3");
        expect(s.repaired).toBe(false);
        expect(interact(s)).toBe("Ladder repaired. Use it again to climb");
        interact(s);
        expect(s.repaired && s.climbed).toBe(true);
        expect(s.body.y).toBe(VENT_FLOOR);
        expect(canLeave(s)).toBe(false);
        Object.assign(s.body, { x: 48, z: 84 });
        interact(s);
        expect(canLeave(s)).toBe(true);
    });
    it("never completes at the end of the vent or by walking into the door", () => {
        const s = createSession();
        s.collected = ["item-0"];
        s.repaired = s.climbed = true;
        Object.assign(s.body, VENT_END, { y: VENT_FLOOR });
        const idle = { forward: 0, strafe: 0, yaw: 0, sprint: false, jump: false, crouch: false };
        stepSession(s, idle, .05);
        expect(s.complete).toBe(false);
        Object.assign(s.body, MAP_EXIT, { y: 0, z: MAP_EXIT.z + 1 });
        stepSession(s, idle, .05);
        expect(s.complete).toBe(false);
        expect(interact(s)).toBe("Door unlocked. You escaped");
        expect(s.complete).toBe(true);
    });
    it("starts with one minute without a character", () => {
        expect(phaseAt(0)).toBe(1);
        expect(phaseAt(59.99)).toBe(1);
        expect(phaseAt(60)).toBe(2);
        const s = createSession();
        const original = { ...s.monster };
        stepSession(s, { forward: 0, strafe: 0, yaw: 0, sprint: false, jump: false, crouch: false }, .05);
        expect(s.monster).toEqual(original);
    });

    it("ends the round at its configured time limit", () => {
        const s = createSession(1, 7, 5);
        s.host = false;
        const idle = { forward: 0, strafe: 0, yaw: 0, sprint: false, jump: false, crouch: false };
        for (let i = 0; i < 99; i++) stepSession(s, idle, .05);
        expect(s.failed).toBe(false);
        stepSession(s, idle, .05);
        expect(s.elapsed).toBe(5);
        expect(s.failed).toBe(true);
        expect(completionScreen(s)).toBe("timeout");
    });
    it("uses the second reference on the second level", () => {
        expect(requireValue(LEVELS[0]).entity).toBe("Entity 3");
        expect(requireValue(LEVELS[1]).entity).toBe("Captain Clark-inspired");
    });
    it("moves forward in the direction the camera faces", () => {
        const m = movement({ forward: 1, strafe: 0, yaw: Math.PI / 2, sprint: false, jump: false, crouch: false });
        expect(m.x).toBeCloseTo(-1);
        expect(m.z).toBeCloseTo(0);
    });
    it("recovers from a fall into a map pit instead of trapping the player", () => {
        const s = createSession();
        s.body.y = -4;
        stepSession(s, { forward: 0, strafe: 0, yaw: 0, sprint: false, jump: false, crouch: false }, .05);
        expect(s.body.y).toBe(0);
        expect(s.dead).toBe(false);
    });
    it("does not wrap the campaign map", () => { const s = createSession(); expect(s.vox.get(-1, 0, 5)).toBe(1); expect(s.vox.get(s.vox.size, 0, 5)).toBe(1); });
    it("gates each subsequent exit on its own objectives", () => {
        for (let index = 1; index < 7; index++) {
            const s = createSession(index);
            expect(canLeave(s)).toBe(false);
            for (const p of s.props.filter(p => p.kind === "objective")) {
                s.body.x = p.x;
                s.body.z = p.z;
                s.body.y = 0;
                interact(s);
            }
            expect(canLeave(s)).toBe(true);
            const exit = s.props.find(p => p.kind === "exit");
            if (!exit)
                throw new Error("Missing exit");
            s.body.x = exit.x;
            s.body.z = exit.z;
            interact(s);
            expect(s.complete).toBe(true);
        }
    });
});

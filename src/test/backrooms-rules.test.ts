import { requireValue } from "@/lib/required-value";
import { describe, expect, it } from "vitest";
import { DESK_SURVIVAL, ENTITY_HUNT_SPEED, PEEK_SECONDS, PHASES, PHASE_SECONDS, PITWALL_TRAP_FALL_SECONDS, canLeave, createSession, interact, lightState, nextObjective, phaseAt, shoot, stepFireworks, stepSession, stepWorld, usesCaptainClark, type Player, } from "@/backrooms/rules";
import { inVent, inVentDrop, isPitwallHole, onMapFloor, overlapsPitwallHole, MAP_EXIT, MAP_KEY_SPOTS, MAP_LADDER, VENT_DROP, VENT_END, VENT_FLOOR, VENT_START } from "@/backrooms/uploaded-map";
import { moveSpeed, SPEED } from "@/game/sim";
const IDLE = { forward: 0, strafe: 0, yaw: 0, sprint: false, jump: false, crouch: false };
const player = (id: string, x: number, z: number, over: Partial<Player> = {}): Player => ({ id, name: id, x, y: 0, z, yaw: 0, alive: true, hide: null, moving: false, sprint: false, crouch: false, ...over });
const has = (s: {
    events: {
        type: string;
    }[];
}, type: string) => s.events.some((e) => e.type === type);
describe("Backrooms hiding, loot and hunt rules", () => {
    it("lets a pursuing entity outrun walking and match sprint speed", () => {
        const s = createSession(7), m = s.monster;
        Object.assign(m, { x: 18.5, z: 10.5, tx: 18.5, tz: 5, active: true, state: "hunt", memory: 5 });
        expect(ENTITY_HUNT_SPEED).toBeGreaterThan(SPEED);
        expect(ENTITY_HUNT_SPEED).toBeCloseTo(moveSpeed(s.vox, s.body, true));
        stepWorld(s, [s.me], .05);
        expect(Math.hypot(m.x - 18.5, m.z - 10.5)).toBeCloseTo(ENTITY_HUNT_SPEED * .05, 3);
    });
    it("takes diagonal path steps through open space", () => {
        const s = createSession(1), m = s.monster;
        s.vox.data.fill(0);
        Object.assign(m, { x: 5.5, z: 5.5, tx: 10.5, tz: 10.5, active: true, state: "hunt", memory: 5, distracted: true });
        Object.assign(s.me, { x: 30, z: 30, moving: false });
        s.elapsed = 100;
        stepWorld(s, [s.me], .05);
        expect(m.x).toBeGreaterThan(5.5);
        expect(m.z).toBeGreaterThan(5.5);
    });
    it("hunts more aggressively during the first two phases", () => {
        const early = createSession(1), earlyMonster = early.monster, movingPlayer = player("moving", 17, 5.5, { moving: true });
        early.vox.data.fill(0);
        Object.assign(earlyMonster, { x: 5.5, z: 5.5, active: true, state: "wander" });
        early.elapsed = 10;
        stepWorld(early, [movingPlayer], .05);
        expect(earlyMonster.state).toBe("hunt");
        expect(earlyMonster.tx).toBe(movingPlayer.x);
        expect(earlyMonster.x).toBeGreaterThan(5.5);

        const second = createSession(1), secondMonster = second.monster, quietPlayer = player("quiet", 23.5, 5.5);
        second.vox.data.fill(0);
        Object.assign(secondMonster, { x: 5.5, z: 5.5, active: true, state: "wander" });
        second.elapsed = 70;
        stepWorld(second, [quietPlayer], .05);
        expect(secondMonster.state).toBe("hunt");
        expect(secondMonster.tx).toBe(quietPlayer.x);
        expect(secondMonster.x).toBeGreaterThan(5.5);
    });
    it("keeps Captain Clark's phase-three spawn well away from the player", () => {
        const s = createSession(1);
        s.rand = () => 0;
        s.elapsed = 120;
        stepWorld(s, [s.me], 0);
        expect(s.monster.active).toBe(true);
        expect(Math.hypot(s.monster.x - s.me.x, s.monster.z - s.me.z)).toBeGreaterThanOrEqual(20);
    });
    it("chases the nearest player normally and the firework thrower after a stun", () => {
        const s = createSession(1), m = s.monster;
        s.vox.data.fill(0);
        const closer = player("closer", 20.5, 5.5), thrower = player("thrower", 25.5, 20.5);
        s.me = closer; s.others = [thrower];
        Object.assign(m, { x: 5.5, z: 5.5, active: true, state: "wander", memory: 0, distracted: false });
        s.elapsed = 100;
        stepWorld(s, [thrower, closer], .05);
        expect(m.tx).toBe(closer.x);
        expect(m.tz).toBe(closer.z);

        s.projectiles.push({ id: "thrower-firework", owner: thrower.id, x: m.x, y: .01, z: m.z, vx: 0, vy: 0, vz: 0, age: 0 });
        stepFireworks(s, .05);
        expect(m.state).toBe("stun");
        expect(m.provokedBy).toBe(thrower.id);

        for (let i = 0; i < 220 && (m.tx !== thrower.x || m.tz !== thrower.z); i++) stepWorld(s, [thrower, closer], .05);
        expect(m.tx).toBe(thrower.x);
        expect(m.tz).toBe(thrower.z);
    });
    it("investigates a firework impact before resuming the chase", () => {
        const s = createSession(1), m = s.monster, p = player("explorer", 30, 30);
        s.vox.data.fill(0);
        Object.assign(m, { x: 5.5, z: 5.5, active: true, state: "hunt", distracted: false });
        s.projectiles.push({ id: "test-firework", owner: s.me.id, x: 10.5, y: .01, z: 10.5, vx: 0, vy: 0, vz: 0, age: 0 });
        stepFireworks(s, .05);
        expect(m.distracted).toBe(true);
        expect(m.tx).toBe(10.5);
        expect(m.tz).toBe(10.5);

        s.elapsed = 100;
        for (let i = 0; i < 120 && m.state !== "investigate"; i++) stepWorld(s, [p], .05);
        expect(m.state).toBe("investigate");
        expect(Math.hypot(m.x - 10.5, m.z - 10.5)).toBeLessThan(.75);
        const atX = m.x, atZ = m.z;
        for (let i = 0; i < 30; i++) {
            p.x = m.x + 2.5; p.z = m.z; p.moving = true;
            stepWorld(s, [p], .05);
            expect(m.state).toBe("investigate");
        }
        expect(m.x).toBeCloseTo(atX);
        expect(m.z).toBeCloseTo(atZ);
        for (let i = 0; i < 80 && m.state === "investigate"; i++) {
            p.x = m.x + 2.5; p.z = m.z;
            stepWorld(s, [p], .05);
        }
        expect(m.state).toBe("hunt");
        expect(m.tx).toBeCloseTo(p.x);
    });
    it("brings Captain Clark into displayed phase 3 at 120 seconds despite unlucky spawn samples", () => {
        const s = createSession(0);
        expect(usesCaptainClark({ index: 0, elapsed: 119.99 })).toBe(false);
        s.elapsed = 120;
        expect(phaseAt(s.elapsed)).toBe(3);
        expect(usesCaptainClark(s)).toBe(true);
        s.rand = () => 0;
        stepWorld(s, [s.me], .05);
        expect(s.monster.active).toBe(true);
        expect(has(s, "spawn")).toBe(true);
        expect(s.vox.get(Math.floor(s.monster.x), 0, Math.floor(s.monster.z))).toBe(0);
        expect(usesCaptainClark({ index: 7, elapsed: 180 })).toBe(false);
    });
    it("does not postpone a missed Clark spawn for darkness after phase 3", () => {
        const s = createSession(1);
        s.elapsed = 184;
        s.rand = () => 0;
        expect(lightState(s.elapsed)).toBe("on");
        stepWorld(s, [s.me], .05);
        expect(s.monster.active).toBe(true);
        expect(has(s, "spawn")).toBe(true);
    });
    it("advances one phase per minute and stops at phase five", () => {
        expect(PHASE_SECONDS).toBe(60);
        expect(PHASES).toHaveLength(5);
        expect(phaseAt(0)).toBe(1);
        expect(phaseAt(59.99)).toBe(1);
        expect(phaseAt(60)).toBe(2);
        expect(phaseAt(299.99)).toBe(5);
        expect(phaseAt(300)).toBe(5);
        expect(phaseAt(10000)).toBe(5);
    });
    it("flickers the lights before they go out and never goes dark in the quiet minute", () => {
        expect(lightState(0)).toBe("on");
        expect(lightState(15)).toBe("flicker");
        expect(lightState(30)).toBe("on");
        expect(lightState(57.4)).toBe("on");
        expect(lightState(58)).toBe("flicker");
        expect(lightState(61)).toBe("dark");
        expect(lightState(64)).toBe("on");
    });
    it("only lets the character arrive while the lights are out", () => {
        const s = createSession(0);
        expect(s.monster.active).toBe(false);
        s.elapsed = 70; // phase 1, but the lights are back on
        stepWorld(s, [s.me], 0.05);
        expect(s.monster.active).toBe(false);
        expect(has(s, "spawn")).toBe(false);
        s.elapsed = 61; // phase 1 with the lights out
        stepWorld(s, [s.me], 0.05);
        expect(s.monster.active).toBe(true);
        expect(has(s, "spawn")).toBe(true);
    });
    it("removes lockers from every level", () => {
        for (let index = 0; index < 8; index++) expect(createSession(index).lockers).toEqual([]);
    });
    it("gives a desk a 75% chance to be missed and grabs the rest after a slow look down", () => {
        expect(DESK_SURVIVAL).toBe(0.75);
        expect(PEEK_SECONDS).toBe(3);
        const s = createSession(0);
        const d = requireValue(s.desks[0]);
        const atTheDesk = () => {
            s.me.hide = "desk:0";
            s.me.x = d.x;
            s.me.z = d.z;
            s.monster.active = true;
            s.monster.state = "hunt";
            s.monster.memory = 200;
            s.monster.x = d.x;
            s.monster.z = d.z + 0.5;
            s.monster.tx = 5;
            s.monster.tz = 30;
            s.kills.length = 0;
            s.events.length = 0;
            s.monster.passed.length = 0;
        };
        atTheDesk();
        s.rand = () => 0.74;
        stepWorld(s, [s.me], 0.05);
        expect(has(s, "missed")).toBe(true);
        expect(s.monster.state).toBe("wander");
        expect(s.me.alive).toBe(true);
        atTheDesk();
        s.rand = () => 0.75;
        stepWorld(s, [s.me], 0.05);
        expect(has(s, "found")).toBe(true);
        expect(s.monster.state).toBe("peek");
        for (let i = 0; i < 80 && s.me.alive; i++)
            stepWorld(s, [s.me], 0.05);
        expect(s.me.alive).toBe(false);
        expect(s.kills).toEqual(["local"]);
    });
    it("never copies a player or sends messages, even after a kill in the last phase", () => {
        const s = createSession(0);
        const a = player("a", 8, 8), b = player("b", 30, 30);
        s.monster.active = true;
        s.monster.state = "hunt";
        s.monster.memory = 200;
        s.monster.x = a.x;
        s.monster.z = a.z;
        s.monster.tx = a.x + 0.2;
        s.monster.tz = a.z;
        stepWorld(s, [a, b], 0.05);
        expect(s.kills).toEqual(["a"]);
        s.elapsed = 299;
        expect(phaseAt(s.elapsed)).toBe(5);
        s.events.length = 0;
        for (let i = 0; i < 100; i++) stepWorld(s, [a, b], 0.05);
        expect(s.monster).not.toHaveProperty("disguise");
        expect(s.events.map((e) => e.type as string)).not.toContain("chat");
    });
    it("keeps desks free of guns and ammo", () => {
        const s = createSession();
        expect(s.props.filter(p => p.kind === "gun" || p.kind === "ammo")).toEqual([]);
        expect(s.inv.gun).toBe(false);
        expect(s.inv.ammo).toBe(0);
        expect(s.inv).not.toHaveProperty("blocks");
        expect(s).not.toHaveProperty("barrels");
        expect(s).not.toHaveProperty("parkour");
    });
    it("the pistol does not kill and cannot fire while hidden", () => {
        const s = createSession(1);
        s.inv.gun = true;
        s.inv.loaded = 4;
        s.monster.active = true;
        s.monster.x = 9;
        s.monster.z = 4;
        s.body.x = 7;
        s.body.z = 4;
        s.body.y = 0;
        expect(shoot(s, -Math.PI / 2, 0)).toEqual({ fired: true, hit: true });
        expect(s.inv.loaded).toBe(3);
        expect(s.monster.active).toBe(true);
        expect(s.kills).toEqual([]);
        s.hide = "desk:0";
        expect(shoot(s, -Math.PI / 2, 0)).toEqual({ fired: false, hit: false });
    });
    it("lets the last level be a pure run with the character already hunting", () => {
        const s = createSession(7);
        expect(canLeave(s)).toBe(true);
        expect(s.monster.active).toBe(true);
        s.body.z = 36;
        stepSession(s, IDLE, 0.05);
        expect(s.complete).toBe(true);
    });
    it("shows the next task for the lobby and later levels", () => {
        const s = createSession(0);
        expect(nextObjective(s)).toBe("Find ladder rungs · 0/3");
        s.collected.push("rung-0", "rung-1", "rung-2");
        s.rungsPlaced = 2;
        expect(nextObjective(s)).toBe("Place ladder rungs · 2/3");
        s.rungsPlaced = 3;
        s.repaired = true;
        expect(nextObjective(s)).toBe("Climb up the ladder to the vent");
        s.body.y = VENT_FLOOR;
        expect(nextObjective(s)).toBe("Find the key in the vent");
        s.collected.push("item-0");
        expect(nextObjective(s)).toBe("Climb down the ladder");
        expect(nextObjective(createSession(1))).toContain("Find fuse");
    });
    it("climbs up from one side and descends from the opposite side", () => {
        const s = createSession(0);
        s.repaired = true;
        s.host = false;
        s.body.x = MAP_LADDER.x; s.body.z = MAP_LADDER.z + .5; s.body.y = 0;
        s.me.x = s.body.x; s.me.z = s.body.z;
        expect(interact(s)).toBe("Move forward to climb the ladder");
        expect(s.body.y).toBe(0);
        for (let i = 0; i < 10; i++) stepSession(s, { ...IDLE, forward: 1 }, .05);
        expect(s.body.y).toBeGreaterThan(0);
        expect(s.body.y).toBeLessThan(VENT_FLOOR);
        for (let i = 0; i < 50 && !s.climbed; i++) stepSession(s, { ...IDLE, forward: 1 }, .05);
        expect(s.body.y).toBe(VENT_FLOOR);
        expect(s.climbed).toBe(true);
        expect(s.body.z).toBe(MAP_LADDER.z + .5);

        stepSession(s, { ...IDLE, forward: -1 }, .05);
        expect(s.climbing).toBeNull();
        expect(s.body.y).toBe(VENT_FLOOR);
        s.body.z = MAP_LADDER.z - .5;
        expect(interact(s)).toBe("Move around to the opposite side, then move backward to descend");
        expect(s.body.y).toBe(VENT_FLOOR);
        for (let i = 0; i < 10; i++) stepSession(s, { ...IDLE, forward: -1 }, .05);
        expect(s.body.y).toBeGreaterThan(0);
        expect(s.body.y).toBeLessThan(VENT_FLOOR);
        for (let i = 0; i < 50 && s.body.y > 0; i++) stepSession(s, { ...IDLE, forward: -1 }, .05);
        expect(s.body.y).toBe(0);
        expect(s.body.z).toBe(MAP_LADDER.z - .5);
    });
    it("lets a player reverse climbing direction and jump off without an entity", () => {
        const s = createSession(0);
        s.repaired = true;
        s.host = false;
        s.body.x = MAP_LADDER.x; s.body.z = MAP_LADDER.z + .5; s.body.y = 0;
        s.me.x = s.body.x; s.me.z = s.body.z;
        for (let i = 0; i < 10; i++) stepSession(s, { ...IDLE, forward: 1 }, .05);
        const height = s.body.y;
        stepSession(s, { ...IDLE, forward: -1 }, .05);
        expect(s.climbing?.direction).toBe("down");
        expect(s.body.y).toBeLessThan(height);
        stepSession(s, { ...IDLE, forward: 1 }, .05);
        expect(s.climbing?.direction).toBe("up");
        expect(s.body.y).toBeGreaterThan(height - .1);

        s.body.y = VENT_FLOOR / 2;
        s.body.grounded = false;
        s.climbing = { direction: "up", elapsed: .5, startX: s.body.x, startY: s.body.y, startZ: s.body.z };
        s.monster.active = false;
        stepSession(s, { ...IDLE, jump: true }, .05);
        expect(s.climbing).toBeNull();
        expect(s.body.vy).toBeGreaterThan(0);
        expect(s.body.y).toBeGreaterThan(VENT_FLOOR / 2);
    });
    it("extends the vent to a real drop opening opposite the ladder", () => {
        expect(VENT_START.z).toBeLessThan(MAP_LADDER.z);
        expect(VENT_DROP.z).toBeLessThan(MAP_LADDER.z);
        expect(VENT_DROP.z).toBeGreaterThan(VENT_START.z);
        expect(inVent(MAP_LADDER.x, VENT_DROP.z)).toBe(true);
        expect(inVentDrop(VENT_DROP.x, VENT_DROP.z)).toBe(true);
        expect(inVentDrop(VENT_DROP.x + 1, VENT_DROP.z)).toBe(false);
        expect(onMapFloor(VENT_DROP.x, VENT_DROP.z)).toBe(true);
    });
    it("extends the vent and places the key close to its far end", () => {
        expect(VENT_END.z).toBeGreaterThan(MAP_LADDER.z + 8);
        expect(MAP_KEY_SPOTS[0]?.z).toBeGreaterThan(VENT_END.z - 3);
    });
    it("stuns the thrower when they are within their own firework blast", () => {
        const s = createSession(1);
        s.projectiles.push({ id: "self-stun", owner: s.me.id, x: s.me.x, y: .07, z: s.me.z, vx: 0, vy: 0, vz: 0, age: 0 });
        stepFireworks(s, .05);
        expect(s.events.some(event => event.type === "player-stunned" && event.id === s.me.id && event.shooter === s.me.id)).toBe(true);
    });
    it("awards the pitwall advancement only when the entity follows a firework into a hole", () => {
        const s = createSession(0);
        let hole: { x: number; z: number } | null = null;
        for (let z = MAP_EXIT.z + 2; z <= MAP_EXIT.z + 24 && !hole; z += .25) {
            for (let x = MAP_EXIT.x - 12; x <= MAP_EXIT.x + 12; x += .25) {
                if (isPitwallHole(x, z)) { hole = { x, z }; break; }
            }
        }
        expect(hole).not.toBeNull();
        if (!hole) return;
        let pitLip: { x: number; z: number } | null = null;
        const directions = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;
        for (let distance = .1; distance <= 1 && !pitLip; distance += .1) {
            for (const [dx, dz] of directions) {
                const candidate = { x: hole.x + dx * distance, z: hole.z + dz * distance };
                if (!isPitwallHole(candidate.x, candidate.z) && overlapsPitwallHole(candidate.x, candidate.z, .4)) {
                    pitLip = candidate;
                    break;
                }
            }
        }
        expect(pitLip).not.toBeNull();
        if (!pitLip) return;
        let start: { x: number; z: number } | null = null;
        for (let radius = 1.5; radius <= 5 && !start; radius += .25) {
            for (let angle = 0; angle < Math.PI * 2; angle += Math.PI / 4) {
                const candidate = { x: hole.x + Math.cos(angle) * radius, z: hole.z + Math.sin(angle) * radius };
                if (onMapFloor(candidate.x, candidate.z) &&
                    !s.vox.get(Math.floor(candidate.x), 0, Math.floor(candidate.z))) { start = candidate; break; }
            }
        }
        expect(start).not.toBeNull();
        if (!start) return;
        s.elapsed = 100;
        Object.assign(s.monster, { x: start.x, z: start.z, active: true, state: "hunt", tx: start.x, tz: start.z, memory: 0 });
        s.projectiles.push({ id: "pitwall-firework", owner: s.me.id, x: pitLip.x, y: .07, z: pitLip.z, vx: 0, vy: 0, vz: 0, age: 0 });
        for (let i = 0; i < 20 && !s.pitwallTrapTarget; i++) stepFireworks(s, .05);
        expect(s.pitwallTrapTarget?.owner).toBe(s.me.id);
        expect(s.events.some(event => event.type === "firework-exploded" && event.y < 0)).toBe(true);
        for (let i = 0; i < 200 && !s.pitwallTrapOwner; i++) {
            s.elapsed += .05;
            stepWorld(s, [s.me], .05);
        }
        expect(s.pitwallTrapOwner).toBe(s.me.id);
        expect(s.monster.active).toBe(true);
        expect(s.events.some(event => event.type === "pitwall-trap")).toBe(true);
        for (let i = 0; i < PITWALL_TRAP_FALL_SECONDS / .05 + 1; i++) {
            s.elapsed += .05;
            stepWorld(s, [s.me], .05);
        }
        expect(s.monster.active).toBe(false);
    });
});

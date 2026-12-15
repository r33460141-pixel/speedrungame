import { describe, expect, it } from "vitest";
import { DESK_TOP, FIREWORK_STUN_SECONDS, createFirework, createSession, interact, reload, stepFireworks, stepReload, shoot, applySnapshot, snapshot, applyClaim, claim } from "@/backrooms/rules";
import { INITIAL_HOTBAR, itemCount } from "@/backrooms/inventory";
import { inVent, VENT_FLOOR } from "@/backrooms/uploaded-map";
import { deskWorldToLocal } from "@/backrooms/furniture";
describe("Backrooms physical inventory", () => {
    it("spawns exactly one key in the vent, never on a table", () => {
        const s = createSession();
        const keys = s.props.filter(p => p.kind === "objective");
        expect(keys).toHaveLength(1);
        for (const p of keys) {
            expect(inVent(p.x, p.z)).toBe(true);
            expect(p.y).toBeGreaterThan(VENT_FLOOR);
            expect(s.desks.some(d => d.x === p.x && d.z === p.z)).toBe(false);
        }
    });
    it("spawns exactly three ladder rungs on desks in separated, seed-randomized map areas", () => {
        const sessions = [1, 2, 3, 4].map(seed => createSession(0, seed));
        const locations = sessions.map(s => {
            const rungs = s.props.filter(p => p.kind === "rung");
            expect(rungs).toHaveLength(3);
            expect(Math.max(...rungs.map(p => p.z)) - Math.min(...rungs.map(p => p.z))).toBeGreaterThan(60);
            for (const rung of rungs) {
                expect(s.desks.some(desk => desk.x === rung.x && desk.z === rung.z)).toBe(true);
                expect(rung.y).toBeCloseTo(DESK_TOP + .045);
            }
            return JSON.stringify(rungs.map(({ x, z }) => [x, z]));
        });
        expect(new Set(locations).size).toBeGreaterThan(1);
    });
    it("places exactly one pickup on each desk without legacy guns or ammo", () => {
        for (let index = 0; index < 8; index++) {
            const s = createSession(index, 1);
            expect(s.props.some(p => p.kind === "gun" || p.kind === "ammo")).toBe(false);
            const fireworks = s.props.filter(p => p.kind === "firework");
            const deskItems = s.props.filter(p => p.kind === "rung" || p.kind === "firework" || (p.kind === "objective" && index !== 0));
            expect(deskItems).toHaveLength(s.desks.length);
            const counts = Array<number>(s.desks.length).fill(0);
            for (const p of deskItems) {
                const deskIndex = p.kind === "firework"
                    ? Number(p.id.slice("firework-table-".length))
                    : s.desks.findIndex(desk => desk.x === p.x && desk.z === p.z);
                const desk = s.desks[deskIndex];
                expect(desk).toBeDefined();
                if (!desk) throw new Error("Missing desk for spawned item");
                counts[deskIndex] = (counts[deskIndex] ?? 0) + 1;
                if (p.kind === "firework") {
                    expect(p.y - DESK_TOP).toBeCloseTo(.08);
                    const local = deskWorldToLocal(desk, p.x, p.z);
                    expect(Math.abs(local.x)).toBeLessThan(.61);
                    expect(Math.abs(local.z)).toBeLessThan(.26);
                }
            }
            expect(counts).toEqual(Array<number>(s.desks.length).fill(1));
        }
    });
    it("randomizes firework positions while keeping one pickup on every desk", () => {
        const locations = [1, 2, 3, 4, 5, 6].map(seed => {
            const s = createSession(1, seed);
            const fireworks = s.props.filter(p => p.kind === "firework");
            expect(fireworks).toHaveLength(s.desks.length - s.props.filter(p => p.kind === "objective").length);
            return JSON.stringify(fireworks.map(({ id, x, z }) => [id, x, z]));
        });
        expect(new Set(locations).size).toBeGreaterThan(1);
    });
    it("collects firework stock and replicates it through host claims and snapshots", () => {
        const host = createSession(1, 3), guest = createSession(1, 3);
        guest.host = false;
        const p = guest.props.find(prop => prop.id.startsWith("firework-table-"));
        if (!p) throw new Error("Missing desk firework");
        Object.assign(guest.body, { x: p.x, y: 0, z: p.z });
        expect(interact(guest)).toBe("Firework picked up");
        expect(guest.inv.fireworks).toBe(1);
        expect(itemCount(guest, "firework")).toBe(1);
        expect(INITIAL_HOTBAR).toContain("firework");
        applyClaim(host, claim(guest));
        expect(host.inv.fireworks).toBe(1);
        const nextGuest = createSession(1, 3);
        expect(applySnapshot(nextGuest, snapshot(host))).toBe(true);
        expect(nextGuest.inv.fireworks).toBe(1);
    });
    it("interacts with the nearest item when multiple desk pickups are in range", () => {
        const s = createSession(1, 3);
        s.props = [
            { id: "farther-objective", kind: "objective", x: 1.5, y: 1.5, z: 0 },
            { id: "closer-firework", kind: "firework", x: 0, y: 1.25, z: 0 },
        ];
        Object.assign(s.body, { x: 0, y: 0, z: 0 });
        expect(interact(s)).toBe("Firework picked up");
        expect(s.inv.fireworks).toBe(1);
        expect(s.collected).not.toContain("farther-objective");
    });
    it("consumes ladder rungs from the carried count as they are placed", () => {
        const s = createSession(0, 3);
        s.collected.push("rung-0", "rung-1", "rung-2");
        expect(itemCount(s, "rung")).toBe(3);
        s.rungsPlaced = 1;
        expect(itemCount(s, "rung")).toBe(2);
    });
    it("stuns nearby monsters and other players for five seconds and distracts the monster", () => {
        const s = createSession(1, 4);
        s.inv.fireworks = 1;
        s.monster.active = true; s.monster.x = 9; s.monster.z = 4;
        s.others = [{ id: "other", name: "Other", x: 9, y: 0, z: 4, yaw: 0, alive: true, hide: null, moving: false, sprint: false, crouch: false }];
        const projectile = createFirework(s, s.me.id, -Math.PI / 2, 0);
        expect(projectile).not.toBeNull();
        if (!projectile) return;
        expect(projectile.y).toBeCloseTo(s.me.y + .95);
        s.projectiles.push(projectile);
        for (let i = 0; i < 20 && s.projectiles.length; i++) stepFireworks(s, .05);
        expect(s.inv.fireworks).toBe(0);
        expect(s.monster.state).toBe("stun");
        expect(s.monster.timer).toBe(FIREWORK_STUN_SECONDS);
        expect(s.monster.distracted).toBe(true);
        expect(s.events.some(event => event.type === "firework-exploded")).toBe(true);
        expect(s.events).toContainEqual({ type: "player-stunned", id: "other", shooter: s.me.id });
        expect(s.events.some(event => event.type === "player-stunned" && event.id === s.me.id)).toBe(false);
    });
    it("rests later-level objectives on desk tops without intersecting the surface", () => {
        const s = createSession(1);
        for (const p of s.props.filter(p => p.kind === "objective")) {
            expect(p.y - .325).toBe(DESK_TOP);
            expect(s.desks.some(d => d.x === p.x && d.z === p.z)).toBe(true);
        }
    });
    it("does not collect legacy weapon props", () => {
        const s = createSession(1);
        s.props = [{ id: "old-gun", kind: "gun", x: 7, y: 0, z: 4 }, { id: "old-ammo", kind: "ammo", x: 7, y: 0, z: 4 }];
        Object.assign(s.body, { x: 7, y: 0, z: 4 });
        interact(s);
        expect(s.inv.gun).toBe(false);
        expect(s.inv.ammo).toBe(0);
        expect(s.collected).toEqual([]);
    });
    it("reloading transfers reserve ammo into the magazine only when it finishes", () => {
        const s = createSession();
        s.inv.gun = true;
        s.inv.ammo = 20;
        expect(reload(s)).toBe(true);
        expect(shoot(s, 0, 0).fired).toBe(false);
        stepReload(s, 1);
        expect(s.inv.loaded).toBe(0);
        stepReload(s, 2);
        expect(s.inv.loaded).toBe(10);
        expect(s.inv.ammo).toBe(10);
        expect(reload(s)).toBe(false);
        shoot(s, 0, 0);
        expect(s.inv.loaded).toBe(9);
        reload(s);
        stepReload(s, 3);
        expect(s.inv.loaded).toBe(10);
        expect(s.inv.ammo).toBe(9);
    });
    it("shares drawer openings and collected objectives across snapshots and claims", () => {
        const host = createSession(1, 1), guest = createSession(1, 1);
        host.opened.push("drawer-0");
        applySnapshot(guest, snapshot(host));
        expect(guest.opened).toContain("drawer-0");
        const p = guest.props.find(p => p.kind === "objective");
        if (!p) throw new Error("Missing objective");
        guest.props = [p];
        Object.assign(guest.body, { x: p.x, y: p.y, z: p.z + .6 });
        interact(guest);
        applyClaim(host, claim(guest));
        expect(host.collected).toContain(p.id);
    });
});

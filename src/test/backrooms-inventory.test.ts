import { describe, expect, it } from "vitest";
import { DESK_TOP, FIREWORK_STUN_SECONDS, createFirework, createSession, dropPose, interact, reload, stepFireworks, stepReload, shoot, applySnapshot, snapshot, applyClaim, claim, visibleProp } from "@/backrooms/rules";
import { INITIAL_HOTBAR, itemCount } from "@/backrooms/inventory";
import { inVent, VENT_FLOOR } from "@/backrooms/uploaded-map";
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
    it("spawns exactly three ladder rungs in separated, seed-randomized map areas", () => {
        const sessions = [1, 2, 3, 4].map(seed => createSession(0, seed));
        const locations = sessions.map(s => {
            const rungs = s.props.filter(p => p.kind === "rung");
            expect(rungs).toHaveLength(3);
            expect(Math.max(...rungs.map(p => p.z)) - Math.min(...rungs.map(p => p.z))).toBeGreaterThan(60);
            return JSON.stringify(rungs.map(({ x, z }) => [x, z]));
        });
        expect(new Set(locations).size).toBeGreaterThan(1);
    });
    it("spawns fireworks on desks and in drawers without legacy guns or ammo", () => {
        for (let index = 0; index < 8; index++) {
            const s = createSession(index, 1);
            expect(s.props.some(p => p.kind === "gun" || p.kind === "ammo")).toBe(false);
            const fireworks = s.props.filter(p => p.kind === "firework");
            if (index === 7) { expect(fireworks).toHaveLength(0); continue; }
            const tableItems = fireworks.filter(p => p.id.startsWith("firework-table-"));
            const drawerItems = fireworks.filter(p => p.id.startsWith("drawer-loot-"));
            expect(tableItems).toHaveLength(2);
            expect(drawerItems).toHaveLength(2);
            for (const p of tableItems) {
                expect(p.y - .08).toBe(DESK_TOP);
                expect(s.desks.some(d => d.x === p.x && d.z === p.z)).toBe(true);
            }
            for (const p of drawerItems) {
                expect(p.y).toBeCloseTo(.69);
                expect(visibleProp(s, p)).toBe(false);
                expect(dropPose(s, p)).toEqual({ x: p.x, y: p.y, z: p.z });
                s.opened.push(p.id.replace("drawer-loot-", "drawer-"));
                expect(visibleProp(s, p)).toBe(true);
            }
        }
    });
    it("randomizes fireworks across available desks without changing their stock", () => {
        const locations = [1, 2, 3, 4, 5, 6].map(seed => {
            const s = createSession(1, seed);
            const tableItems = s.props.filter(p => p.id.startsWith("firework-table-"));
            expect(tableItems).toHaveLength(2);
            return JSON.stringify(tableItems.map(({ x, z }) => [x, z]));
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

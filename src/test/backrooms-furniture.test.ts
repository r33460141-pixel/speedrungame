import { requireValue } from "@/lib/required-value";
import { describe, expect, it } from "vitest";
import { createSession, interact, stepSession } from "@/backrooms/rules";
import { collides } from "@/game/sim";
import { INITIAL_HOTBAR } from "@/backrooms/inventory";
import { deskLocalToWorld, deskOpenSideClear, deskWallContact, deskWorldToLocal, HUT_WALLS } from "@/backrooms/furniture";
describe("solid Backrooms furniture", () => {
    it("places every desk against a wall with its drawer side facing open floor", () => {
        for (let index = 0; index < 8; index++) {
            const s = createSession(index), walls = index === 6 ? HUT_WALLS : [];
            for (const desk of s.desks) {
                expect(deskWallContact(s.vox, desk, walls)).toBe(true);
                expect(deskOpenSideClear(s.vox, desk, walls)).toBe(true);
            }
        }
    });
    it("opens a rotated desk drawer from the side facing away from the wall", () => {
        const s = createSession(1), desk = requireValue(s.desks[0]);
        const front = deskLocalToWorld(desk, -0.75, .5);
        s.body.x = front.x;
        s.body.z = front.z;
        s.props = [];
        expect(interact(s)).toBe("Drawer opened");
    });
    it("blocks standing players at desk tops in all furnished levels", () => {
        for (const index of [0, 1, 2, 3, 4, 5, 6]) {
            const s = createSession(index), d = requireValue(s.desks[0]);
            expect(collides(s.vox, d.x, 0, d.z)).toBe(true);
            expect(collides(s.vox, d.x, 1.175, d.z)).toBe(false);
        }
    });
    it("leaves former lobby locker positions unobstructed", () => {
        const s = createSession();
        for (const [x, z] of [[23, 170], [43, 160], [33, 100]]) {
            if (x === undefined || z === undefined) throw new Error("Missing position");
            expect(collides(s.vox, x, 0, z)).toBe(false);
        }
    });
    it("stops actual walking at a desk without blocking the approach", () => {
        const s = createSession(), d = requireValue(s.desks[3]);
        const start = deskLocalToWorld(d, 0, 3);
        const facing = Math.atan2(deskLocalToWorld(d, 0, 1).x - d.x, deskLocalToWorld(d, 0, 1).z - d.z);
        Object.assign(s.body, { x: start.x, y: 0, z: start.z });
        for (let i = 0; i < 50; i++)
            stepSession(s, { forward: 1, strafe: 0, yaw: facing, jump: false, crouch: false, sprint: true }, .05);
        const local = deskWorldToLocal(d, s.body.x, s.body.z);
        expect(local.z).toBeCloseTo(.95, 2);
    });
    it("permits crouching under open desk space, but not through legs or drawers", () => {
        const s = createSession(), d = requireValue(s.desks[0]);
        s.me.crouch = true;
        const center = deskLocalToWorld(d, .2, 0), drawer = deskLocalToWorld(d, -.75, 0), leg = deskLocalToWorld(d, 1, .5);
        expect(collides(s.vox, center.x, 0, center.z)).toBe(false);
        expect(collides(s.vox, drawer.x, 0, drawer.z)).toBe(true);
        expect(collides(s.vox, leg.x, 0, leg.z)).toBe(true);
    });
    it("frees a player standing where a drawer slides open, so they can keep walking", () => {
        const s = createSession(), d = requireValue(s.desks[3]);
        const insideDrawer = deskLocalToWorld(d, -.75, .95);
        const facing = Math.atan2(deskLocalToWorld(d, 0, 1).x - d.x, deskLocalToWorld(d, 0, 1).z - d.z);
        Object.assign(s.body, { x: insideDrawer.x, y: 0, z: insideDrawer.z });
        s.opened.push("drawer-3");
        expect(collides(s.vox, s.body.x, s.body.y, s.body.z)).toBe(true);
        const idle = { forward: 0, strafe: 0, yaw: 0, jump: false, crouch: false, sprint: false };
        stepSession(s, idle, .05);
        expect(collides(s.vox, s.body.x, s.body.y, s.body.z)).toBe(false);
        const before = { x: s.body.x, z: s.body.z };
        for (let i = 0; i < 20; i++)
            stepSession(s, { ...idle, forward: -1, yaw: facing }, .05);
        expect(Math.hypot(s.body.x - before.x, s.body.z - before.z)).toBeGreaterThan(.5);
    });
    it("does not offer guns or ammo in any hotbar slot", () => {
        expect(INITIAL_HOTBAR).not.toContain("gun");
        expect(INITIAL_HOTBAR).not.toContain("ammo");
        expect(INITIAL_HOTBAR.filter(Boolean)).toEqual(["fists", "objective", "rung"]);
    });
    it("does not offer blocks in any hotbar slot", () => {
        expect(INITIAL_HOTBAR).toHaveLength(9);
        expect(INITIAL_HOTBAR).not.toContain("blocks");
    });
});

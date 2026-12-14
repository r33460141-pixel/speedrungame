import { describe, expect, it } from "vitest";
import { countdownSeconds, validTimeLimitSeconds } from "../backrooms/timer";
import { parseTime } from "../game/time";
import { applySnapshot, createSession, phaseAt, snapshot, usesCaptainClark } from "../backrooms/rules";
import { snapshotSchema } from "../backrooms/network";

describe("Backrooms countdown", () => {
  it("accepts only positive time limits divisible by five seconds", () => {
    for (const seconds of [5, 10, 15, 100, 300, 305]) expect(validTimeLimitSeconds(seconds)).toBe(true);
    for (const seconds of [0, -5, 3, 7, 5.5, NaN, Infinity]) expect(validTimeLimitSeconds(seconds)).toBe(false);
    expect(() => createSession(0, 1, 421)).toThrow(RangeError);
  });
  it("parses the time limit as minutes and seconds with five-second precision", () => {
    expect(parseTime("5:00")).toBe(300000);
    expect(parseTime("1:05")).toBe(65000);
    expect(parseTime("0:05")).toBe(5000);
    expect(parseTime("1:04")).toBeNull();
    expect(parseTime("0:00")).toBeNull();
  });
  it("counts down from the chosen time limit", () => {
    expect(countdownSeconds(0, 600)).toBe(600);
    expect(countdownSeconds(1, 600)).toBe(599);
    expect(countdownSeconds(600, 600)).toBe(0);
  });
  it("divides the time equally into phases one through five", () => {
    for (const limit of [300, 600, 900]) {
      for (let phase = 1; phase <= 5; phase++) {
        expect(phaseAt((phase - 1) * limit / 5, limit)).toBe(phase);
        expect(phaseAt(phase * limit / 5 - .01, limit)).toBe(phase);
      }
      expect(phaseAt(limit + 10, limit)).toBe(5);
      expect(usesCaptainClark({ index: 0, elapsed: limit * 2 / 5 - .01, timeLimit: limit })).toBe(false);
      expect(usesCaptainClark({ index: 0, elapsed: limit * 2 / 5, timeLimit: limit })).toBe(true);
    }
  });
  it("synchronizes the host's chosen limit and rejects invalid shared limits", () => {
    const host = createSession(1, 123, 900), guest = createSession(1, 123);
    host.elapsed = 180;
    expect(applySnapshot(guest, snapshotSchema.parse(snapshot(host)))).toBe(true);
    expect(guest.timeLimit).toBe(900);
    expect(phaseAt(guest.elapsed, guest.timeLimit)).toBe(2);
    expect(countdownSeconds(guest.elapsed, guest.timeLimit)).toBe(720);
    expect(snapshotSchema.safeParse({ ...snapshot(host), timeLimit: 421 }).success).toBe(false);
    expect(applySnapshot(guest, { ...snapshot(host), timeLimit: 421 })).toBe(false);
  });
  it("starts at five minutes and decreases with elapsed seconds", () => {
    expect(countdownSeconds(0)).toBe(300);
    expect(countdownSeconds(0.9)).toBe(300);
    expect(countdownSeconds(1)).toBe(299);
    expect(countdownSeconds(60)).toBe(240);
    expect(countdownSeconds(299)).toBe(1);
    expect(countdownSeconds(300)).toBe(0);
    expect(countdownSeconds(301)).toBe(0);
  });
});
import { beforeEach, describe, expect, it } from "vitest";
import { estimationDelta, loadBoard, parsePrediction, rankEntries, saveEntry, type Entry } from "@/game/leaderboard";

const entry = (name: string, timeMs: number, estimateMs: number, at = 1): Entry => ({ name, timeMs, estimateMs, at });
describe("mission estimation scoring", () => {
  beforeEach(() => localStorage.clear());
  it("accepts 03:45 as a prediction and rejects invalid, zero or non-multiple-of-5-second times", () => {
    expect(parsePrediction("03:45")).toBe(225000);
    expect(parsePrediction("3:45")).toBe(225000);
    expect(parsePrediction("00:05")).toBe(5000);
    expect(parsePrediction("0:05")).toBe(5000);
    expect(parsePrediction("10:00")).toBe(600000);
    for (const value of ["", "00:00", "03:60", "-1:20", "03.45", "03:47", "03:01", "00:04"]) expect(parsePrediction(value)).toBeNull();
  });
  it("scores equally early and late completions by absolute error", () => {
    expect(estimationDelta(entry("early", 210000, 225000))).toBe(15000);
    expect(estimationDelta(entry("late", 240000, 225000))).toBe(15000);
    expect(estimationDelta(entry("exact", 225000, 225000))).toBe(0);
  });
  it("ranks an accurate slower run ahead of a fast inaccurate run", () => {
    expect(rankEntries([entry("fast", 100000, 225000), entry("accurate", 230000, 225000)]).map(e => e.name)).toEqual(["accurate", "fast"]);
  });
  it("keeps earlier entries first on equal deltas instead of rewarding speed", () => {
    expect(rankEntries([entry("fast", 210000, 225000, 2), entry("slow", 240000, 225000, 1)]).map(e => e.name)).toEqual(["slow", "fast"]);
  });
  it("re-ranks existing Classic entries and preserves the device key", () => {
    localStorage.setItem("block-escape-leaderboard", JSON.stringify([entry("fast", 100000, 225000), entry("accurate", 225000, 225000)]));
    expect(loadBoard().map(e => e.name)).toEqual(["accurate", "fast"]);
  });
  it("isolates Backrooms levels and Classic scores", () => {
    saveEntry(entry("classic", 225000, 225000));
    saveEntry(entry("lobby", 240000, 225000), "backrooms-level-0");
    expect(loadBoard().map(e => e.name)).toEqual(["classic"]);
    expect(loadBoard("backrooms-level-0").map(e => e.name)).toEqual(["lobby"]);
    expect(loadBoard("backrooms-level-1")).toEqual([]);
  });
  it("persists optional advancement and bonus points on leaderboard entries", () => {
    const advanced: Entry = { ...entry("lobby", 240000, 225000), achievement: "Pitwall Ploy", bonusPoints: 500 };
    expect(saveEntry(advanced, "backrooms-level-0")).toEqual([advanced]);
    expect(loadBoard("backrooms-level-0")).toEqual([advanced]);
  });
  it("keeps only the twenty most accurate runs", () => {
    expect(rankEntries(Array.from({ length: 25 }, (_, i) => entry(String(i), 225000 + i * 1000, 225000)))).toHaveLength(20);
  });
});
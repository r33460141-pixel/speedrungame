import { describe, expect, it } from "vitest";
import { createReflection } from "@/backrooms/reflection";

describe("Backrooms round reflection", () => {
  it("shows measured activity shares and signed category errors against the estimate split", () => {
    const reflection = createReflection({ exploration: 220, puzzle: 141, backtracking: 39 }, 375000);
    expect(reflection.categories.map(({ percent }) => percent)).toEqual([55, 35, 10]);
    expect(reflection.categories.map(({ errorSeconds }) => errorSeconds)).toEqual([40, 21, -36]);
    expect(reflection.netErrorSeconds).toBe(25);
  });

  it("keeps empty activity percentages valid and skips feedback without an estimate", () => {
    const reflection = createReflection({ exploration: 0, puzzle: 0, backtracking: 0 }, null);
    expect(reflection.categories.map(({ percent }) => percent)).toEqual([100, 0, 0]);
    expect(reflection.categories.every(({ errorSeconds }) => errorSeconds === null)).toBe(true);
    expect(reflection.netErrorSeconds).toBeNull();
  });
});

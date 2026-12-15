import { describe, expect, it } from "vitest";
import { createReflection } from "@/backrooms/reflection";

describe("Backrooms round reflection", () => {
  it("compares the total estimate with actual time and gives practical guidance", () => {
    const reflection = createReflection({ exploration: 220, puzzle: 141, backtracking: 39 }, 375000);
    expect(reflection.categories.map(({ percent }) => percent)).toEqual([55, 35, 10]);
    expect(reflection.netErrorSeconds).toBe(25);
    expect(reflection.errorPercent).toBe(6);
    expect(reflection.largestCategory).toBe("Exploration / Navigation");
    expect(reflection.largestCategoryTip).toContain("preparation or research");
    expect(reflection.guidance).toContain("Close estimate");
  });

  it("suggests adjusting estimates when a task takes much longer or less than planned", () => {
    const under = createReflection({ exploration: 120, puzzle: 60, backtracking: 20 }, 100000);
    expect(under.netErrorSeconds).toBe(100);
    expect(under.guidance).toContain("You underestimated");

    const over = createReflection({ exploration: 60, puzzle: 30, backtracking: 10 }, 200000);
    expect(over.netErrorSeconds).toBe(-100);
    expect(over.guidance).toContain("You overestimated");
  });

  it("keeps empty activity percentages valid and skips feedback without an estimate", () => {
    const reflection = createReflection({ exploration: 0, puzzle: 0, backtracking: 0 }, null);
    expect(reflection.categories.map(({ percent }) => percent)).toEqual([100, 0, 0]);
    expect(reflection.netErrorSeconds).toBeNull();
    expect(reflection.errorPercent).toBeNull();
    expect(reflection.largestCategory).toBeNull();
    expect(reflection.largestCategoryTip).toBeNull();
    expect(reflection.guidance).toContain("write down an estimate");
  });
});

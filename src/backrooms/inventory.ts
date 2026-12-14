import { getLevel, objectiveCount, rungCount, type Session } from "./rules";

export const INVENTORY_KEY = "KeyE";
export const INTERACT_KEY = "KeyQ";
export const HOTBAR_SIZE = 9;
export type ItemKind = "fists" | "objective" | "rung" | "firework";
export const INITIAL_HOTBAR: (ItemKind | null)[] = ["fists", "objective", "rung", "firework", null, null, null, null, null];
export function itemCount(s: Session, kind: ItemKind) {
  switch (kind) {
    case "fists": return 1;
    case "objective": return objectiveCount(s);
    case "rung": return Math.max(0, rungCount(s) - s.rungsPlaced);
    case "firework": return s.inv.fireworks;
  }
}
export function itemName(s: Session, kind: ItemKind) {
  return { fists: "Fists", objective: getLevel(s.index).item || "Objective", rung: "Ladder rungs", firework: "Firework" }[kind];
}
export function hotbarIndex(code: string) {
  const match = /^Digit([1-9])$/.exec(code);
  return match ? Number(match[1]) - 1 : null;
}
export function cycleSlot(current: number, direction: number) {
  return (current + Math.sign(direction) + HOTBAR_SIZE) % HOTBAR_SIZE;
}
export function swapSlots(slots: (ItemKind | null)[], from: number, to: number) {
  if (from < 0 || to < 0 || from >= slots.length || to >= slots.length) return slots;
  const next = [...slots];
  [next[from], next[to]] = [next[to] ?? null, next[from] ?? null];
  return next;
}
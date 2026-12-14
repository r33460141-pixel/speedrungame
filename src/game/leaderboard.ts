import { parseTime } from "./time";

export interface Entry { name: string; timeMs: number; estimateMs: number; at: number; achievement?: string; bonusPoints?: number }
const KEY = "block-escape-leaderboard";
export const estimationDelta = (e: Pick<Entry, "timeMs" | "estimateMs">) => Math.abs(e.estimateMs - e.timeMs);
export const rankEntries = (entries: Entry[]) => [...entries].sort((a, b) => estimationDelta(a) - estimationDelta(b) || a.at - b.at).slice(0, 20);
export const parsePrediction = parseTime;
const boardKey = (scope: string) => scope === "classic" ? KEY : `${KEY}-${scope}`;
export function loadBoard(scope = "classic"): Entry[] {
  try {
    const data: unknown = JSON.parse(localStorage.getItem(boardKey(scope)) || "[]");
    if (!Array.isArray(data)) return [];
    return rankEntries(data.filter((e): e is Entry => e && typeof e.name === "string" && Number.isFinite(e.timeMs) && e.timeMs >= 0 &&
      Number.isFinite(e.estimateMs) && e.estimateMs > 0 && Number.isFinite(e.at) &&
      (e.achievement === undefined || typeof e.achievement === "string") &&
      (e.bonusPoints === undefined || (Number.isFinite(e.bonusPoints) && e.bonusPoints >= 0))));
  } catch { return []; }
}
export function saveEntry(e: Entry, scope = "classic") {
  const list = rankEntries([...loadBoard(scope), e]);
  localStorage.setItem(boardKey(scope), JSON.stringify(list));
  return list;
}

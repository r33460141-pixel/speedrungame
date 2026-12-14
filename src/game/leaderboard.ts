export interface Entry { name: string; timeMs: number; estimateMs: number; at: number }
const KEY = "block-escape-leaderboard";
export const estimationDelta = (e: Pick<Entry, "timeMs" | "estimateMs">) => Math.abs(e.estimateMs - e.timeMs);
export const rankEntries = (entries: Entry[]) => [...entries].sort((a, b) => estimationDelta(a) - estimationDelta(b) || a.at - b.at).slice(0, 20);
export function parsePrediction(value: string): number | null {
  if (!/^\d{1,3}:[0-5]\d$/.test(value)) return null;
  const [minutes, seconds] = value.split(":").map(Number);
  const ms = ((minutes ?? 0) * 60 + (seconds ?? 0)) * 1000;
  return ms > 0 && (seconds ?? 0) % 5 === 0 ? ms : null;
}
const boardKey = (scope: string) => scope === "classic" ? KEY : `${KEY}-${scope}`;
export function loadBoard(scope = "classic"): Entry[] {
  try {
    const data: unknown = JSON.parse(localStorage.getItem(boardKey(scope)) || "[]");
    if (!Array.isArray(data)) return [];
    return rankEntries(data.filter((e): e is Entry => e && typeof e.name === "string" && Number.isFinite(e.timeMs) && e.timeMs >= 0 && Number.isFinite(e.estimateMs) && e.estimateMs > 0 && Number.isFinite(e.at)));
  } catch { return []; }
}
export function saveEntry(e: Entry, scope = "classic") {
  const list = rankEntries([...loadBoard(scope), e]);
  localStorage.setItem(boardKey(scope), JSON.stringify(list));
  return list;
}

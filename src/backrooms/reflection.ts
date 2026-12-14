export interface ActivityBreakdown {
  exploration: number;
  puzzle: number;
  backtracking: number;
}

const CATEGORIES = [
  { id: "exploration", label: "Exploration / Navigation", targetPercent: 48 },
  { id: "puzzle", label: "Puzzle Solving / Word Guessing", targetPercent: 32 },
  { id: "backtracking", label: "Backtracking / Hiding", targetPercent: 20 },
] as const;

export function createReflection(activity: ActivityBreakdown, estimateMs: number | null) {
  const actualSeconds = CATEGORIES.map(({ id }) => Math.max(0, activity[id]));
  const totalSeconds = actualSeconds.reduce((total, seconds) => total + seconds, 0);
  const rawPercentages = totalSeconds > 0
    ? actualSeconds.map((seconds) => seconds / totalSeconds * 100)
    : [100, 0, 0];
  const percentages = rawPercentages.map(Math.floor);
  let remaining = 100 - percentages.reduce((total, percentage) => total + percentage, 0);
  const order = rawPercentages.map((value, index) => ({ index, fraction: value - Math.floor(value) }))
    .sort((a, b) => b.fraction - a.fraction);
  for (let index = 0; index < remaining; index++) {
    const category = order[index % order.length];
    if (category) percentages[category.index] = (percentages[category.index] ?? 0) + 1;
  }
  const estimateSeconds = estimateMs === null ? null : estimateMs / 1000;
  const categories = CATEGORIES.map((category, index) => {
    const actual = actualSeconds[index] ?? 0;
    const estimated = estimateSeconds === null ? null : estimateSeconds * category.targetPercent / 100;
    return {
      ...category,
      actualSeconds: actual,
      percent: percentages[index] ?? 0,
      estimatedSeconds: estimated,
      errorSeconds: estimated === null ? null : actual - estimated,
    };
  });
  return {
    totalSeconds,
    netErrorSeconds: estimateSeconds === null ? null : totalSeconds - estimateSeconds,
    categories,
  };
}

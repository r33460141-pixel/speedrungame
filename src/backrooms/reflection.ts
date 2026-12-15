export interface ActivityBreakdown {
  exploration: number;
  puzzle: number;
  backtracking: number;
}

const CATEGORIES = [
  { id: "exploration", label: "Exploration / Navigation" },
  { id: "puzzle", label: "Objectives / Interactions" },
  { id: "backtracking", label: "Revisiting routes / Hiding" },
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
  const netErrorSeconds = estimateSeconds === null ? null : totalSeconds - estimateSeconds;
  const errorPercent = netErrorSeconds === null || totalSeconds === 0
    ? null
    : Math.round(Math.abs(netErrorSeconds) / totalSeconds * 100);
  const categories = CATEGORIES.map((category, index) => {
    const actual = actualSeconds[index] ?? 0;
    return {
      ...category,
      actualSeconds: actual,
      percent: percentages[index] ?? 0,
    };
  });
  const largestCategory = totalSeconds > 0
    ? categories.reduce((largest, category) => category.actualSeconds > largest.actualSeconds ? category : largest).label
    : null;
  const largestCategoryTip = totalSeconds === 0
    ? null
    : categories[0]?.actualSeconds === Math.max(...actualSeconds)
      ? "For a real task, estimate preparation or research separately from the main work."
      : categories[1]?.actualSeconds === Math.max(...actualSeconds)
        ? "For a real task, split decisions and work steps into smaller estimates."
        : "For a real task, reserve a little time for interruptions, rework, or getting back on track.";
  const guidance = estimateSeconds === null
    ? "For a real task, write down an estimate before starting, then compare it with the time you actually spent."
    : totalSeconds === 0
      ? "There was not enough recorded time to compare this estimate. Try the same review after a full task."
      : errorPercent !== null && errorPercent <= 10
        ? "Close estimate. Use this run as a baseline for similar tasks, and keep checking your progress against the plan."
        : (netErrorSeconds ?? 0) > 0
          ? "You underestimated the time. For a real task, estimate each step, include setup and transitions, then add a small buffer."
          : "You overestimated the time. Compare which steps took less time and use those measured times next time, while keeping a buffer for interruptions.";
  return {
    totalSeconds,
    estimateSeconds,
    netErrorSeconds,
    errorPercent,
    largestCategory,
    largestCategoryTip,
    guidance,
    categories,
  };
}

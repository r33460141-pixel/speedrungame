export function parseTime(value: string): number | null {
  if (!/^\d{1,3}:[0-5]\d$/.test(value)) return null;
  const [minutes, seconds] = value.split(":").map(Number);
  const ms = ((minutes ?? 0) * 60 + (seconds ?? 0)) * 1000;
  return ms > 0 && (seconds ?? 0) % 5 === 0 ? ms : null;
}

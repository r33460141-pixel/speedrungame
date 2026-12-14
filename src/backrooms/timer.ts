export const DEFAULT_TIME_LIMIT = 5 * 60;

export function validTimeLimitSeconds(seconds: number) {
  return Number.isSafeInteger(seconds) && seconds > 0 && seconds % 5 === 0;
}

export function countdownSeconds(elapsed: number, timeLimit = DEFAULT_TIME_LIMIT) {
  return Math.max(0, timeLimit - Math.floor(Math.max(0, elapsed)));
}
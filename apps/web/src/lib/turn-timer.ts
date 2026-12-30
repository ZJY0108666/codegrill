export const TURN_SOFT_LIMIT_SEC = 180; // 3 minutes gentle wrap-up hint
export const TURN_MAX_REPORTED_SEC = 3_600;

export function clampDurationSec(seconds: number): number {
  if (!Number.isFinite(seconds) || seconds < 0) return 0;
  return Math.min(TURN_MAX_REPORTED_SEC, Math.floor(seconds));
}

export function formatTurnDuration(seconds: number): string {
  const safe = clampDurationSec(seconds);
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function isTurnOverSoftLimit(seconds: number): boolean {
  return clampDurationSec(seconds) >= TURN_SOFT_LIMIT_SEC;
}

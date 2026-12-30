import { describe, expect, it } from 'vitest';
import {
  clampDurationSec,
  formatTurnDuration,
  isTurnOverSoftLimit,
  TURN_MAX_REPORTED_SEC,
  TURN_SOFT_LIMIT_SEC,
} from '../lib/turn-timer';

describe('turn-timer helpers', () => {
  it('formats durations as zero-padded MM:SS', () => {
    expect(formatTurnDuration(0)).toBe('00:00');
    expect(formatTurnDuration(9)).toBe('00:09');
    expect(formatTurnDuration(185)).toBe('03:05');
    expect(formatTurnDuration(760)).toBe('12:40');
  });

  it('flags soft limit at 180 seconds without affecting earlier seconds', () => {
    expect(TURN_SOFT_LIMIT_SEC).toBe(180);
    expect(isTurnOverSoftLimit(179)).toBe(false);
    expect(isTurnOverSoftLimit(180)).toBe(true);
    expect(isTurnOverSoftLimit(240)).toBe(true);
  });

  it('clamps invalid or extreme values safely within bounds', () => {
    expect(clampDurationSec(-5)).toBe(0);
    expect(clampDurationSec(Number.NaN)).toBe(0);
    expect(clampDurationSec(42.9)).toBe(42);
    expect(clampDurationSec(TURN_MAX_REPORTED_SEC + 500)).toBe(TURN_MAX_REPORTED_SEC);
  });
});

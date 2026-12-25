import { describe, expect, it, vi } from 'vitest';
import { TelemetryService } from '../telemetry.service';

describe('TelemetryService', () => {
  it('tracks session, evidence, rate-limit counters, and triggers cost alert once', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const telemetry = TelemetryService.createForTesting(1_000);

    telemetry.recordSessionCreated();
    telemetry.recordSessionCompleted();
    telemetry.recordEvidenceRetry();
    telemetry.recordEvidenceFallback();
    telemetry.recordRateLimitBlocked();

    expect(telemetry.addTokens(400)).toBe(false);
    expect(telemetry.addTokens(700)).toBe(true); // crosses 1000 threshold
    expect(telemetry.addTokens(200)).toBe(false); // only alert once per day
    expect(warnSpy).toHaveBeenCalledTimes(1);

    const snap = telemetry.getSnapshot();
    expect(snap.sessionsCreated).toBe(1);
    expect(snap.sessionsCompleted).toBe(1);
    expect(snap.evidenceRetries).toBe(1);
    expect(snap.evidenceFallbacks).toBe(1);
    expect(snap.rateLimitBlocked).toBe(1);
    expect(snap.dailyTokensUsed).toBe(1_300);
    expect(snap.costAlertTriggered).toBe(true);

    warnSpy.mockRestore();
  });
});

import type { ArgumentsHost } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { GlobalExceptionFilter } from '../global-exception.filter';
import { parseOptionalGitHubPat, redactSecrets } from '../secret-redactor';

function buildSyntheticFineGrainedPat(): string {
  return ['github', 'pat', '11AAAA22BBBB33CCCC44DDDD55'].join('_');
}

function buildSyntheticClassicPat(): string {
  return `${'gh'}${'p_'}${'A1B2C3D4E5'.repeat(3)}`;
}

describe('secret-redactor', () => {
  it('redacts GitHub PATs, Bearer headers, and Postgres URLs', () => {
    const fg = buildSyntheticFineGrainedPat();
    const classic = buildSyntheticClassicPat();
    const raw = `Auth failed: Bearer ${fg}, classic=${classic}, db=postgresql://user:pass@localhost:5432/app`;

    const redacted = redactSecrets(raw);
    expect(redacted).not.toContain(fg);
    expect(redacted).not.toContain(classic);
    expect(redacted).not.toContain('user:pass');
    expect(redacted).toContain('[REDACTED]');
  });

  it('validates optional GitHub PAT header without echoing malformed input', () => {
    const fg = buildSyntheticFineGrainedPat();
    const classic = buildSyntheticClassicPat();

    expect(parseOptionalGitHubPat(undefined)).toBeUndefined();
    expect(parseOptionalGitHubPat('   ')).toBeUndefined();
    expect(parseOptionalGitHubPat(`  ${fg}  `)).toBe(fg);
    expect(parseOptionalGitHubPat(classic)).toBe(classic);

    const bad = 'invalid_token_should_never_echo';
    try {
      parseOptionalGitHubPat(bad);
      expect.fail('Expected malformed token to throw');
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      expect(msg).not.toContain(bad);
      expect(error).toMatchObject({ httpStatus: 400 });
    }

    expect(() => parseOptionalGitHubPat([fg, classic])).toThrow();
  });

  it('GlobalExceptionFilter redacts tokens from response message and 5xx logs', () => {
    const fg = buildSyntheticFineGrainedPat();
    const filter = new GlobalExceptionFilter();
    const jsonMock = vi.fn();
    const statusMock = vi.fn(() => ({ json: jsonMock }));
    const host = {
      switchToHttp: () => ({
        getRequest: () => ({
          method: 'POST',
          originalUrl: '/api/interviews/jobs',
          url: '/api/interviews/jobs',
          headers: { 'x-github-token': fg },
        }),
        getResponse: () => ({
          headersSent: false,
          writableEnded: false,
          getHeader: () => 'req-123',
          status: statusMock,
        }),
      }),
    } as unknown as ArgumentsHost;

    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    filter.catch(new Error(`Unexpected leak: ${fg}`), host);

    expect(statusMock).toHaveBeenCalledWith(500);
    const payload = jsonMock.mock.calls[0]?.[0] as { message?: string };
    expect(payload.message ?? '').not.toContain(fg);
    const logged = consoleSpy.mock.calls.flat().join(' ');
    expect(logged).not.toContain(fg);
    consoleSpy.mockRestore();
  });
});

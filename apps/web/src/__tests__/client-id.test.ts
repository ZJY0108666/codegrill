import { afterEach, describe, expect, it, vi } from 'vitest';
import { getClientHeaders, getOrCreateClientId } from '../lib/client-id';

describe('client-id helper', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('returns empty string and empty headers during SSR', () => {
    expect(getOrCreateClientId()).toBe('');
    expect(getClientHeaders()).toEqual({});
  });

  it('creates, persists, and reuses anonymous client ID in browser', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => {
          store.set(k, v);
        },
      },
      crypto: {
        randomUUID: () => 'anon-uuid-123456',
      },
    });

    const first = getOrCreateClientId();
    const second = getOrCreateClientId();
    expect(first).toBe('anon-uuid-123456');
    expect(second).toBe('anon-uuid-123456');
    expect(getClientHeaders()).toEqual({ 'x-codegrill-client-id': 'anon-uuid-123456' });
  });
});

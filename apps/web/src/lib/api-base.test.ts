import { describe, expect, it } from 'vitest';
import { resolveApiBaseUrl, resolveServerApiBaseUrl } from './api-base';

describe('api-base URL resolution', () => {
  it('defaults to localhost:3001 when NEXT_PUBLIC_API_URL is undefined', () => {
    expect(resolveApiBaseUrl(undefined)).toBe('http://localhost:3001');
  });

  it('returns empty string for same-origin empty or slash values', () => {
    expect(resolveApiBaseUrl('')).toBe('');
    expect(resolveApiBaseUrl('   ')).toBe('');
    expect(resolveApiBaseUrl(' / ')).toBe('');
  });

  it('strips trailing slash from explicit API URLs', () => {
    expect(resolveApiBaseUrl('https://api.example.com/')).toBe('https://api.example.com');
    expect(resolveApiBaseUrl(' http://localhost:3001/ ')).toBe('http://localhost:3001');
  });

  it('prefers INTERNAL_API_URL for server-side fetches', () => {
    expect(resolveServerApiBaseUrl('http://api:3001/', '')).toBe('http://api:3001');
    expect(resolveServerApiBaseUrl(' http://api:3001 ', 'https://public.example.com')).toBe(
      'http://api:3001',
    );
  });

  it('falls back cleanly for server-side fetches when internal URL is absent', () => {
    expect(resolveServerApiBaseUrl(undefined, '')).toBe('http://localhost:3001');
    expect(resolveServerApiBaseUrl('', '/')).toBe('http://localhost:3001');
    expect(resolveServerApiBaseUrl(undefined, 'https://api.example.com/')).toBe(
      'https://api.example.com',
    );
  });
});

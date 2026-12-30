const DEFAULT_LOCAL_API_URL = 'http://localhost:3001';

/**
 * Resolve the browser-facing API base URL.
 * - Undefined (local dev / local desktop production without root .env): defaults to http://localhost:3001.
 * - Empty string or '/' (Docker Compose + Caddy same-origin proxy): returns '' so requests go to /api/*.
 * - Any explicit URL: strips trailing slash.
 */
export function resolveApiBaseUrl(
  rawValue: string | undefined = process.env.NEXT_PUBLIC_API_URL,
): string {
  if (rawValue === undefined) return DEFAULT_LOCAL_API_URL;
  const trimmed = rawValue.trim();
  if (trimmed === '' || trimmed === '/') return '';
  return trimmed.replace(/\/$/, '');
}

export const API_BASE_URL = resolveApiBaseUrl();

/**
 * Resolve the server-side (SSR / generateMetadata) API base URL.
 * Prefers INTERNAL_API_URL (e.g. http://api:3001 inside Docker network), then non-empty
 * NEXT_PUBLIC_API_URL, then defaults to http://localhost:3001.
 */
export function resolveServerApiBaseUrl(
  internalUrl: string | undefined = process.env.INTERNAL_API_URL,
  publicUrl: string | undefined = process.env.NEXT_PUBLIC_API_URL,
): string {
  const internal = internalUrl?.trim();
  if (internal) return internal.replace(/\/$/, '');

  const pub = publicUrl?.trim();
  if (pub && pub !== '/') return pub.replace(/\/$/, '');

  return DEFAULT_LOCAL_API_URL;
}

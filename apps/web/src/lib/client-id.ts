const STORAGE_KEY = 'codegrill_client_id';

function generateId(): string {
  if (typeof window !== 'undefined' && window.crypto?.randomUUID) {
    return window.crypto.randomUUID();
  }
  return `cg_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

export function getOrCreateClientId(): string {
  if (typeof window === 'undefined') return '';
  try {
    const existing = window.localStorage.getItem(STORAGE_KEY);
    if (existing && existing.length >= 6) return existing;
    const created = generateId();
    window.localStorage.setItem(STORAGE_KEY, created);
    return created;
  } catch {
    return '';
  }
}

export function getClientHeaders(): Record<string, string> {
  const id = getOrCreateClientId();
  return id ? { 'x-codegrill-client-id': id } : {};
}

import type {
  CompanyStyle,
  InterviewMode,
  InterviewRounds,
  InterviewStrictness,
  Seniority,
  TargetRole,
} from '@codegrill/shared';

export const ACTIVE_JOB_STORAGE_KEY = 'codegrill_active_job_v1';
export const ACTIVE_JOB_TTL_MS = 15 * 60 * 1000;

export interface ActiveInterviewJobRecord {
  jobId: string;
  repoUrl: string;
  targetRole: TargetRole;
  strictness: InterviewStrictness;
  companyStyle?: CompanyStyle;
  seniority?: Seniority;
  interviewMode?: InterviewMode;
  maxTurns: InterviewRounds;
  focusNote: string;
  jdText: string;
  createdAt: number;
}

const VALID_ROLES = new Set<string>(['frontend', 'backend', 'fullstack']);
const VALID_STRICTNESS = new Set<string>(['gentle', 'standard', 'pressure']);
const VALID_COMPANY_STYLES = new Set<string>([
  'general',
  'bytedance',
  'ali_meituan',
  'tencent',
  'faang_en',
]);
const VALID_SENIORITY = new Set<string>(['intern', 'junior', 'senior']);
const VALID_MODES = new Set<string>(['practice', 'realistic']);
const VALID_ROUNDS = new Set<number>([4, 6, 8]);

function resolveStorage(explicit?: Storage | null): Storage | null {
  if (explicit !== undefined) return explicit;
  if (typeof window === 'undefined') return null;
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

function isValidRecord(value: unknown): value is ActiveInterviewJobRecord {
  if (typeof value !== 'object' || value === null) return false;
  const r = value as Record<string, unknown>;
  return (
    typeof r.jobId === 'string' &&
    r.jobId.trim().length > 0 &&
    typeof r.repoUrl === 'string' &&
    typeof r.targetRole === 'string' &&
    VALID_ROLES.has(r.targetRole) &&
    typeof r.strictness === 'string' &&
    VALID_STRICTNESS.has(r.strictness) &&
    typeof r.maxTurns === 'number' &&
    VALID_ROUNDS.has(r.maxTurns) &&
    typeof r.focusNote === 'string' &&
    typeof r.jdText === 'string' &&
    typeof r.createdAt === 'number' &&
    Number.isFinite(r.createdAt) &&
    (r.companyStyle === undefined ||
      (typeof r.companyStyle === 'string' && VALID_COMPANY_STYLES.has(r.companyStyle))) &&
    (r.seniority === undefined ||
      (typeof r.seniority === 'string' && VALID_SENIORITY.has(r.seniority))) &&
    (r.interviewMode === undefined ||
      (typeof r.interviewMode === 'string' && VALID_MODES.has(r.interviewMode)))
  );
}

export function saveActiveJob(
  record: ActiveInterviewJobRecord,
  storage?: Storage | null,
): boolean {
  const store = resolveStorage(storage);
  if (!store) return false;

  try {
    store.setItem(ACTIVE_JOB_STORAGE_KEY, JSON.stringify(record));
    return true;
  } catch {
    return false;
  }
}

export function loadActiveJob(
  now: number = Date.now(),
  storage?: Storage | null,
): ActiveInterviewJobRecord | null {
  const store = resolveStorage(storage);
  if (!store) return null;

  try {
    const raw = store.getItem(ACTIVE_JOB_STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!isValidRecord(parsed) || now - parsed.createdAt > ACTIVE_JOB_TTL_MS) {
      store.removeItem(ACTIVE_JOB_STORAGE_KEY);
      return null;
    }
    return parsed;
  } catch {
    try {
      store.removeItem(ACTIVE_JOB_STORAGE_KEY);
    } catch {
      // Ignore cleanup failure in private mode or blocked storage.
    }
    return null;
  }
}

export function clearActiveJob(storage?: Storage | null): void {
  const store = resolveStorage(storage);
  if (!store) return;

  try {
    store.removeItem(ACTIVE_JOB_STORAGE_KEY);
  } catch {
    // Ignore storage restrictions.
  }
}

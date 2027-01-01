'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import type { ApiErrorPayload, InterviewSessionSummary } from '@codegrill/shared';
import {
  AlertCircle,
  ArrowRight,
  History,
  Loader2,
  Lock,
  RotateCcw,
  Search,
  Trash2,
  TrendingUp,
} from 'lucide-react';
import { HistorySkeleton } from '../../components/Skeletons';
import { API_BASE_URL } from '../../lib/api-base';
import { getClientHeaders } from '../../lib/client-id';
import { formatApiError, formatNetworkError } from '../../lib/error-messages';
import {
  COMPANY_STYLE_LABELS,
  INTERVIEW_MODE_LABELS,
  LLM_MODE_LABELS,
  ROLE_LABELS,
  SENIORITY_LABELS,
  STRICTNESS_LABELS,
} from '../../lib/labels';

export default function HistoryPage() {
  const [sessions, setSessions] = useState<InterviewSessionSummary[]>([]);
  const [repoQuery, setRepoQuery] = useState('');
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [errorMessage, setErrorMessage] = useState('');
  const [deleteError, setDeleteError] = useState('');
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [storageFallback, setStorageFallback] = useState(false);
  const [retryTick, setRetryTick] = useState(0);

  useEffect(() => {
    let active = true;
    async function load() {
      setStatus('loading');
      setErrorMessage('');
      setDeleteError('');
      try {
        const [res, healthRes] = await Promise.all([
          fetch(`${API_BASE_URL}/api/interviews`, {
            headers: { ...getClientHeaders() },
          }),
          fetch(`${API_BASE_URL}/api/health`).catch(() => null),
        ]);
        if (healthRes?.ok) {
          const health = (await healthRes.json().catch(() => null)) as {
            storage?: { mode?: string };
          } | null;
          if (active) {
            setStorageFallback(health?.storage?.mode === 'memory_fallback');
          }
        }
        if (!res.ok) {
          const errBody = (await res.json().catch(() => null)) as ApiErrorPayload | null;
          if (!active) return;
          setErrorMessage(formatApiError(errBody, res.status, '加载历史记录'));
          setStatus('error');
          return;
        }
        const data = (await res.json()) as InterviewSessionSummary[];
        if (!active) return;
        setSessions(data);
        setStatus('ready');
      } catch {
        if (!active) return;
        setErrorMessage(formatNetworkError('history'));
        setStatus('error');
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [retryTick]);

  const handleDelete = async (id: string) => {
    if (deletingId) return;
    setConfirmDeleteId(null);
    setDeletingId(id);
    setDeleteError('');
    try {
      const res = await fetch(`${API_BASE_URL}/api/interviews/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: { ...getClientHeaders() },
      });
      if (!res.ok) {
        const errBody = (await res.json().catch(() => null)) as ApiErrorPayload | null;
        setDeleteError(formatApiError(errBody, res.status, '删除记录'));
        return;
      }
      setSessions((prev) => prev.filter((item) => item.id !== id));
    } catch {
      setDeleteError(formatNetworkError('history'));
    } finally {
      setDeletingId(null);
    }
  };

  useEffect(() => {
    if (!confirmDeleteId) return;
    const timer = window.setTimeout(() => setConfirmDeleteId(null), 5_000);
    return () => window.clearTimeout(timer);
  }, [confirmDeleteId]);

  const filtered = useMemo(() => {
    const q = repoQuery.trim().toLowerCase();
    if (!q) return sessions;
    return sessions.filter((item) => `${item.owner}/${item.repo}`.toLowerCase().includes(q));
  }, [sessions, repoQuery]);

  // Compute score delta versus previous completed session for the same repo
  const scoreDeltaById = useMemo(() => {
    const deltas: Record<string, number> = {};
    const lastScoreByRepo = new Map<string, number>();
    const asc = [...sessions].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
    for (const item of asc) {
      if (item.overallScore === undefined) continue;
      const key = `${item.owner}/${item.repo}`;
      const prev = lastScoreByRepo.get(key);
      if (prev !== undefined) {
        deltas[item.id] = item.overallScore - prev;
      }
      lastScoreByRepo.set(key, item.overallScore);
    }
    return deltas;
  }, [sessions]);

  return (
    <main className="mx-auto max-w-5xl px-6 pb-20 pt-10">
      <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="inline-flex items-center gap-2.5 text-2xl font-semibold tracking-tight text-zinc-50">
            <History className="h-5 w-5 text-zinc-400" />
            面试历史与二刷对比
          </h1>
          <p className="mt-1.5 text-sm text-zinc-400">
            自动记录本机历史会话，同仓库二刷展示分差。
          </p>
        </div>
      </div>

      {storageFallback && (
        <div
          role="status"
          className="mb-4 flex items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-200"
        >
          <AlertCircle className="h-4 w-4 shrink-0 text-amber-400" />
          <span>数据库暂时波动，当前新会话已自动保存在临时内存中，恢复后会自动同步。</span>
        </div>
      )}

      {deleteError && (
        <div
          role="alert"
          className="mb-4 flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-200"
        >
          <AlertCircle className="h-4 w-4 shrink-0 text-red-400" />
          <span>{deleteError}</span>
        </div>
      )}

      <div className="surface-card mb-6 flex items-center gap-2.5 rounded-xl px-4 py-3">
        <Search className="h-4 w-4 shrink-0 text-zinc-500" />
        <input
          type="text"
          value={repoQuery}
          onChange={(e) => setRepoQuery(e.target.value)}
          placeholder="搜索仓库名…"
          className="w-full bg-transparent text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
        />
      </div>

      {status === 'loading' && <HistorySkeleton />}

      {status === 'error' && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-500/30 bg-red-500/10 p-5 text-sm text-red-200">
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0 text-red-400" />
            <span>{errorMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => setRetryTick((prev) => prev + 1)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-red-400/40 bg-red-500/10 px-3 py-1.5 text-xs font-medium text-red-100 transition-colors duration-150 hover:bg-red-500/20"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            重试
          </button>
        </div>
      )}

      {status === 'ready' && filtered.length === 0 && (
        <div className="surface-card rounded-xl py-20 text-center">
          {sessions.length > 0 && repoQuery.trim().length > 0 ? (
            <>
              <p className="text-sm text-zinc-400">
                未找到包含「{repoQuery.trim()}」的面试记录
              </p>
              <button
                type="button"
                onClick={() => setRepoQuery('')}
                className="mt-5 inline-flex items-center gap-1.5 rounded-lg border border-white/[0.12] bg-white/[0.04] px-5 py-2.5 text-xs font-medium text-zinc-100 transition-colors duration-150 hover:bg-white/[0.08]"
              >
                清空搜索条件
              </button>
            </>
          ) : (
            <>
              <p className="text-sm text-zinc-400">暂无模拟面试记录</p>
              <Link
                href="/"
                className="mt-5 inline-flex items-center gap-1.5 rounded-lg bg-zinc-100 px-5 py-2.5 text-xs font-medium text-zinc-950 transition-colors duration-150 hover:bg-white active:scale-[0.985]"
              >
                发起第一场模拟面试
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </>
          )}
        </div>
      )}

      {status === 'ready' && filtered.length > 0 && (
        <div className="space-y-3">
          {filtered.map((item) => {
            const delta = scoreDeltaById[item.id];
            const isDeleting = deletingId === item.id;
            return (
              <div
                key={item.id}
                className="surface-card flex items-center justify-between gap-3 rounded-xl p-4 transition-colors duration-150 hover:border-white/[0.16] hover:bg-[var(--bg-elevated)] sm:p-5"
              >
                <Link
                  href={`/sessions/${item.id}`}
                  className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-4"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2 font-mono text-sm">
                      <span className="break-all font-medium text-zinc-100">
                        {item.owner}/{item.repo}
                      </span>
                      {item.isPrivateRepo && (
                        <span className="inline-flex items-center gap-1 rounded-md border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 font-sans text-[10px] text-amber-200">
                          <Lock className="h-2.5 w-2.5" />
                          私有
                        </span>
                      )}
                      <span className="rounded-md border border-white/[0.08] bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10px] text-zinc-400">
                        {item.commitSha.slice(0, 7)}
                      </span>
                      <span className="rounded-md border border-white/[0.08] bg-white/[0.04] px-2 py-0.5 font-sans text-[11px] text-zinc-300">
                        {ROLE_LABELS[item.targetRole]}
                      </span>
                      <span className="rounded-md border border-white/[0.08] bg-white/[0.04] px-2 py-0.5 font-sans text-[11px] text-zinc-300">
                        {STRICTNESS_LABELS[item.strictness]}
                      </span>
                      {item.companyStyle && item.companyStyle !== 'general' && (
                        <span className="rounded-md border border-blue-400/30 bg-blue-500/10 px-2 py-0.5 font-sans text-[11px] text-blue-200">
                          {COMPANY_STYLE_LABELS[item.companyStyle]}
                        </span>
                      )}
                      {item.seniority && (
                        <span className="rounded-md border border-white/[0.08] bg-white/[0.03] px-2 py-0.5 font-sans text-[11px] text-zinc-400">
                          {SENIORITY_LABELS[item.seniority]}
                        </span>
                      )}
                      {item.interviewMode === 'realistic' && (
                        <span className="rounded-md border border-zinc-500/40 bg-zinc-500/10 px-2 py-0.5 font-sans text-[11px] text-zinc-200">
                          {INTERVIEW_MODE_LABELS.realistic}
                        </span>
                      )}
                    </div>
                    <p
                      suppressHydrationWarning
                      className="tabular-nums-text mt-1.5 font-mono text-xs text-zinc-500"
                    >
                      {new Date(item.createdAt).toLocaleString('zh-CN')} · 进度 {item.currentTurn}/
                      {item.maxTurns} 轮
                      {item.llmMode === 'mock' ? ` · ${LLM_MODE_LABELS.mock}` : ''}
                    </p>
                  </div>

                  <div className="flex shrink-0 items-center gap-3 font-mono text-xs">
                    {item.overallScore !== undefined ? (
                      <div className="tabular-nums-text flex items-center gap-2">
                        <span className="text-lg font-semibold text-zinc-100">
                          {item.overallScore}
                        </span>
                        <span className="text-zinc-500">/100</span>
                        {delta !== undefined && (
                          <span
                            className={`inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[10px] ${
                              delta >= 0
                                ? 'bg-emerald-500/15 text-emerald-300'
                                : 'bg-red-500/15 text-red-300'
                            }`}
                          >
                            <TrendingUp className="h-3 w-3" />
                            {delta >= 0 ? `+${delta}` : delta}
                          </span>
                        )}
                      </div>
                    ) : (
                      <span className="rounded-md border border-amber-500/35 bg-amber-500/10 px-2.5 py-0.5 text-amber-300">
                        进行中
                      </span>
                    )}
                    <ArrowRight className="h-4 w-4 text-zinc-500" />
                  </div>
                </Link>

                {confirmDeleteId === item.id ? (
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      disabled={Boolean(deletingId)}
                      onClick={() => void handleDelete(item.id)}
                      className="rounded-md bg-red-500/90 px-2.5 py-1 text-[11px] font-medium text-white transition-colors duration-150 hover:bg-red-500 disabled:opacity-50"
                    >
                      确认删除
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(null)}
                      className="rounded-md border border-white/[0.12] px-2 py-1 text-[11px] text-zinc-300 transition-colors duration-150 hover:bg-white/[0.08]"
                    >
                      取消
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={Boolean(deletingId)}
                    onClick={() => setConfirmDeleteId(item.id)}
                    title="删除该条记录"
                    aria-label={`删除 ${item.owner}/${item.repo} 的面试记录`}
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/[0.08] bg-white/[0.02] text-zinc-500 transition-colors duration-150 hover:border-red-500/40 hover:bg-red-500/10 hover:text-red-300 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {isDeleting ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Trash2 className="h-3.5 w-3.5" />
                    )}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </main>
  );
}

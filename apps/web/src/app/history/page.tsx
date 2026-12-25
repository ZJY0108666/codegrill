'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import type { InterviewSessionSummary } from '@codegrill/shared';
import {
  AlertCircle,
  ArrowRight,
  History,
  Loader2,
  Search,
  TrendingUp,
} from 'lucide-react';
import { getClientHeaders } from '../../lib/client-id';
import { LLM_MODE_LABELS, ROLE_LABELS, STRICTNESS_LABELS } from '../../lib/labels';

const API_BASE_URL = (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001').replace(/\/$/, '');

export default function HistoryPage() {
  const [sessions, setSessions] = useState<InterviewSessionSummary[]>([]);
  const [repoQuery, setRepoQuery] = useState('');
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [errorMessage, setErrorMessage] = useState('');

  useEffect(() => {
    let active = true;
    async function load() {
      setStatus('loading');
      try {
        const res = await fetch(`${API_BASE_URL}/api/interviews`, {
          headers: { ...getClientHeaders() },
        });
        if (!res.ok) {
          if (!active) return;
          setErrorMessage(`加载历史记录失败（HTTP ${res.status}）`);
          setStatus('error');
          return;
        }
        const data = (await res.json()) as InterviewSessionSummary[];
        if (!active) return;
        setSessions(data);
        setStatus('ready');
      } catch {
        if (!active) return;
        setErrorMessage(`无法连接到 API 服务（${API_BASE_URL}），请先启动后端服务。`);
        setStatus('error');
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, []);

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
          <h1 className="inline-flex items-center gap-2.5 text-2xl font-semibold tracking-tight text-white">
            <History className="h-5 w-5 text-emerald-400" />
            面试历史与二刷对比
          </h1>
          <p className="mt-1.5 text-sm text-slate-400">
            按匿名浏览器标识自动归档，同一仓库多次挑战自动计算得分变化。
          </p>
        </div>
      </div>

      <div className="surface-card mb-6 flex items-center gap-2.5 rounded-2xl px-4 py-3">
        <Search className="h-4 w-4 shrink-0 text-slate-500" />
        <input
          type="text"
          value={repoQuery}
          onChange={(e) => setRepoQuery(e.target.value)}
          placeholder="按 owner/repo 筛选历史记录…"
          className="w-full bg-transparent text-sm text-slate-100 placeholder:text-slate-600 focus:outline-none"
        />
      </div>

      {status === 'loading' && (
        <div className="surface-card flex items-center justify-center rounded-2xl py-20 text-sm text-slate-400">
          <Loader2 className="mr-2 h-5 w-5 animate-spin text-emerald-400" />
          加载历史记录中…
        </div>
      )}

      {status === 'error' && (
        <div className="flex items-center gap-2 rounded-2xl border border-rose-500/35 bg-rose-500/10 p-5 text-sm text-rose-200">
          <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
          {errorMessage}
        </div>
      )}

      {status === 'ready' && filtered.length === 0 && (
        <div className="surface-card rounded-2xl py-20 text-center">
          <p className="text-sm text-slate-400">暂无匹配的模拟面试记录</p>
          <Link
            href="/"
            className="mt-5 inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-5 py-2.5 text-xs font-semibold text-slate-950 shadow-[0_8px_20px_-8px_rgba(16,185,129,0.55)] transition hover:bg-emerald-400 active:scale-[0.985]"
          >
            发起第一场模拟面试
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      )}

      {status === 'ready' && filtered.length > 0 && (
        <div className="space-y-3">
          {filtered.map((item) => {
            const delta = scoreDeltaById[item.id];
            return (
              <Link
                key={item.id}
                href={`/sessions/${item.id}`}
                className="surface-card flex flex-wrap items-center justify-between gap-4 rounded-2xl p-5 transition hover:-translate-y-0.5 hover:border-emerald-500/40"
              >
                <div>
                  <div className="flex flex-wrap items-center gap-2 font-mono text-sm">
                    <span className="font-medium text-slate-100">
                      {item.owner}/{item.repo}
                    </span>
                    <span className="rounded-md border border-white/[0.08] bg-[#090b0f] px-1.5 py-0.5 text-[10px] text-slate-400">
                      {item.commitSha.slice(0, 7)}
                    </span>
                    <span className="rounded-md border border-white/[0.08] bg-white/[0.04] px-2 py-0.5 font-sans text-[11px] text-slate-300">
                      {ROLE_LABELS[item.targetRole]}
                    </span>
                    <span className="rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 font-sans text-[11px] text-emerald-300">
                      {STRICTNESS_LABELS[item.strictness]}
                    </span>
                  </div>
                  <p className="tabular-nums-text mt-1.5 font-mono text-xs text-slate-500">
                    {new Date(item.createdAt).toLocaleString('zh-CN')} · 进度 {item.currentTurn}/
                    {item.maxTurns} 轮 · {LLM_MODE_LABELS[item.llmMode]}
                  </p>
                </div>

                <div className="flex items-center gap-3 font-mono text-xs">
                  {item.overallScore !== undefined ? (
                    <div className="tabular-nums-text flex items-center gap-2">
                      <span className="text-lg font-semibold text-emerald-400">
                        {item.overallScore}
                      </span>
                      <span className="text-slate-500">/100</span>
                      {delta !== undefined && (
                        <span
                          className={`inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[10px] ${
                            delta >= 0
                              ? 'bg-emerald-500/15 text-emerald-300'
                              : 'bg-rose-500/15 text-rose-300'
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
                  <ArrowRight className="h-4 w-4 text-slate-500" />
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </main>
  );
}

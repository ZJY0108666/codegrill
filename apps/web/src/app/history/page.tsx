'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import type { InterviewSessionSummary } from '@codegrill/shared';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  History,
  Loader2,
  Search,
  Terminal,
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
    <main className="mx-auto max-w-5xl px-6 py-10">
      <header className="mb-8 flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-6">
        <div className="flex items-center gap-4">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 font-mono text-xs text-slate-400 transition hover:text-emerald-300"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            返回首页
          </Link>
          <h1 className="inline-flex items-center gap-2 text-xl font-semibold text-slate-50">
            <History className="h-5 w-5 text-emerald-400" />
            面试历史与二刷对比
          </h1>
        </div>
        <span className="inline-flex items-center gap-1.5 font-mono text-xs text-slate-500">
          <Terminal className="h-3.5 w-3.5" />
          匿名浏览器标识自动归档
        </span>
      </header>

      <div className="mb-6 flex items-center gap-2 rounded-lg border border-slate-800 bg-[#11161f] px-3 py-2">
        <Search className="h-4 w-4 text-slate-500" />
        <input
          type="text"
          value={repoQuery}
          onChange={(e) => setRepoQuery(e.target.value)}
          placeholder="按 owner/repo 筛选历史记录…"
          className="w-full bg-transparent text-sm text-slate-100 placeholder:text-slate-600 focus:outline-none"
        />
      </div>

      {status === 'loading' && (
        <div className="flex items-center justify-center rounded-lg border border-slate-800 bg-[#11161f] py-16 text-sm text-slate-400">
          <Loader2 className="mr-2 h-5 w-5 animate-spin text-emerald-400" />
          加载历史记录中…
        </div>
      )}

      {status === 'error' && (
        <div className="flex items-center gap-2 rounded-lg border border-rose-500/40 bg-rose-500/10 p-5 text-sm text-rose-200">
          <AlertCircle className="h-4 w-4 text-rose-400" />
          {errorMessage}
        </div>
      )}

      {status === 'ready' && filtered.length === 0 && (
        <div className="rounded-lg border border-slate-800 bg-[#11161f] py-16 text-center">
          <p className="text-sm text-slate-400">暂无匹配的模拟面试记录</p>
          <Link
            href="/"
            className="mt-4 inline-flex items-center gap-1.5 rounded bg-emerald-600 px-4 py-2 text-xs font-medium text-white hover:bg-emerald-500"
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
                className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-slate-800 bg-[#11161f] p-5 transition hover:border-emerald-500/50"
              >
                <div>
                  <div className="flex flex-wrap items-center gap-2 font-mono text-sm">
                    <span className="font-medium text-slate-100">
                      {item.owner}/{item.repo}
                    </span>
                    <span className="rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 text-[10px] text-slate-400">
                      {item.commitSha.slice(0, 7)}
                    </span>
                    <span className="rounded border border-slate-700 bg-[#0b0e14] px-1.5 py-0.5 text-[10px] text-slate-300">
                      {ROLE_LABELS[item.targetRole]}
                    </span>
                    <span className="rounded border border-violet-500/40 bg-violet-500/10 px-1.5 py-0.5 text-[10px] text-violet-300">
                      {STRICTNESS_LABELS[item.strictness]}
                    </span>
                  </div>
                  <p className="mt-1.5 font-mono text-xs text-slate-500">
                    {new Date(item.createdAt).toLocaleString('zh-CN')} · 进度 {item.currentTurn}/
                    {item.maxTurns} 轮 · {LLM_MODE_LABELS[item.llmMode]}
                  </p>
                </div>

                <div className="flex items-center gap-3 font-mono text-xs">
                  {item.overallScore !== undefined ? (
                    <div className="flex items-center gap-2">
                      <span className="text-lg font-semibold text-emerald-400">
                        {item.overallScore}
                      </span>
                      <span className="text-slate-500">/100</span>
                      {delta !== undefined && (
                        <span
                          className={`inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] ${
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
                    <span className="rounded border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-amber-300">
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

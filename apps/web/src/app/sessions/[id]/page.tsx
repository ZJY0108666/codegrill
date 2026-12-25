'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import type { ApiErrorPayload, InterviewSessionState } from '@codegrill/shared';
import { AlertCircle, ArrowLeft, History, Loader2, ShieldCheck, Terminal } from 'lucide-react';
import { DiagnosticReportView } from '../../../components/DiagnosticReportView';
import { InterviewWorkspace } from '../../../components/InterviewWorkspace';

const API_BASE_URL = (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001').replace(/\/$/, '');

export default function SessionPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const sessionId = params?.id ?? '';

  const [session, setSession] = useState<InterviewSessionState | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [errorMessage, setErrorMessage] = useState('');

  useEffect(() => {
    if (!sessionId) return;
    let active = true;

    async function load() {
      setStatus('loading');
      try {
        const response = await fetch(`${API_BASE_URL}/api/interviews/${encodeURIComponent(sessionId)}`);
        if (!response.ok) {
          const err = (await response.json().catch(() => null)) as ApiErrorPayload | null;
          if (!active) return;
          setErrorMessage(err?.message || `未能加载会话（HTTP ${response.status}）`);
          setStatus('error');
          return;
        }
        const data = (await response.json()) as InterviewSessionState;
        if (!active) return;
        setSession(data);
        setStatus('ready');
      } catch {
        if (!active) return;
        setErrorMessage(`无法连接到 API 服务（${API_BASE_URL}），请确认后端已启动。`);
        setStatus('error');
      }
    }

    void load();
    return () => {
      active = false;
    };
  }, [sessionId]);

  return (
    <main className="mx-auto max-w-6xl px-6 py-10">
      <header className="mb-8 flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-6">
        <div className="flex items-center gap-4">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 font-mono text-xs text-slate-400 transition hover:text-emerald-300"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            返回首页
          </Link>
          <span className="inline-flex items-center gap-1.5 text-lg font-semibold text-slate-50">
            <Terminal className="h-4 w-4 text-emerald-400" />
            CodeGrill
          </span>
        </div>

        <div className="flex items-center gap-4 font-mono text-xs text-slate-400">
          <Link
            href="/history"
            className="inline-flex items-center gap-1.5 rounded border border-slate-700 bg-slate-900 px-2.5 py-1 text-slate-300 transition hover:border-emerald-500/60"
          >
            <History className="h-3.5 w-3.5" />
            历史记录
          </Link>
          <span className="hidden items-center gap-1.5 sm:inline-flex">
            <ShieldCheck className="h-4 w-4 text-emerald-400" />
            纯静态只读解析
          </span>
        </div>
      </header>

      {status === 'loading' && (
        <div className="flex flex-col items-center justify-center rounded-lg border border-slate-800 bg-[#11161f] py-20 text-sm text-slate-400">
          <Loader2 className="mb-3 h-6 w-6 animate-spin text-emerald-400" />
          正在恢复模拟面试会话…
        </div>
      )}

      {status === 'error' && (
        <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-6 text-sm text-rose-200">
          <div className="flex items-center gap-2 font-medium">
            <AlertCircle className="h-4 w-4 text-rose-400" />
            <span>{errorMessage}</span>
          </div>
          <div className="mt-4 flex gap-3">
            <Link
              href="/"
              className="rounded bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-500"
            >
              重新发起面试
            </Link>
            <Link
              href="/history"
              className="rounded border border-slate-700 px-3 py-1.5 text-xs text-slate-200 hover:border-slate-500"
            >
              查看历史记录
            </Link>
          </div>
        </div>
      )}

      {status === 'ready' && session &&
        (session.status === 'COMPLETED' ? (
          <DiagnosticReportView session={session} onReset={() => router.push('/')} />
        ) : (
          <InterviewWorkspace
            apiBaseUrl={API_BASE_URL}
            session={session}
            onSessionUpdate={setSession}
            onReset={() => router.push('/')}
          />
        ))}
    </main>
  );
}

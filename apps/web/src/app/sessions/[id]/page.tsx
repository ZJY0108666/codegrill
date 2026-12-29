'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import type { ApiErrorPayload, InterviewSessionState } from '@codegrill/shared';
import { AlertCircle, ArrowLeft, Loader2, RotateCcw } from 'lucide-react';
import { DiagnosticReportView } from '../../../components/DiagnosticReportView';
import { InterviewWorkspace } from '../../../components/InterviewWorkspace';
import { formatApiError, formatNetworkError } from '../../../lib/error-messages';

const API_BASE_URL = (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001').replace(/\/$/, '');

export default function SessionPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const sessionId = params?.id ?? '';

  const [session, setSession] = useState<InterviewSessionState | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [errorMessage, setErrorMessage] = useState('');
  const [retryTick, setRetryTick] = useState(0);

  useEffect(() => {
    if (!sessionId) return;
    let active = true;

    async function load() {
      setStatus('loading');
      setErrorMessage('');
      try {
        const response = await fetch(`${API_BASE_URL}/api/interviews/${encodeURIComponent(sessionId)}`);
        if (!response.ok) {
          const err = (await response.json().catch(() => null)) as ApiErrorPayload | null;
          if (!active) return;
          setErrorMessage(formatApiError(err, response.status, '加载会话'));
          setStatus('error');
          return;
        }
        const data = (await response.json()) as InterviewSessionState;
        if (!active) return;
        setSession(data);
        setStatus('ready');
      } catch {
        if (!active) return;
        setErrorMessage(formatNetworkError('session'));
        setStatus('error');
      }
    }

    void load();
    return () => {
      active = false;
    };
  }, [sessionId, retryTick]);

  return (
    <main className="mx-auto max-w-6xl px-6 pb-20 pt-8">
      <div className="mb-6 print:hidden">
        <Link
          href="/history"
          className="inline-flex items-center gap-1.5 font-mono text-xs text-zinc-400 transition-colors duration-150 hover:text-zinc-100"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          返回历史记录
        </Link>
      </div>

      {status === 'loading' && (
        <div className="surface-card flex flex-col items-center justify-center rounded-xl py-20 text-sm text-zinc-400">
          <Loader2 className="mb-3 h-6 w-6 animate-spin text-zinc-400" />
          正在恢复模拟面试会话…
        </div>
      )}

      {status === 'error' && (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-6 text-sm text-red-200">
          <div className="flex items-center gap-2 font-medium">
            <AlertCircle className="h-4 w-4 text-red-400" />
            <span>{errorMessage}</span>
          </div>
          <div className="mt-4 flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => setRetryTick((prev) => prev + 1)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-100 px-4 py-2 text-xs font-medium text-zinc-950 transition-colors duration-150 hover:bg-white active:scale-[0.985]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              重试
            </button>
            <Link
              href="/"
              className="rounded-lg border border-white/[0.1] bg-white/[0.03] px-4 py-2 text-xs font-medium text-zinc-200 transition-colors duration-150 hover:bg-white/[0.07]"
            >
              重新发起面试
            </Link>
            <Link
              href="/history"
              className="rounded-lg border border-white/[0.1] bg-white/[0.03] px-4 py-2 text-xs font-medium text-zinc-200 transition-colors duration-150 hover:bg-white/[0.07]"
            >
              查看历史记录
            </Link>
          </div>
        </div>
      )}

      {status === 'ready' && session &&
        (session.status === 'COMPLETED' ? (
          <DiagnosticReportView
            session={session}
            apiBaseUrl={API_BASE_URL}
            onSessionUpdate={setSession}
            onReset={() => router.push('/')}
          />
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

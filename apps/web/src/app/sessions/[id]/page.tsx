'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import type { ApiErrorPayload, InterviewSessionState } from '@codegrill/shared';
import { AlertCircle, ArrowLeft, RotateCcw } from 'lucide-react';
import { DiagnosticReportView } from '../../../components/DiagnosticReportView';
import { InterviewWorkspace } from '../../../components/InterviewWorkspace';
import { WorkspaceSkeleton } from '../../../components/Skeletons';
import { API_BASE_URL } from '../../../lib/api-base';
import { getClientHeaders } from '../../../lib/client-id';
import { formatApiError, formatNetworkError } from '../../../lib/error-messages';

export default function SessionPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const sessionId = params?.id ?? '';

  const [session, setSession] = useState<InterviewSessionState | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [errorMessage, setErrorMessage] = useState('');
  const [errorStatus, setErrorStatus] = useState<number | null>(null);
  const [retryTick, setRetryTick] = useState(0);

  useEffect(() => {
    if (!sessionId) return;
    let active = true;

    async function load() {
      setStatus('loading');
      setErrorMessage('');
      setErrorStatus(null);
      try {
        const response = await fetch(
          `${API_BASE_URL}/api/interviews/${encodeURIComponent(sessionId)}`,
          { headers: getClientHeaders() },
        );
        if (!response.ok) {
          const err = (await response.json().catch(() => null)) as ApiErrorPayload | null;
          if (!active) return;
          setErrorStatus(response.status);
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

  const isWorkspaceActive = status === 'ready' && session && session.status !== 'COMPLETED';
  const isWorkspaceLoading = status === 'loading';

  return (
    <main
      className={
        isWorkspaceActive || isWorkspaceLoading
          ? 'mx-auto flex w-full max-w-7xl flex-col px-4 py-3 sm:px-6 lg:h-[calc(100dvh-6.5rem)] lg:overflow-hidden'
          : 'mx-auto max-w-6xl px-6 pb-20 pt-8'
      }
    >
      {!isWorkspaceActive && !isWorkspaceLoading && (
        <div className="mb-6 print:hidden">
          <Link
            href="/history"
            className="inline-flex items-center gap-1.5 font-mono text-xs text-zinc-400 transition-colors duration-150 hover:text-zinc-100"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            返回历史记录
          </Link>
        </div>
      )}

      {isWorkspaceLoading && <WorkspaceSkeleton />}

      {status === 'error' && (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-6 text-sm text-red-200">
          <div className="flex items-center gap-2 font-medium">
            <AlertCircle className="h-4 w-4 text-red-400" />
            <span>{errorMessage}</span>
          </div>
          <div className="mt-4 flex flex-wrap gap-3">
            {errorStatus !== 404 && errorStatus !== 403 && (
              <button
                type="button"
                onClick={() => setRetryTick((prev) => prev + 1)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-100 px-4 py-2 text-xs font-medium text-zinc-950 transition-colors duration-150 hover:bg-white active:scale-[0.985]"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                重试
              </button>
            )}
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

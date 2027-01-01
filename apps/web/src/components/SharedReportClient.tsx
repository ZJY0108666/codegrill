'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import type { ApiErrorPayload, SharedReportPayload } from '@codegrill/shared';
import { AlertCircle, ArrowRight, RotateCcw, ShieldCheck } from 'lucide-react';
import { API_BASE_URL } from '../lib/api-base';
import { formatApiError, formatNetworkError } from '../lib/error-messages';
import { DiagnosticReportView } from './DiagnosticReportView';
import { ReportSkeleton } from './Skeletons';

export function SharedReportClient({ shareId }: { shareId: string }) {
  const [payload, setPayload] = useState<SharedReportPayload | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [errorMessage, setErrorMessage] = useState('');
  const [errorStatus, setErrorStatus] = useState<number | null>(null);
  const [retryTick, setRetryTick] = useState(0);

  useEffect(() => {
    if (!shareId) return;
    let active = true;

    async function load() {
      setStatus('loading');
      setErrorMessage('');
      setErrorStatus(null);
      try {
        const res = await fetch(`${API_BASE_URL}/api/share/${encodeURIComponent(shareId)}`);
        if (!res.ok) {
          const err = (await res.json().catch(() => null)) as ApiErrorPayload | null;
          if (!active) return;
          setErrorStatus(res.status);
          setErrorMessage(formatApiError(err, res.status, '加载分享报告'));
          setStatus('error');
          return;
        }
        const data = (await res.json()) as SharedReportPayload;
        if (!active) return;
        setPayload(data);
        setStatus('ready');
      } catch {
        if (!active) return;
        setErrorMessage(formatNetworkError('share'));
        setStatus('error');
      }
    }

    void load();
    return () => {
      active = false;
    };
  }, [shareId, retryTick]);

  return (
    <main className="mx-auto max-w-6xl px-6 pb-20 pt-10">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <span className="inline-flex items-center gap-1.5 font-mono text-xs text-zinc-400">
          <ShieldCheck className="h-4 w-4 text-zinc-400" />
          已脱敏只读报告 · 不含原始 JD 与用户标识
        </span>
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-100 px-3.5 py-1.5 text-xs font-medium text-zinc-950 transition-colors duration-150 hover:bg-white active:scale-[0.98]"
        >
          我也要测我的仓库
          <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </div>

      {status === 'loading' && <ReportSkeleton />}

      {status === 'error' && (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-6 text-sm text-red-200">
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 text-red-400" />
            <span>{errorMessage}</span>
          </div>
          <div className="mt-4 flex flex-wrap gap-3">
            {errorStatus !== 404 && errorStatus !== 403 && (
              <button
                type="button"
                onClick={() => setRetryTick((prev) => prev + 1)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-100 px-4 py-2 text-xs font-medium text-zinc-950 transition-colors duration-150 hover:bg-white active:scale-[0.98]"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                重试
              </button>
            )}
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-white/[0.03] px-4 py-2 text-xs font-medium text-zinc-200 transition-colors duration-150 hover:bg-white/[0.07]"
            >
              返回首页发起模拟面试
            </Link>
          </div>
        </div>
      )}

      {status === 'ready' && payload && (
        <DiagnosticReportView session={payload} readOnly />
      )}
    </main>
  );
}

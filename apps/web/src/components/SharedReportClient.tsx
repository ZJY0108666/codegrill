'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import type { ApiErrorPayload, SharedReportPayload } from '@codegrill/shared';
import { AlertCircle, ArrowRight, Loader2, ShieldCheck } from 'lucide-react';
import { DiagnosticReportView } from './DiagnosticReportView';

const API_BASE_URL = (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001').replace(/\/$/, '');

export function SharedReportClient({ shareId }: { shareId: string }) {
  const [payload, setPayload] = useState<SharedReportPayload | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [errorMessage, setErrorMessage] = useState('');

  useEffect(() => {
    if (!shareId) return;
    let active = true;

    async function load() {
      setStatus('loading');
      try {
        const res = await fetch(`${API_BASE_URL}/api/share/${encodeURIComponent(shareId)}`);
        if (!res.ok) {
          const err = (await res.json().catch(() => null)) as ApiErrorPayload | null;
          if (!active) return;
          setErrorMessage(err?.message || `无法加载分享报告（HTTP ${res.status}）`);
          setStatus('error');
          return;
        }
        const data = (await res.json()) as SharedReportPayload;
        if (!active) return;
        setPayload(data);
        setStatus('ready');
      } catch {
        if (!active) return;
        setErrorMessage('无法连接到报告服务，请稍后重试。');
        setStatus('error');
      }
    }

    void load();
    return () => {
      active = false;
    };
  }, [shareId]);

  return (
    <main className="mx-auto max-w-6xl px-6 pb-20 pt-10">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <span className="inline-flex items-center gap-1.5 font-mono text-xs text-slate-400">
          <ShieldCheck className="h-4 w-4 text-emerald-400" />
          已脱敏只读报告 · 不含原始 JD 与用户标识
        </span>
        <Link
          href="/"
          className="group inline-flex items-center gap-2 rounded-full bg-emerald-500 py-1.5 pl-4 pr-1.5 text-xs font-semibold text-slate-950 shadow-[0_6px_18px_-6px_rgba(16,185,129,0.5)] transition-all duration-500 ease-[cubic-bezier(0.32,0.72,0,1)] hover:bg-emerald-400 active:scale-[0.98]"
        >
          我也要测我的仓库
          <span className="flex h-6 w-6 items-center justify-center rounded-full bg-slate-950/15 transition-transform duration-500 ease-[cubic-bezier(0.32,0.72,0,1)] group-hover:translate-x-0.5">
            <ArrowRight className="h-3.5 w-3.5" />
          </span>
        </Link>
      </div>

      {status === 'loading' && (
        <div className="surface-card flex items-center justify-center rounded-2xl py-20 text-sm text-slate-400">
          <Loader2 className="mr-2 h-5 w-5 animate-spin text-emerald-400" />
          加载分享报告中…
        </div>
      )}

      {status === 'error' && (
        <div className="rounded-2xl border border-rose-500/35 bg-rose-500/10 p-6 text-sm text-rose-200">
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 text-rose-400" />
            <span>{errorMessage}</span>
          </div>
          <Link
            href="/"
            className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 transition hover:bg-emerald-400 active:scale-[0.98]"
          >
            返回首页发起模拟面试
          </Link>
        </div>
      )}

      {status === 'ready' && payload && (
        <DiagnosticReportView session={payload} readOnly />
      )}
    </main>
  );
}

'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import type { ApiErrorPayload, SharedReportPayload } from '@codegrill/shared';
import { AlertCircle, ArrowRight, Loader2, ShieldCheck, Terminal } from 'lucide-react';
import { DiagnosticReportView } from '../../../components/DiagnosticReportView';

const API_BASE_URL = (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001').replace(/\/$/, '');

export default function SharedReportPage() {
  const params = useParams<{ id: string }>();
  const shareId = params?.id ?? '';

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
    <main className="mx-auto max-w-6xl px-6 py-10">
      <header className="mb-8 flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-6">
        <Link
          href="/"
          className="inline-flex items-center gap-2 text-lg font-semibold text-slate-50"
        >
          <Terminal className="h-4 w-4 text-emerald-400" />
          CodeGrill
        </Link>
        <div className="flex items-center gap-3 font-mono text-xs text-slate-400">
          <span className="hidden items-center gap-1.5 sm:inline-flex">
            <ShieldCheck className="h-4 w-4 text-emerald-400" />
            已脱敏 · 不含原始 JD 与用户标识
          </span>
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 rounded bg-emerald-600 px-3 py-1.5 font-sans text-xs font-medium text-white hover:bg-emerald-500"
          >
            我也要测我的仓库
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </header>

      {status === 'loading' && (
        <div className="flex items-center justify-center rounded-lg border border-slate-800 bg-[#11161f] py-20 text-sm text-slate-400">
          <Loader2 className="mr-2 h-5 w-5 animate-spin text-emerald-400" />
          加载分享报告中…
        </div>
      )}

      {status === 'error' && (
        <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-6 text-sm text-rose-200">
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 text-rose-400" />
            <span>{errorMessage}</span>
          </div>
          <Link
            href="/"
            className="mt-4 inline-flex items-center gap-1.5 rounded bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-500"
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

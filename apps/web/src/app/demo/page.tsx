import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRight, Sparkles } from 'lucide-react';
import { DiagnosticReportView } from '../../components/DiagnosticReportView';
import { DEMO_REPORT_SESSION } from '../../lib/demo-report';

export const metadata: Metadata = {
  title: 'CodeGrill 示例诊断报告 — vercel/swr',
  description: '1 秒预览 CodeGrill 的五维能力雷达图、代码证据盲区归因与中英文 STAR 简历改写输出。',
};

export default function DemoReportPage() {
  return (
    <main className="mx-auto max-w-6xl px-6 pb-20 pt-10">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <span className="inline-flex items-center gap-2 rounded-full border border-emerald-500/25 bg-emerald-500/10 px-3 py-1 font-mono text-[11px] text-emerald-300">
          <Sparkles className="h-3.5 w-3.5" />
          示例报告预览 · vercel/swr
        </span>
        <Link
          href="/"
          className="group inline-flex items-center gap-2 rounded-full bg-emerald-500 py-1.5 pl-4 pr-1.5 text-xs font-semibold text-slate-950 shadow-[0_6px_18px_-6px_rgba(16,185,129,0.5)] transition-all duration-500 ease-[cubic-bezier(0.32,0.72,0,1)] hover:bg-emerald-400 active:scale-[0.98]"
        >
          测试我的仓库
          <span className="flex h-6 w-6 items-center justify-center rounded-full bg-slate-950/15 transition-transform duration-500 ease-[cubic-bezier(0.32,0.72,0,1)] group-hover:translate-x-0.5">
            <ArrowRight className="h-3.5 w-3.5" />
          </span>
        </Link>
      </div>

      <DiagnosticReportView session={DEMO_REPORT_SESSION} readOnly />
    </main>
  );
}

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
        <span className="inline-flex items-center gap-2 rounded-md border border-white/[0.08] bg-white/[0.03] px-2.5 py-1 font-mono text-[11px] text-zinc-400">
          <Sparkles className="h-3.5 w-3.5" />
          示例报告预览 · vercel/swr
        </span>
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-100 px-3.5 py-1.5 text-xs font-medium text-zinc-950 transition-colors duration-150 hover:bg-white active:scale-[0.98]"
        >
          测试我的仓库
          <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </div>

      <DiagnosticReportView session={DEMO_REPORT_SESSION} readOnly badgeLabel="示例诊断报告" />
    </main>
  );
}

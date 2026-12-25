'use client';

import { useState } from 'react';
import type { InterviewSessionState } from '@codegrill/shared';
import { Check, Copy, Download, RotateCcw, ShieldAlert, Sparkles } from 'lucide-react';

interface DiagnosticReportViewProps {
  session: InterviewSessionState;
  onReset: () => void;
}

export function DiagnosticReportView({ session, onReset }: DiagnosticReportViewProps) {
  const report = session.report;
  const [copiedId, setCopiedId] = useState<string | null>(null);

  if (!report) return null;

  const copyText = async (text: string, id: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 2000);
    } catch {
      setCopiedId(null);
    }
  };

  const handleDownload = () => {
    const markdown = session.reportMarkdown ?? '';
    const blob = new window.Blob([markdown], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `codegrill-${session.owner}-${session.repo}.md`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-slate-800 bg-[#11161f] p-6">
        <div>
          <p className="font-mono text-xs text-emerald-400">
            已完成 6 轮代码拷打 · {session.owner}/{session.repo}@{session.commitSha.slice(0, 7)}
          </p>
          <h2 className="mt-1 text-2xl font-semibold text-slate-50">
            面试盲区诊断报告 ·{' '}
            <span className="font-mono text-emerald-400">{report.overallScore}</span>
            <span className="text-base font-normal text-slate-500"> / 100</span>
          </h2>
          <p className="mt-2 max-w-3xl text-sm leading-relaxed text-slate-300">{report.summary}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {session.reportMarkdown && (
            <>
              <button
                type="button"
                onClick={() => void copyText(session.reportMarkdown ?? '', 'full-md')}
                className="inline-flex items-center gap-1.5 rounded border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-200 transition hover:border-emerald-500/60"
              >
                {copiedId === 'full-md' ? (
                  <Check className="h-3.5 w-3.5 text-emerald-400" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                {copiedId === 'full-md' ? '已复制 Markdown' : '复制完整 Markdown'}
              </button>
              <button
                type="button"
                onClick={handleDownload}
                className="inline-flex items-center gap-1.5 rounded bg-emerald-600 px-3 py-2 text-xs font-medium text-white transition hover:bg-emerald-500"
              >
                <Download className="h-3.5 w-3.5" />
                下载 .md 报告
              </button>
            </>
          )}
          <button
            type="button"
            onClick={onReset}
            className="inline-flex items-center gap-1.5 rounded border border-slate-700 px-3 py-2 text-xs text-slate-300 transition hover:text-white"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            开始新一轮
          </button>
        </div>
      </div>

      <section className="rounded-lg border border-slate-800 bg-[#11161f] p-6">
        <h3 className="mb-3 text-base font-medium text-slate-100">亮点与优势</h3>
        <ul className="list-disc space-y-1.5 pl-5 text-sm text-slate-300">
          {report.strengths.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </section>

      <section className="space-y-3">
        <h3 className="flex items-center gap-2 text-base font-medium text-slate-100">
          <ShieldAlert className="h-4 w-4 text-amber-400" />
          面试盲区诊断（按代码证据归因）
        </h3>
        <div className="grid gap-4 md:grid-cols-2">
          {report.blindSpots.map((spot) => (
            <div
              key={`${spot.title}-${spot.evidence.filePath}`}
              className="rounded-lg border border-slate-800 bg-[#11161f] p-5"
            >
              <div className="mb-2 flex items-center justify-between gap-2">
                <h4 className="text-sm font-semibold text-slate-100">{spot.title}</h4>
                <span
                  className={`rounded border px-2 py-0.5 font-mono text-[11px] ${
                    spot.severity === 'high'
                      ? 'border-rose-500/40 bg-rose-500/10 text-rose-300'
                      : spot.severity === 'medium'
                        ? 'border-amber-500/40 bg-amber-500/10 text-amber-300'
                        : 'border-slate-600 bg-slate-800 text-slate-300'
                  }`}
                >
                  {spot.severity}
                </span>
              </div>
              <p className="mb-2 rounded border border-slate-800 bg-[#0b0e14] px-2.5 py-1.5 font-mono text-[11px] text-sky-300">
                {spot.evidence.filePath} · {spot.evidence.symbolName} [L{spot.evidence.startLine}-L
                {spot.evidence.endLine}]
              </p>
              <p className="text-xs leading-relaxed text-slate-300">{spot.analysis}</p>
              <p className="mt-2 text-xs leading-relaxed text-emerald-300/90">
                建议：{spot.suggestion}
              </p>
            </div>
          ))}
        </div>
      </section>

      <section className="space-y-3">
        <h3 className="flex items-center gap-2 text-base font-medium text-slate-100">
          <Sparkles className="h-4 w-4 text-emerald-400" />
          简历 STAR 改写建议（可直接粘贴）
        </h3>
        <div className="grid gap-4">
          {report.starRewrites.map((star, idx) => (
            <div
              key={star.title}
              className="rounded-lg border border-slate-800 bg-[#11161f] p-5"
            >
              <div className="mb-3 flex items-center justify-between gap-2">
                <h4 className="text-sm font-semibold text-slate-100">{star.title}</h4>
                <button
                  type="button"
                  onClick={() => void copyText(star.markdown, `star-${idx}`)}
                  className="inline-flex items-center gap-1 rounded border border-slate-700 px-2.5 py-1 font-mono text-[11px] text-slate-300 hover:border-emerald-500/60"
                >
                  {copiedId === `star-${idx}` ? (
                    <Check className="h-3 w-3 text-emerald-400" />
                  ) : (
                    <Copy className="h-3 w-3" />
                  )}
                  {copiedId === `star-${idx}` ? '已复制' : '复制 STAR'}
                </button>
              </div>
              <dl className="grid gap-2 text-xs text-slate-300 md:grid-cols-2">
                <div>
                  <dt className="font-mono text-slate-500">Situation</dt>
                  <dd className="mt-0.5 leading-relaxed">{star.situation}</dd>
                </div>
                <div>
                  <dt className="font-mono text-slate-500">Task</dt>
                  <dd className="mt-0.5 leading-relaxed">{star.task}</dd>
                </div>
                <div>
                  <dt className="font-mono text-slate-500">Action</dt>
                  <dd className="mt-0.5 leading-relaxed">{star.action}</dd>
                </div>
                <div>
                  <dt className="font-mono text-slate-500">Result</dt>
                  <dd className="mt-0.5 leading-relaxed">{star.result}</dd>
                </div>
              </dl>
              <pre className="mt-3 whitespace-pre-wrap rounded border border-slate-800 bg-[#0b0e14] p-3 font-mono text-xs text-emerald-200">
                {star.markdown}
              </pre>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

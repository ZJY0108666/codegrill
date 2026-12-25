'use client';

import { useState } from 'react';
import type { DiagnosticReport, SharedTurnSummary } from '@codegrill/shared';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  Flame,
  Gauge,
  MessageSquareText,
  Printer,
  RotateCcw,
  Share2,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import { SEVERITY_LABELS } from '../lib/labels';

export interface ReportViewData {
  id: string;
  owner: string;
  repo: string;
  commitSha: string;
  maxTurns: number;
  report?: DiagnosticReport;
  reportMarkdown?: string;
  turns: Array<
    SharedTurnSummary & {
      userAnswer?: string;
    }
  >;
}

interface DiagnosticReportViewProps {
  session: ReportViewData;
  onReset?: () => void;
  readOnly?: boolean;
}

const DIMENSION_LABELS: Array<{ key: keyof NonNullable<DiagnosticReport['dimensions']>; label: string }> = [
  { key: 'codeDepth', label: '代码理解深度' },
  { key: 'edgeAndFault', label: '边界与容错' },
  { key: 'concurrencyPerf', label: '并发与性能' },
  { key: 'architecture', label: '架构权衡表达' },
  { key: 'jdAlignment', label: 'JD 匹配度' },
];

const RADAR_RINGS = [0.33, 0.66, 1];

function FiveDimRadarChart({
  dimensions,
}: {
  dimensions: NonNullable<DiagnosticReport['dimensions']>;
}) {
  const cx = 130;
  const cy = 112;
  const maxR = 72;
  const labelR = 92;

  const angleAt = (idx: number) => -Math.PI / 2 + (idx * 2 * Math.PI) / 5;
  const pointAt = (idx: number, radius: number) => {
    const a = angleAt(idx);
    return {
      x: cx + Math.cos(a) * radius,
      y: cy + Math.sin(a) * radius,
    };
  };

  const ringPoints = (ratio: number) =>
    DIMENSION_LABELS.map((_, idx) => {
      const p = pointAt(idx, maxR * ratio);
      return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
    }).join(' ');

  const dataCoords = DIMENSION_LABELS.map((dim, idx) => {
    const val = Math.max(0, Math.min(100, dimensions[dim.key] ?? 0));
    return pointAt(idx, (val / 100) * maxR);
  });

  const dataPolygon = dataCoords.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');

  return (
    <svg
      viewBox="0 0 260 220"
      className="mx-auto w-full max-w-[300px]"
      role="img"
      aria-label="五维能力评分雷达图"
    >
      {RADAR_RINGS.map((ratio) => (
        <polygon
          key={ratio}
          points={ringPoints(ratio)}
          fill="none"
          stroke="rgba(148, 163, 184, 0.25)"
          strokeWidth={1}
        />
      ))}

      {DIMENSION_LABELS.map((dim, idx) => {
        const edge = pointAt(idx, maxR);
        return (
          <line
            key={`axis-${dim.key}`}
            x1={cx}
            y1={cy}
            x2={edge.x}
            y2={edge.y}
            stroke="rgba(148, 163, 184, 0.2)"
            strokeWidth={1}
          />
        );
      })}

      <polygon
        points={dataPolygon}
        fill="rgba(16, 185, 129, 0.22)"
        stroke="#34d399"
        strokeWidth={2}
      />

      {dataCoords.map((pt, idx) => (
        <circle
          key={`dot-${DIMENSION_LABELS[idx]?.key ?? idx}`}
          cx={pt.x}
          cy={pt.y}
          r={3.5}
          fill="#34d399"
          stroke="#0b0e14"
          strokeWidth={1.5}
        />
      ))}

      {DIMENSION_LABELS.map((dim, idx) => {
        const pos = pointAt(idx, labelR);
        const anchor =
          Math.abs(pos.x - cx) < 10 ? 'middle' : pos.x < cx ? 'end' : 'start';
        return (
          <text
            key={`label-${dim.key}`}
            x={pos.x}
            y={pos.y}
            textAnchor={anchor}
            dominantBaseline="middle"
            className="fill-slate-300 text-[10px]"
          >
            {dim.label}
          </text>
        );
      })}
    </svg>
  );
}

export function DiagnosticReportView({
  session,
  onReset,
  readOnly = false,
}: DiagnosticReportViewProps) {
  const report = session.report;
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [starLang, setStarLang] = useState<'zh' | 'en'>('zh');
  const [openTurns, setOpenTurns] = useState<Record<number, boolean>>({});

  if (!report) return null;

  const hasEnglishStars = Boolean(
    report.englishStarRewrites && report.englishStarRewrites.length > 0,
  );
  const activeStars =
    starLang === 'en' && report.englishStarRewrites && report.englishStarRewrites.length > 0
      ? report.englishStarRewrites
      : report.starRewrites;

  const copyText = async (text: string, id: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 2000);
    } catch {
      setCopiedId(null);
    }
  };

  const handleShare = () => {
    if (typeof window === 'undefined') return;
    const shareUrl = `${window.location.origin}/share/${session.id}`;
    void copyText(shareUrl, 'share-url');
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
      <div className="surface-card report-card flex flex-wrap items-center justify-between gap-4 rounded-2xl p-6 sm:p-7">
        <div>
          <p className="font-mono text-xs text-emerald-400">
            已完成 {session.maxTurns} 轮代码拷打 · {session.owner}/{session.repo}@
            {session.commitSha.slice(0, 7)}
            {readOnly ? ' · 只读分享报告' : ''}
          </p>
          <h2 className="mt-1.5 text-2xl font-semibold tracking-tight text-white">
            面试盲区诊断报告 ·{' '}
            <span className="tabular-nums-text font-mono text-emerald-400">
              {report.overallScore}
            </span>
            <span className="text-base font-normal text-slate-500"> / 100</span>
          </h2>
          <p className="mt-2 max-w-3xl text-sm leading-relaxed text-slate-300">{report.summary}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2 print:hidden">
          {!readOnly && (
            <button
              type="button"
              onClick={handleShare}
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3.5 py-2 text-xs font-medium text-emerald-200 transition hover:bg-emerald-500/20 active:scale-[0.985]"
            >
              {copiedId === 'share-url' ? (
                <Check className="h-3.5 w-3.5 text-emerald-400" />
              ) : (
                <Share2 className="h-3.5 w-3.5" />
              )}
              {copiedId === 'share-url' ? '已复制分享链接' : '复制只读分享链接'}
            </button>
          )}
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/[0.1] bg-white/[0.04] px-3.5 py-2 text-xs text-slate-200 transition hover:bg-white/[0.08] active:scale-[0.985]"
          >
            <Printer className="h-3.5 w-3.5" />
            打印 / 导出 PDF
          </button>
          {session.reportMarkdown && (
            <>
              <button
                type="button"
                onClick={() => void copyText(session.reportMarkdown ?? '', 'full-md')}
                className="inline-flex items-center gap-1.5 rounded-xl border border-white/[0.1] bg-white/[0.04] px-3.5 py-2 text-xs text-slate-200 transition hover:bg-white/[0.08] active:scale-[0.985]"
              >
                {copiedId === 'full-md' ? (
                  <Check className="h-3.5 w-3.5 text-emerald-400" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                {copiedId === 'full-md' ? '已复制 Markdown' : '复制 Markdown'}
              </button>
              <button
                type="button"
                onClick={handleDownload}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-slate-950 shadow-[0_6px_18px_-6px_rgba(16,185,129,0.5)] transition hover:bg-emerald-400 active:scale-[0.985]"
              >
                <Download className="h-3.5 w-3.5" />
                下载 .md
              </button>
            </>
          )}
          {onReset && !readOnly && (
            <button
              type="button"
              onClick={onReset}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/[0.1] bg-white/[0.03] px-3.5 py-2 text-xs text-slate-300 transition hover:bg-white/[0.08] hover:text-white active:scale-[0.985]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              开始新一轮
            </button>
          )}
        </div>
      </div>

      {report.dimensions && (
        <section className="surface-card report-card rounded-2xl p-6 sm:p-7">
          <h3 className="mb-4 flex items-center gap-2 text-base font-medium text-slate-100">
            <Gauge className="h-4 w-4 text-emerald-400" />
            五维能力评分
          </h3>
          <div className="grid items-center gap-6 md:grid-cols-2">
            <FiveDimRadarChart dimensions={report.dimensions} />
            <div className="space-y-4">
              {DIMENSION_LABELS.map((dim) => {
                const value = report.dimensions?.[dim.key] ?? 0;
                const barColor =
                  value >= 80 ? 'bg-emerald-500' : value >= 65 ? 'bg-sky-500' : 'bg-amber-500';
                return (
                  <div key={dim.key} className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-300">{dim.label}</span>
                      <span className="font-mono text-slate-100">{value} / 100</span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-slate-800">
                      <div
                        className={`h-full rounded-full transition-all ${barColor}`}
                        style={{ width: `${Math.max(4, Math.min(100, value))}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      )}

      <section className="surface-card report-card rounded-2xl p-6 sm:p-7">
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
              className="surface-card report-card rounded-2xl p-5"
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
                  {SEVERITY_LABELS[spot.severity]}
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
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 text-base font-medium text-slate-100">
            <Sparkles className="h-4 w-4 text-emerald-400" />
            简历 STAR 改写建议（可直接粘贴）
          </h3>
          {hasEnglishStars && (
            <div className="inline-flex rounded border border-slate-700 bg-[#0b0e14] p-0.5 font-mono text-xs print:hidden">
              <button
                type="button"
                onClick={() => setStarLang('zh')}
                className={`rounded px-2.5 py-1 transition ${
                  starLang === 'zh'
                    ? 'bg-emerald-600 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                中文
              </button>
              <button
                type="button"
                onClick={() => setStarLang('en')}
                className={`rounded px-2.5 py-1 transition ${
                  starLang === 'en'
                    ? 'bg-emerald-600 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                English
              </button>
            </div>
          )}
        </div>

        <div className="grid gap-4">
          {activeStars.map((star, idx) => (
            <div
              key={`${starLang}-${star.title}`}
              className="surface-card report-card rounded-2xl p-5"
            >
              <div className="mb-3 flex items-center justify-between gap-2">
                <h4 className="text-sm font-semibold text-slate-100">{star.title}</h4>
                <button
                  type="button"
                  onClick={() => void copyText(star.markdown, `star-${starLang}-${idx}`)}
                  className="inline-flex items-center gap-1 rounded border border-slate-700 px-2.5 py-1 font-mono text-[11px] text-slate-300 hover:border-emerald-500/60 print:hidden"
                >
                  {copiedId === `star-${starLang}-${idx}` ? (
                    <Check className="h-3 w-3 text-emerald-400" />
                  ) : (
                    <Copy className="h-3 w-3" />
                  )}
                  {copiedId === `star-${starLang}-${idx}` ? '已复制' : '复制 STAR'}
                </button>
              </div>
              <dl className="grid gap-2 text-xs text-slate-300 md:grid-cols-2">
                <div>
                  <dt className="font-mono text-slate-500">
                    {starLang === 'zh' ? '情境 (S)' : 'Situation'}
                  </dt>
                  <dd className="mt-0.5 leading-relaxed">{star.situation}</dd>
                </div>
                <div>
                  <dt className="font-mono text-slate-500">
                    {starLang === 'zh' ? '任务 (T)' : 'Task'}
                  </dt>
                  <dd className="mt-0.5 leading-relaxed">{star.task}</dd>
                </div>
                <div>
                  <dt className="font-mono text-slate-500">
                    {starLang === 'zh' ? '行动 (A)' : 'Action'}
                  </dt>
                  <dd className="mt-0.5 leading-relaxed">{star.action}</dd>
                </div>
                <div>
                  <dt className="font-mono text-slate-500">
                    {starLang === 'zh' ? '结果 (R)' : 'Result'}
                  </dt>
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

      {session.turns.length > 0 && (
        <section className="space-y-3">
          <h3 className="flex items-center gap-2 text-base font-medium text-slate-100">
            <MessageSquareText className="h-4 w-4 text-sky-400" />
            逐轮复盘对照
          </h3>
          <div className="space-y-2.5">
            {session.turns.map((turn) => {
              const isOpen = Boolean(openTurns[turn.turnIndex]);
              return (
                <div
                  key={turn.turnIndex}
                  className="surface-card rounded-2xl px-4 py-3"
                >
                  <button
                    type="button"
                    onClick={() =>
                      setOpenTurns((prev) => ({ ...prev, [turn.turnIndex]: !prev[turn.turnIndex] }))
                    }
                    className="flex w-full flex-wrap items-center justify-between gap-2 text-left"
                  >
                    <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
                      {isOpen ? (
                        <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
                      ) : (
                        <ChevronRight className="h-3.5 w-3.5 text-slate-400" />
                      )}
                      <span className="text-emerald-400">第 {turn.turnIndex} 轮</span>
                      {turn.isFollowUp && (
                        <span className="inline-flex items-center gap-1 rounded border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 text-[10px] text-amber-300">
                          <Flame className="h-2.5 w-2.5" />
                          深挖
                        </span>
                      )}
                      <span className="text-slate-400">
                        {turn.evidence.filePath}:L{turn.evidence.startLine}-L{turn.evidence.endLine}
                      </span>
                    </div>
                    {turn.evaluation && (
                      <span className="font-mono text-xs text-slate-200">
                        {turn.evaluation.depthScore} / 5
                      </span>
                    )}
                  </button>

                  {isOpen && (
                    <div className="mt-3 space-y-2 border-t border-slate-800 pt-3 text-xs leading-relaxed text-slate-300">
                      <p>
                        <span className="font-mono text-slate-500">追问：</span>
                        {turn.question}
                      </p>
                      {turn.userAnswer && (
                        <p>
                          <span className="font-mono text-slate-500">我的回答：</span>
                          {turn.userAnswer}
                        </p>
                      )}
                      {turn.evaluation && (
                        <>
                          <p className="text-amber-200/90">
                            <span className="font-mono text-amber-400">漏点：</span>
                            {turn.evaluation.gapSummary}
                          </p>
                          <p className="text-emerald-200/90">
                            <span className="font-mono text-emerald-400">参考高分思路：</span>
                            {turn.evaluation.referenceAnswerHint}
                          </p>
                        </>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}

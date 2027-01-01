'use client';

import { useEffect, useRef, useState } from 'react';
import type {
  CompanyStyle,
  DiagnosticReport,
  HiringVerdict,
  HotspotCoverageStatus,
  InterviewSessionState,
  RetryTurnPracticeResponse,
  Seniority,
  SharedTurnSummary,
  TurnPracticeAttempt,
} from '@codegrill/shared';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  Copy,
  Crosshair,
  Download,
  Eye,
  EyeOff,
  FileText,
  Flame,
  Gauge,
  Loader2,
  Lock,
  MessageSquareText,
  MoreHorizontal,
  Printer,
  RotateCcw,
  Send,
  Share2,
  ShieldAlert,
  Sparkles,
  Target,
  TrendingUp,
} from 'lucide-react';
import { getClientHeaders } from '../lib/client-id';
import {
  COMPANY_STYLE_LABELS,
  COMPANY_STYLE_LABELS_EN,
  DIMENSION_LABELS_EN,
  HIRING_VERDICT_LABELS,
  HIRING_VERDICT_LABELS_EN,
  HOTSPOT_STATUS_LABELS,
  HOTSPOT_STATUS_LABELS_EN,
  SENIORITY_LABELS,
  SENIORITY_LABELS_EN,
  SEVERITY_LABELS,
  SEVERITY_LABELS_EN,
} from '../lib/labels';
import { formatTurnDuration } from '../lib/turn-timer';
import {
  applyMetricsToReportMarkdown,
  applyStarMetrics,
  joinAllStarsPlainText,
  splitStarSegments,
  toPlainResumeText,
} from '../lib/star-format';

export interface ReportViewData {
  id: string;
  owner: string;
  repo: string;
  commitSha: string;
  maxTurns: number;
  companyStyle?: CompanyStyle;
  seniority?: Seniority;
  isPrivateRepo?: boolean;
  report?: DiagnosticReport;
  reportMarkdown?: string;
  turns: Array<
    SharedTurnSummary & {
      durationSec?: number;
      userAnswer?: string;
      practiceAttempts?: TurnPracticeAttempt[];
    }
  >;
}

interface DiagnosticReportViewProps {
  session: ReportViewData;
  apiBaseUrl?: string;
  onSessionUpdate?: (next: InterviewSessionState) => void;
  onReset?: () => void;
  readOnly?: boolean;
  badgeLabel?: string;
}

type DimKey = keyof NonNullable<DiagnosticReport['dimensions']>;

const DIMENSION_LABELS: Array<{ key: DimKey; label: string }> = [
  { key: 'codeDepth', label: '代码理解深度' },
  { key: 'edgeAndFault', label: '边界与容错' },
  { key: 'concurrencyPerf', label: '并发与性能' },
  { key: 'architecture', label: '架构权衡表达' },
  { key: 'jdAlignment', label: 'JD 匹配度' },
];

const GRADE_STYLES: Record<'S' | 'A' | 'B' | 'C' | 'D', string> = {
  S: 'border-emerald-400/60 bg-emerald-500/20 text-emerald-200',
  A: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300',
  B: 'border-sky-500/40 bg-sky-500/10 text-sky-300',
  C: 'border-amber-500/40 bg-amber-500/10 text-amber-300',
  D: 'border-rose-500/40 bg-rose-500/10 text-rose-300',
};

const VERDICT_STYLES: Record<HiringVerdict, string> = {
  strong_hire: 'border-emerald-400/50 bg-emerald-500/15 text-emerald-200',
  hire: 'border-sky-400/45 bg-sky-500/15 text-sky-200',
  borderline: 'border-amber-500/45 bg-amber-500/15 text-amber-200',
  no_hire: 'border-rose-500/45 bg-rose-500/15 text-rose-200',
};

const HOTSPOT_STATUS_STYLES: Record<HotspotCoverageStatus, string> = {
  mastered: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300',
  partial: 'border-amber-500/40 bg-amber-500/10 text-amber-300',
  missed: 'border-rose-500/40 bg-rose-500/10 text-rose-300',
};

const RADAR_RINGS = [0.33, 0.66, 1];

function FiveDimRadarChart({
  dimensions,
  activeDim,
  onSelectDim,
  isEn = false,
}: {
  dimensions: NonNullable<DiagnosticReport['dimensions']>;
  activeDim: DimKey;
  onSelectDim: (key: DimKey) => void;
  isEn?: boolean;
}) {
  const cx = isEn ? 230 : 160;
  const cy = 116;
  const maxR = 70;
  const labelR = 88;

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
      viewBox={isEn ? '0 0 460 236' : '0 0 320 232'}
      className={
        isEn
          ? 'radar-svg mx-auto w-full max-w-[440px]'
          : 'radar-svg mx-auto w-full max-w-[340px]'
      }
      role="img"
      aria-label={
        isEn
          ? '5-dimension capability radar chart (click to inspect details)'
          : '五维能力评分雷达图（点击切换维度详情）'
      }
    >
      {RADAR_RINGS.map((ratio) => (
        <polygon
          key={ratio}
          points={ringPoints(ratio)}
          fill="none"
          stroke="rgba(148, 163, 184, 0.2)"
          strokeWidth={1}
          className="radar-ring"
        />
      ))}

      {DIMENSION_LABELS.map((dim, idx) => {
        const edge = pointAt(idx, maxR);
        const isActive = dim.key === activeDim;
        return (
          <line
            key={`axis-${dim.key}`}
            x1={cx}
            y1={cy}
            x2={edge.x}
            y2={edge.y}
            stroke={isActive ? 'rgba(52, 211, 153, 0.55)' : 'rgba(148, 163, 184, 0.18)'}
            strokeWidth={isActive ? 1.5 : 1}
            className="radar-axis"
          />
        );
      })}

      <polygon
        points={dataPolygon}
        fill="rgba(16, 185, 129, 0.2)"
        stroke="#34d399"
        strokeWidth={2}
        className="radar-polygon"
      />

      {dataCoords.map((pt, idx) => {
        const dimKey = DIMENSION_LABELS[idx]?.key ?? 'codeDepth';
        const isActive = dimKey === activeDim;
        return (
          <circle
            key={`dot-${dimKey}`}
            cx={pt.x}
            cy={pt.y}
            r={isActive ? 5.5 : 3.5}
            fill={isActive ? '#6ee7b7' : '#34d399'}
            stroke="#0b0e14"
            strokeWidth={1.75}
            className="radar-dot cursor-pointer transition-all duration-150"
            onClick={() => onSelectDim(dimKey)}
            onMouseEnter={() => onSelectDim(dimKey)}
          />
        );
      })}

      {DIMENSION_LABELS.map((dim, idx) => {
        const pos = pointAt(idx, labelR);
        const anchor =
          Math.abs(pos.x - cx) < 10 ? 'middle' : pos.x < cx ? 'end' : 'start';
        const isActive = dim.key === activeDim;
        return (
          <text
            key={`label-${dim.key}`}
            x={pos.x}
            y={pos.y}
            textAnchor={anchor}
            dominantBaseline="middle"
            className={`radar-label cursor-pointer text-[10px] transition-colors ${
              isActive ? 'fill-emerald-300 font-semibold' : 'fill-slate-400 hover:fill-slate-200'
            }`}
            onClick={() => onSelectDim(dim.key)}
            onMouseEnter={() => onSelectDim(dim.key)}
          >
            {isEn ? DIMENSION_LABELS_EN[dim.key] : dim.label}
          </text>
        );
      })}
    </svg>
  );
}

export function DiagnosticReportView({
  session,
  apiBaseUrl,
  onSessionUpdate,
  onReset,
  readOnly = false,
  badgeLabel,
}: DiagnosticReportViewProps) {
  const report = session.report;
  const lowestDim: DimKey = (() => {
    if (!report?.dimensions) return 'edgeAndFault';
    let minKey: DimKey = 'codeDepth';
    let minVal = Infinity;
    for (const d of DIMENSION_LABELS) {
      const v = report.dimensions[d.key] ?? 100;
      if (v < minVal) {
        minVal = v;
        minKey = d.key;
      }
    }
    return minKey;
  })();

  const weakestTurnIndex: number | null = (() => {
    let minScore = Infinity;
    let minTurn: number | null = null;
    for (const turn of session.turns) {
      if (!turn.evaluation) continue;
      const score = turn.evaluation.rubric?.totalScore ?? turn.evaluation.depthScore * 20;
      if (score < minScore) {
        minScore = score;
        minTurn = turn.turnIndex;
      }
    }
    return minTurn;
  })();

  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copyError, setCopyError] = useState<string | null>(null);
  const [starLang, setStarLang] = useState<'zh' | 'en'>(
    session.companyStyle === 'faang_en' ? 'en' : 'zh',
  );
  const [expandedAttemptsTurn, setExpandedAttemptsTurn] = useState<Record<number, boolean>>({});
  const [starMetricValues, setStarMetricValues] = useState<Record<string, Record<number, string>>>(
    {},
  );
  const [editingPlaceholder, setEditingPlaceholder] = useState<{
    starKey: string;
    index: number;
    scope: 'summary' | 'result';
  } | null>(null);
  const [openTurns, setOpenTurns] = useState<Record<number, boolean>>(() => {
    const initial: Record<number, boolean> = {};
    for (const turn of session.turns) {
      if (turn.evaluation && turn.evaluation.depthScore <= 3) {
        initial[turn.turnIndex] = true;
      }
    }
    if (Object.keys(initial).length === 0 && weakestTurnIndex !== null) {
      initial[weakestTurnIndex] = true;
    }
    return initial;
  });
  const [hideReferenceHint, setHideReferenceHint] = useState<Record<number, boolean>>({});
  const [activeDim, setActiveDim] = useState<DimKey>(lowestDim);
  const [retryOpenTurn, setRetryOpenTurn] = useState<number | null>(null);
  const [retryDrafts, setRetryDrafts] = useState<Record<number, string>>({});
  const [retryLoadingTurn, setRetryLoadingTurn] = useState<number | null>(null);
  const [retryError, setRetryError] = useState<Record<number, string>>({});
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!moreMenuOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(event.target as Node)) {
        setMoreMenuOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMoreMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [moreMenuOpen]);

  const submitRetryPractice = async (turnIndex: number) => {
    if (!apiBaseUrl || retryLoadingTurn !== null) return;
    const draft = (retryDrafts[turnIndex] ?? '').trim();
    if (draft.length < 5) {
      setRetryError((prev) => ({ ...prev, [turnIndex]: '强化回答至少需要 5 个字符。' }));
      return;
    }

    setRetryError((prev) => ({ ...prev, [turnIndex]: '' }));
    setRetryLoadingTurn(turnIndex);
    try {
      const res = await fetch(
        `${apiBaseUrl}/api/interviews/${encodeURIComponent(session.id)}/turns/${turnIndex}/retry`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...getClientHeaders() },
          body: JSON.stringify({ answer: draft }),
        },
      );
      if (!res.ok) {
        const err = (await res.json().catch(() => null)) as { message?: string } | null;
        setRetryError((prev) => ({
          ...prev,
          [turnIndex]: err?.message || `重评失败（HTTP ${res.status}）。`,
        }));
        return;
      }
      const data = (await res.json()) as RetryTurnPracticeResponse;
      setRetryDrafts((prev) => ({ ...prev, [turnIndex]: '' }));
      onSessionUpdate?.(data.session);
    } catch {
      setRetryError((prev) => ({
        ...prev,
        [turnIndex]: '网络异常，重答提交失败，请稍后重试。',
      }));
    } finally {
      setRetryLoadingTurn(null);
    }
  };

  if (!report) return null;

  const isEn = session.companyStyle === 'faang_en';
  const benchmark = report.seniorityBenchmark;
  const hotspotCoverage = report.hotspotCoverage ?? [];
  const masteredCount = hotspotCoverage.filter((item) => item.status === 'mastered').length;
  const partialCount = hotspotCoverage.filter((item) => item.status === 'partial').length;
  const missedCount = hotspotCoverage.filter((item) => item.status === 'missed').length;

  const hasEnglishStars = Boolean(
    report.englishStarRewrites && report.englishStarRewrites.length > 0,
  );
  const activeStars =
    starLang === 'en' && report.englishStarRewrites && report.englishStarRewrites.length > 0
      ? report.englishStarRewrites
      : report.starRewrites;

  const copyText = async (text: string, id: string) => {
    setCopyError(null);
    let copied = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        copied = true;
      }
    } catch {
      copied = false;
    }

    if (!copied && typeof document !== 'undefined') {
      try {
        const helper = document.createElement('textarea');
        helper.value = text;
        helper.setAttribute('readonly', 'true');
        helper.style.position = 'fixed';
        helper.style.opacity = '0';
        document.body.appendChild(helper);
        helper.select();
        copied = document.execCommand('copy');
        document.body.removeChild(helper);
      } catch {
        copied = false;
      }
    }

    if (copied) {
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 2000);
    } else {
      setCopiedId(null);
      setCopyError('浏览器未允许自动复制，请手动选中文本复制或使用「下载 .md」。');
    }
  };

  const handleShare = () => {
    if (typeof window === 'undefined') return;
    const shareUrl = `${window.location.origin}/share/${session.id}`;
    void copyText(shareUrl, 'share-url');
  };

  const getMergedMarkdown = () => {
    let md = session.reportMarkdown ?? '';
    md = applyMetricsToReportMarkdown(md, report.starRewrites, (i) => starMetricValues[`zh-${i}`]);
    if (report.englishStarRewrites?.length) {
      md = applyMetricsToReportMarkdown(
        md,
        report.englishStarRewrites,
        (i) => starMetricValues[`en-${i}`],
      );
    }
    return md;
  };

  const handleCopyResumeScript = () => {
    const lines: string[] = [
      `## ${session.owner}/${session.repo} 面试项目话术卡（CodeGrill）`,
      `- 综合自评：${report.overallScore}/100`,
      '',
      starLang === 'en' ? '### Highlights & STAR Bullets (English)' : '### 核心亮点 & STAR 表达',
      ...activeStars.map(
        (s, idx) =>
          `• ${toPlainResumeText(s.markdown, starMetricValues[`${starLang}-${idx}`])}`,
      ),
      '',
      '### 高频必考追问预警',
      ...report.blindSpots
        .slice(0, 3)
        .map((b) => `- **${b.title}**（\`${b.evidence.filePath}\`）：${b.suggestion}`),
    ];
    void copyText(lines.join('\n'), 'resume-script');
  };

  const handleDownload = () => {
    const markdown = getMergedMarkdown();
    const blob = new window.Blob([markdown], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `codegrill-${session.owner}-${session.repo}.md`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const answeredCount = session.turns.filter((t) => Boolean(t.userAnswer?.trim())).length;
  const displayRoundsLabel =
    answeredCount > 0 && answeredCount < session.maxTurns
      ? `已完成 ${answeredCount} / ${session.maxTurns} 轮作答（提前交卷）`
      : `已完成 ${session.maxTurns} 轮代码拷打`;

  const handleJumpToWeakestTurn = () => {
    if (weakestTurnIndex === null) return;
    setOpenTurns((prev) => ({ ...prev, [weakestTurnIndex]: true }));
    setRetryOpenTurn(weakestTurnIndex);
    window.setTimeout(() => {
      document
        .getElementById(`turn-review-${weakestTurnIndex}`)
        ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 50);
  };

  const hasMoreMenuItems = Boolean(
    session.reportMarkdown || (onReset && !readOnly),
  );
  const printSecondaryStars = hasEnglishStars
    ? starLang === 'zh'
      ? report.englishStarRewrites ?? []
      : report.starRewrites
    : [];
  const printSecondaryStarLang: 'zh' | 'en' = starLang === 'zh' ? 'en' : 'zh';

  return (
    <div className="report-print-root space-y-6">
      <div className="hidden items-center justify-between border-b border-zinc-300 pb-2 font-mono text-[11px] text-zinc-500 print:flex">
        <span>CodeGrill 代码模拟面试诊断报告</span>
        <span>
          {session.owner}/{session.repo}@{session.commitSha.slice(0, 7)}
        </span>
      </div>

      <section className="surface-card report-card flex flex-wrap items-start justify-between gap-4 rounded-xl p-5 sm:p-7">
        <div className="min-w-0 flex-1">
          <p className="break-words font-mono text-xs text-zinc-400">
            {displayRoundsLabel} · {session.owner}/{session.repo}@
            {session.commitSha.slice(0, 7)}
            {session.isPrivateRepo
              ? ' · 私有仓库 · 报告仅本地可见'
              : badgeLabel
                ? ` · ${badgeLabel}`
                : readOnly
                  ? ' · 只读分享报告'
                  : ''}
          </p>
          {session.isPrivateRepo && (
            <span className="mt-2 inline-flex items-center gap-1.5 rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 font-mono text-[11px] text-amber-200 print:hidden">
              <Lock className="h-3 w-3" />
              私有仓库报告仅本地可见，已禁用公开分享链接
            </span>
          )}
          <h2 className="mt-1.5 break-words text-2xl font-semibold tracking-tight text-zinc-50">
            面试盲区诊断报告 ·{' '}
            <span className="tabular-nums-text font-mono text-emerald-400">
              {report.overallScore}
            </span>
            <span className="text-base font-normal text-zinc-500"> / 100</span>
          </h2>
          <p className="mt-2 max-w-3xl break-words text-sm leading-relaxed text-zinc-300">
            {report.summary}
          </p>
          {!readOnly && apiBaseUrl && weakestTurnIndex !== null && (
            <button
              type="button"
              onClick={handleJumpToWeakestTurn}
              className="mt-3 inline-flex items-center gap-1.5 rounded-md border border-amber-500/35 bg-amber-500/10 px-2.5 py-1 font-mono text-[11px] font-medium text-amber-200 transition-colors duration-150 hover:bg-amber-500/20 print:hidden"
            >
              <Crosshair className="h-3.5 w-3.5" />
              重练最弱第 {weakestTurnIndex} 轮
            </button>
          )}
        </div>

        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:shrink-0 print:hidden">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-100 px-3.5 py-2 text-xs font-medium text-zinc-950 transition-colors duration-150 hover:bg-white active:scale-[0.98]"
          >
            <Printer className="h-3.5 w-3.5" />
            打印 / 导出 PDF
          </button>
          <button
            type="button"
            onClick={handleCopyResumeScript}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-white/[0.03] px-3 py-2 text-xs font-medium text-zinc-200 transition-colors duration-150 hover:bg-white/[0.07] active:scale-[0.98]"
          >
            {copiedId === 'resume-script' ? (
              <Check className="h-3.5 w-3.5 text-emerald-400" />
            ) : (
              <FileText className="h-3.5 w-3.5" />
            )}
            {copiedId === 'resume-script' ? '已复制话术' : '复制简历话术'}
          </button>
          {!readOnly && !session.isPrivateRepo ? (
            <button
              type="button"
              onClick={handleShare}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-white/[0.03] px-3 py-2 text-xs font-medium text-zinc-200 transition-colors duration-150 hover:bg-white/[0.07] active:scale-[0.98]"
            >
              {copiedId === 'share-url' ? (
                <Check className="h-3.5 w-3.5 text-emerald-400" />
              ) : (
                <Share2 className="h-3.5 w-3.5" />
              )}
              {copiedId === 'share-url' ? '已复制链接' : '复制只读分享链接'}
            </button>
          ) : (
            session.reportMarkdown && (
              <button
                type="button"
                onClick={handleDownload}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-white/[0.03] px-3 py-2 text-xs font-medium text-zinc-200 transition-colors duration-150 hover:bg-white/[0.07] active:scale-[0.98]"
              >
                <Download className="h-3.5 w-3.5" />
                下载 .md
              </button>
            )
          )}

          {hasMoreMenuItems && (
            <div ref={moreMenuRef} className="relative">
              <button
                type="button"
                aria-haspopup="menu"
                aria-expanded={moreMenuOpen}
                onClick={() => setMoreMenuOpen((prev) => !prev)}
                className="inline-flex items-center gap-1 rounded-lg border border-white/[0.1] bg-white/[0.03] px-2.5 py-2 text-xs font-medium text-zinc-200 transition-colors duration-150 hover:bg-white/[0.07] active:scale-[0.98]"
              >
                {copiedId === 'full-md' ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                    已复制
                  </>
                ) : (
                  <>
                    <MoreHorizontal className="h-3.5 w-3.5" />
                    更多
                  </>
                )}
              </button>

              {moreMenuOpen && (
                <div
                  role="menu"
                  className="absolute right-0 z-30 mt-2 w-44 overflow-hidden rounded-lg border border-white/[0.12] bg-[var(--bg-elevated)] p-1 shadow-xl"
                >
                  {session.reportMarkdown && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        void copyText(getMergedMarkdown(), 'full-md');
                        setMoreMenuOpen(false);
                      }}
                      className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-xs text-zinc-200 transition-colors duration-150 hover:bg-white/[0.07]"
                    >
                      <Copy className="h-3.5 w-3.5 text-zinc-400" />
                      复制 Markdown
                    </button>
                  )}
                  {session.reportMarkdown && !readOnly && !session.isPrivateRepo && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        handleDownload();
                        setMoreMenuOpen(false);
                      }}
                      className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-xs text-zinc-200 transition-colors duration-150 hover:bg-white/[0.07]"
                    >
                      <Download className="h-3.5 w-3.5 text-zinc-400" />
                      下载 .md
                    </button>
                  )}
                  {onReset && !readOnly && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMoreMenuOpen(false);
                        onReset();
                      }}
                      className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-xs text-zinc-200 transition-colors duration-150 hover:bg-white/[0.07]"
                    >
                      <RotateCcw className="h-3.5 w-3.5 text-zinc-400" />
                      开始新一轮
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
          {copyError && (
            <div
              role="alert"
              className="mt-2 w-full rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200"
            >
              {copyError}
            </div>
          )}
        </div>
      </section>

      {report.dimensions && (
        <section className="surface-card report-card scroll-mt-24 rounded-xl p-6 sm:p-7">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-base font-medium text-zinc-100">
              <Gauge className="h-4 w-4 text-zinc-400" />
              {isEn ? '5-Dimension Scorecard' : '五维能力评分'}
            </h3>
            <span className="font-mono text-[11px] text-zinc-500 print:hidden">
              {isEn ? 'Click a dimension for details' : '点击维度查看详情'}
            </span>
          </div>
          <div className="grid items-center gap-6 md:grid-cols-2">
            <div className="min-w-0">
              <FiveDimRadarChart
                dimensions={report.dimensions}
                activeDim={activeDim}
                onSelectDim={setActiveDim}
                isEn={isEn}
              />
            </div>
            <div className="min-w-0 space-y-3">
              {DIMENSION_LABELS.map((dim) => {
                const value = report.dimensions?.[dim.key] ?? 0;
                const detail = report.dimensionDetails?.[dim.key];
                const isActive = dim.key === activeDim;
                const barColor =
                  value >= 80 ? 'bg-emerald-400' : value >= 65 ? 'bg-sky-400' : 'bg-amber-400';
                return (
                  <button
                    key={dim.key}
                    type="button"
                    onClick={() => setActiveDim(dim.key)}
                    onMouseEnter={() => setActiveDim(dim.key)}
                    className={`w-full rounded-lg border px-3 py-2 text-left transition-colors duration-150 ${
                      isActive
                        ? 'border-white/[0.16] bg-white/[0.06]'
                        : 'border-transparent hover:border-white/[0.08] hover:bg-white/[0.03]'
                    }`}
                  >
                    <div className="mb-1.5 flex items-center justify-between text-xs">
                      <span className={isActive ? 'font-medium text-zinc-100' : 'text-zinc-300'}>
                        {isEn ? DIMENSION_LABELS_EN[dim.key] : dim.label}
                      </span>
                      <span className="inline-flex items-center gap-2 font-mono">
                        {detail && (
                          <span
                            className={`rounded-md border px-1.5 py-0.5 text-[10px] font-semibold ${GRADE_STYLES[detail.grade]}`}
                          >
                            {detail.grade}
                          </span>
                        )}
                        <span className="tabular-nums-text text-zinc-100">{value} / 100</span>
                      </span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-white/[0.07]">
                      <div
                        className={`h-full rounded-full transition-all duration-150 ${barColor}`}
                        style={{ width: `${Math.max(4, Math.min(100, value))}%` }}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {report.dimensionDetails?.[activeDim] && (
            <div className="mt-5 rounded-lg border border-white/[0.08] bg-[var(--bg-elevated)] p-4 text-xs leading-relaxed print:hidden">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="font-medium text-zinc-100">
                    {isEn
                      ? DIMENSION_LABELS_EN[activeDim]
                      : DIMENSION_LABELS.find((d) => d.key === activeDim)?.label}
                  </span>
                  <span
                    className={`rounded-md border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                      GRADE_STYLES[report.dimensionDetails[activeDim].grade]
                    }`}
                  >
                    等级 {report.dimensionDetails[activeDim].grade} ·{' '}
                    {report.dimensionDetails[activeDim].score}/100
                  </span>
                </div>
                {report.dimensionDetails[activeDim].evidenceTurns &&
                  report.dimensionDetails[activeDim].evidenceTurns.length > 0 && (
                    <span className="font-mono text-[11px] text-zinc-400">
                      依据第 {report.dimensionDetails[activeDim].evidenceTurns.join('、')} 轮
                    </span>
                  )}
              </div>
              <p className="text-zinc-300">
                <span className="text-zinc-500">扣分归因：</span>
                {report.dimensionDetails[activeDim].rationale}
              </p>
              <p className="mt-1.5 text-emerald-300/95">
                <span className="text-emerald-400">提分动作：</span>
                {report.dimensionDetails[activeDim].improvementTip}
              </p>
            </div>
          )}

          {report.dimensionDetails && (
            <div className="mt-4 hidden print:grid print:grid-cols-1 print:gap-2.5">
              {DIMENSION_LABELS.map((dim) => {
                const detail = report.dimensionDetails?.[dim.key];
                if (!detail) return null;
                return (
                  <div
                    key={`print-${dim.key}`}
                    className="report-card rounded-lg border border-zinc-200 bg-zinc-50 p-3 text-xs leading-relaxed"
                  >
                    <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="font-medium text-zinc-100">{dim.label}</span>
                        <span
                          className={`rounded-md border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${GRADE_STYLES[detail.grade]}`}
                        >
                          等级 {detail.grade} · {detail.score}/100
                        </span>
                      </div>
                      {detail.evidenceTurns && detail.evidenceTurns.length > 0 && (
                        <span className="font-mono text-[11px] text-zinc-400">
                          依据第 {detail.evidenceTurns.join('、')} 轮
                        </span>
                      )}
                    </div>
                    <p className="text-zinc-300">
                      <span className="text-zinc-500">扣分归因：</span>
                      {detail.rationale}
                    </p>
                    <p className="mt-1 text-emerald-300/95">
                      <span className="text-emerald-400">提分动作：</span>
                      {detail.improvementTip}
                    </p>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {benchmark && (
        <section className="surface-card report-card scroll-mt-24 rounded-xl p-6 sm:p-7">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-base font-medium text-zinc-100">
              <TrendingUp className="h-4 w-4 text-zinc-400" />
              {isEn ? 'Seniority Benchmark & Pacing Review' : '职级对标与表达节奏点评'}
            </h3>
            <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px]">
              <span className="rounded-md border border-blue-500/35 bg-blue-500/10 px-2 py-0.5 font-sans text-blue-200">
                {isEn
                  ? COMPANY_STYLE_LABELS_EN[benchmark.companyStyle]
                  : COMPANY_STYLE_LABELS[benchmark.companyStyle]}
              </span>
              <span className="rounded-md border border-white/[0.1] bg-white/[0.04] px-2 py-0.5 font-sans text-zinc-300">
                {isEn
                  ? SENIORITY_LABELS_EN[benchmark.targetSeniority]
                  : SENIORITY_LABELS[benchmark.targetSeniority]}
              </span>
              <span
                className={`rounded-md border px-2 py-0.5 font-sans font-medium ${VERDICT_STYLES[benchmark.verdict]}`}
              >
                {isEn
                  ? HIRING_VERDICT_LABELS_EN[benchmark.verdict]
                  : HIRING_VERDICT_LABELS[benchmark.verdict]}
              </span>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-lg border border-white/[0.08] bg-[var(--bg-elevated)] px-3.5 py-2.5">
              <p className="font-mono text-[10px] text-zinc-500">
                {isEn ? 'Avg Turn Duration' : '平均单轮耗时'}
              </p>
              <p className="tabular-nums-text mt-1 flex items-center gap-1.5 font-mono text-sm font-semibold text-zinc-100">
                <Clock className="h-3.5 w-3.5 text-zinc-400" />
                {benchmark.avgTurnDurationSec !== undefined
                  ? formatTurnDuration(benchmark.avgTurnDurationSec)
                  : isEn
                    ? 'Not recorded'
                    : '未采集'}
              </p>
            </div>
            <div className="rounded-lg border border-white/[0.08] bg-[var(--bg-elevated)] px-3.5 py-2.5">
              <p className="font-mono text-[10px] text-zinc-500">
                {isEn ? 'Turns Over 3 min' : '超 3 分钟轮次'}
              </p>
              <p className="tabular-nums-text mt-1 font-mono text-sm font-semibold text-zinc-100">
                {benchmark.avgTurnDurationSec === undefined
                  ? '--'
                  : benchmark.overSoftLimitTurns && benchmark.overSoftLimitTurns.length > 0
                    ? isEn
                      ? `T${benchmark.overSoftLimitTurns.join(', T')}`
                      : `第 ${benchmark.overSoftLimitTurns.join('、')} 轮`
                    : isEn
                      ? 'None'
                      : '全部达标'}
              </p>
            </div>
            <div className="rounded-lg border border-white/[0.08] bg-[var(--bg-elevated)] px-3.5 py-2.5">
              <p className="font-mono text-[10px] text-zinc-500">
                {isEn ? 'Depth Trend' : '追问深度走势'}
              </p>
              <p className="tabular-nums-text mt-1 font-mono text-sm font-semibold text-zinc-100">
                {benchmark.depthTrend ?? '--'}
              </p>
            </div>
          </div>

          <div className="mt-4 space-y-1.5 text-xs leading-relaxed">
            <p className="text-zinc-300">
              <span className="font-mono text-zinc-500">
                {isEn ? 'Pacing: ' : '节奏点评：'}
              </span>
              {benchmark.paceComment}
            </p>
            <p className="text-emerald-300/95">
              <span className="font-mono text-emerald-400">
                {isEn ? 'Next action: ' : '下一步行动：'}
              </span>
              {benchmark.nextActionSummary}
            </p>
          </div>
        </section>
      )}

      {hotspotCoverage.length > 0 && (
        <section className="scroll-mt-24 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-base font-medium text-zinc-100">
              <Target className="h-4 w-4 text-zinc-400" />
              {isEn ? 'High-Frequency Hotspot Coverage' : '大厂高频考点命中图谱'}
            </h3>
            <div className="tabular-nums-text flex flex-wrap items-center gap-1.5 font-mono text-[11px]">
              <span className="rounded-md border border-emerald-500/35 bg-emerald-500/10 px-2 py-0.5 text-emerald-300">
                {isEn ? `Mastered ${masteredCount}` : `已掌握 ${masteredCount}`}
              </span>
              <span className="rounded-md border border-amber-500/35 bg-amber-500/10 px-2 py-0.5 text-amber-300">
                {isEn ? `Partial ${partialCount}` : `部分覆盖 ${partialCount}`}
              </span>
              <span className="rounded-md border border-rose-500/35 bg-rose-500/10 px-2 py-0.5 text-rose-300">
                {isEn ? `Missed ${missedCount}` : `待补 ${missedCount}`}
              </span>
            </div>
          </div>
          <div className="grid gap-3 md:grid-cols-2 print:grid-cols-1">
            {hotspotCoverage.map((item) => (
              <div
                key={item.hotspotId}
                className="surface-card report-card min-w-0 rounded-xl p-4"
              >
                <div className="mb-2 flex items-start justify-between gap-2">
                  <h4 className="min-w-0 break-words text-sm font-medium text-zinc-100">
                    {item.title}
                  </h4>
                  <span
                    className={`shrink-0 whitespace-nowrap rounded-md border px-2 py-0.5 font-mono text-[10px] ${HOTSPOT_STATUS_STYLES[item.status]}`}
                  >
                    {isEn ? HOTSPOT_STATUS_LABELS_EN[item.status] : HOTSPOT_STATUS_LABELS[item.status]}
                  </span>
                </div>
                {(item.evidenceFilePath || item.turnIndex) && (
                  <p className="mb-2 break-all rounded-md border border-white/[0.08] bg-[var(--bg-elevated)] px-2 py-1 font-mono text-[11px] text-blue-400">
                    {item.evidenceFilePath ?? (isEn ? 'Codebase hotspot' : '对应核心源码')}
                    {item.turnIndex ? (isEn ? ` · Turn ${item.turnIndex}` : ` · 第 ${item.turnIndex} 轮`) : ''}
                  </p>
                )}
                <p className="break-words text-xs leading-relaxed text-zinc-300">
                  {item.gapAndTip}
                </p>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="surface-card report-card rounded-xl p-6 sm:p-7">
        <h3 className="mb-3 text-base font-medium text-zinc-100">
          {isEn ? 'Strengths' : '亮点与优势'}
        </h3>
        <ul className="list-disc space-y-1.5 pl-5 text-sm text-zinc-300">
          {report.strengths.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </section>

      <section className="scroll-mt-24 space-y-3">
        <h3 className="flex items-center gap-2 text-base font-medium text-zinc-100">
          <ShieldAlert className="h-4 w-4 text-amber-400" />
          {isEn ? 'Diagnostic Blind Spots' : '面试盲区诊断'}
        </h3>
        <div className="grid gap-4 md:grid-cols-2 print:grid-cols-1">
          {report.blindSpots.map((spot) => (
            <div
              key={`${spot.title}-${spot.evidence.filePath}`}
              className="surface-card report-card min-w-0 rounded-xl p-5"
            >
              <div className="mb-2 flex items-center justify-between gap-2">
                <h4 className="min-w-0 break-words text-sm font-semibold text-zinc-100">
                  {spot.title}
                </h4>
                <span
                  className={`shrink-0 whitespace-nowrap rounded-md border px-2 py-0.5 font-mono text-[11px] ${
                    spot.severity === 'high'
                      ? 'border-red-500/40 bg-red-500/10 text-red-300'
                      : spot.severity === 'medium'
                        ? 'border-amber-500/40 bg-amber-500/10 text-amber-300'
                        : 'border-white/[0.12] bg-white/[0.04] text-zinc-300'
                  }`}
                >
                  {isEn ? SEVERITY_LABELS_EN[spot.severity] : SEVERITY_LABELS[spot.severity]}
                </span>
              </div>
              <p className="mb-2 break-all rounded-md border border-white/[0.08] bg-[var(--bg-elevated)] px-2.5 py-1.5 font-mono text-[11px] text-blue-400">
                {spot.evidence.filePath} · {spot.evidence.symbolName} [L{spot.evidence.startLine}-L
                {spot.evidence.endLine}]
              </p>
              <p className="break-words text-xs leading-relaxed text-zinc-300">{spot.analysis}</p>
              <p className="mt-2 break-words text-xs leading-relaxed text-emerald-300/90">
                {isEn ? 'Suggestion: ' : '建议：'}
                {spot.suggestion}
              </p>
            </div>
          ))}
        </div>
      </section>

      <section className="scroll-mt-24 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 text-base font-medium text-zinc-100">
            <Sparkles className="h-4 w-4 text-zinc-400" />
            {isEn ? 'Resume STAR Rewrites' : '简历 STAR 改写'}
          </h3>
          <div className="flex flex-wrap items-center gap-2 print:hidden">
            <button
              type="button"
              onClick={() =>
                void copyText(
                  joinAllStarsPlainText(
                    activeStars,
                    (i) => starMetricValues[`${starLang}-${i}`],
                  ),
                  `star-all-${starLang}`,
                )
              }
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-white/[0.03] px-2.5 py-1.5 font-mono text-[11px] text-zinc-200 transition-colors duration-150 hover:bg-white/[0.07]"
            >
              {copiedId === `star-all-${starLang}` ? (
                <Check className="h-3 w-3 text-emerald-400" />
              ) : (
                <Copy className="h-3 w-3" />
              )}
              {copiedId === `star-all-${starLang}` ? '已复制全部' : '一键复制全部（纯文本）'}
            </button>
            {hasEnglishStars && (
              <div className="inline-flex rounded-lg border border-white/[0.08] bg-[var(--bg-elevated)] p-0.5 font-mono text-xs">
                <button
                  type="button"
                  onClick={() => setStarLang('zh')}
                  className={`rounded-md px-2.5 py-1 transition-colors duration-150 ${
                    starLang === 'zh'
                      ? 'bg-white/[0.12] text-zinc-50'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  中文
                </button>
                <button
                  type="button"
                  onClick={() => setStarLang('en')}
                  className={`rounded-md px-2.5 py-1 transition-colors duration-150 ${
                    starLang === 'en'
                      ? 'bg-white/[0.12] text-zinc-50'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  English
                </button>
              </div>
            )}
          </div>
        </div>

        <div className="grid gap-4">
          {activeStars.map((star, idx) => {
            const starKey = `${starLang}-${idx}`;
            const metricVals = starMetricValues[starKey];
            const plainSentence = toPlainResumeText(star.markdown);
            const segments = splitStarSegments(plainSentence);
            return (
              <div
                key={starKey}
                className="surface-card report-card rounded-xl p-5"
              >
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <h4 className="min-w-0 break-words text-sm font-semibold text-zinc-100">
                    {star.title}
                  </h4>
                  <div className="flex shrink-0 items-center gap-1.5 print:hidden">
                    <button
                      type="button"
                      onClick={() =>
                        void copyText(
                          toPlainResumeText(star.markdown, metricVals),
                          `star-plain-${starKey}`,
                        )
                      }
                      className="inline-flex items-center gap-1 rounded-md border border-white/[0.12] bg-white/[0.06] px-2.5 py-1 font-mono text-[11px] text-zinc-100 transition-colors duration-150 hover:bg-white/[0.12]"
                    >
                      {copiedId === `star-plain-${starKey}` ? (
                        <Check className="h-3 w-3 text-emerald-400" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                      {copiedId === `star-plain-${starKey}` ? '已复制' : '复制纯文本'}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void copyText(
                          applyStarMetrics(star.markdown, metricVals),
                          `star-md-${starKey}`,
                        )
                      }
                      className="inline-flex items-center gap-1 rounded-md border border-white/[0.08] bg-white/[0.02] px-2 py-1 font-mono text-[11px] text-zinc-400 transition-colors duration-150 hover:bg-white/[0.07] hover:text-zinc-100"
                    >
                      {copiedId === `star-md-${starKey}` ? (
                        <Check className="h-3 w-3 text-emerald-400" />
                      ) : (
                        <FileText className="h-3 w-3" />
                      )}
                      {copiedId === `star-md-${starKey}` ? '已复制' : 'Markdown'}
                    </button>
                  </div>
                </div>

                <div className="mb-3 rounded-lg border border-white/[0.08] bg-[var(--bg-elevated)] px-3.5 py-2.5 text-xs leading-relaxed text-zinc-100">
                  <p className="mb-1 font-mono text-[10px] text-zinc-500 print:hidden">
                    可直接粘贴到简历（点击高亮占位符原地填写实测指标）
                  </p>
                  <p className="break-words">
                    {segments.map((seg, segIdx) => {
                      if (seg.type === 'text') {
                        return <span key={`txt-${segIdx}`}>{seg.value}</span>;
                      }
                      const filled = metricVals?.[seg.index]?.trim() ?? '';
                      const isEditing =
                        editingPlaceholder?.starKey === starKey &&
                        editingPlaceholder.index === seg.index &&
                        editingPlaceholder.scope === 'summary';
                      if (isEditing) {
                        return (
                          <input
                            key={`edit-${seg.index}`}
                            type="text"
                            autoFocus
                            defaultValue={metricVals?.[seg.index] ?? ''}
                            placeholder={seg.label}
                            onBlur={(e) => {
                              const nextVal = e.target.value;
                              setStarMetricValues((prev) => ({
                                ...prev,
                                [starKey]: { ...(prev[starKey] ?? {}), [seg.index]: nextVal },
                              }));
                              setEditingPlaceholder(null);
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                const nextVal = e.currentTarget.value;
                                setStarMetricValues((prev) => ({
                                  ...prev,
                                  [starKey]: { ...(prev[starKey] ?? {}), [seg.index]: nextVal },
                                }));
                                setEditingPlaceholder(null);
                              } else if (e.key === 'Escape') {
                                setEditingPlaceholder(null);
                              }
                            }}
                            className="mx-0.5 inline-block w-36 rounded border border-blue-400/60 bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono text-[11px] text-zinc-100 focus:outline-none print:hidden"
                          />
                        );
                      }
                      return (
                        <button
                          key={`ph-${seg.index}`}
                          type="button"
                          title="点击原地替换为真实指标"
                          onClick={() =>
                            setEditingPlaceholder({ starKey, index: seg.index, scope: 'summary' })
                          }
                          className={`mx-0.5 inline rounded-md border px-1.5 py-0.5 font-mono text-[11px] transition-colors duration-150 ${
                            filled
                              ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
                              : 'border-amber-500/40 bg-amber-500/10 text-amber-200 hover:bg-amber-500/20'
                          }`}
                        >
                          {filled || seg.raw}
                        </button>
                      );
                    })}
                  </p>
                </div>

                <dl className="grid gap-2 text-xs text-zinc-300 md:grid-cols-2">
                  <div className="min-w-0">
                    <dt className="font-mono text-zinc-500">
                      {starLang === 'zh' ? '情境 (S)' : 'Situation'}
                    </dt>
                    <dd className="mt-0.5 break-words leading-relaxed">{star.situation}</dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="font-mono text-zinc-500">
                      {starLang === 'zh' ? '任务 (T)' : 'Task'}
                    </dt>
                    <dd className="mt-0.5 break-words leading-relaxed">{star.task}</dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="font-mono text-zinc-500">
                      {starLang === 'zh' ? '行动 (A)' : 'Action'}
                    </dt>
                    <dd className="mt-0.5 break-words leading-relaxed">{star.action}</dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="font-mono text-zinc-500">
                      {starLang === 'zh' ? '结果 (R)' : 'Result'}
                    </dt>
                    <dd className="mt-0.5 break-words leading-relaxed">
                      {splitStarSegments(star.result).map((seg, segIdx) => {
                        if (seg.type === 'text') {
                          return <span key={`rtxt-${segIdx}`}>{seg.value}</span>;
                        }
                        const filled = metricVals?.[seg.index]?.trim() ?? '';
                        const isEditing =
                          editingPlaceholder?.starKey === starKey &&
                          editingPlaceholder.index === seg.index &&
                          editingPlaceholder.scope === 'result';
                        if (isEditing) {
                          return (
                            <input
                              key={`redit-${seg.index}`}
                              type="text"
                              autoFocus
                              defaultValue={metricVals?.[seg.index] ?? ''}
                              placeholder={seg.label}
                              onBlur={(e) => {
                                const nextVal = e.target.value;
                                setStarMetricValues((prev) => ({
                                  ...prev,
                                  [starKey]: { ...(prev[starKey] ?? {}), [seg.index]: nextVal },
                                }));
                                setEditingPlaceholder(null);
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  const nextVal = e.currentTarget.value;
                                  setStarMetricValues((prev) => ({
                                    ...prev,
                                    [starKey]: { ...(prev[starKey] ?? {}), [seg.index]: nextVal },
                                  }));
                                  setEditingPlaceholder(null);
                                } else if (e.key === 'Escape') {
                                  setEditingPlaceholder(null);
                                }
                              }}
                              className="mx-0.5 inline-block w-36 rounded border border-blue-400/60 bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono text-[11px] text-zinc-100 focus:outline-none print:hidden"
                            />
                          );
                        }
                        return (
                          <button
                            key={`rph-${seg.index}`}
                            type="button"
                            title="点击原地替换为真实指标"
                            onClick={() =>
                              setEditingPlaceholder({ starKey, index: seg.index, scope: 'result' })
                            }
                            className={`mx-0.5 inline rounded-md border px-1.5 py-0.5 font-mono text-[11px] transition-colors duration-150 ${
                              filled
                                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
                                : 'border-amber-500/40 bg-amber-500/10 text-amber-200 hover:bg-amber-500/20'
                            }`}
                          >
                            {filled || seg.raw}
                          </button>
                        );
                      })}
                    </dd>
                  </div>
                </dl>
              </div>
            );
          })}
        </div>
        {printSecondaryStars.length > 0 && (
          <div className="mt-4 hidden space-y-3 print:block">
            <h4 className="text-sm font-medium text-zinc-100">
              {printSecondaryStarLang === 'en' ? '简历 STAR 改写（English）' : '简历 STAR 改写（中文）'}
            </h4>
            <div className="grid gap-4">
              {printSecondaryStars.map((star, printIdx) => (
                <div
                  key={`print-${printSecondaryStarLang}-${star.title}`}
                  className="surface-card report-card rounded-xl p-5"
                >
                  <h5 className="mb-3 text-sm font-semibold text-zinc-100">{star.title}</h5>
                  <dl className="grid gap-2 text-xs text-zinc-300 md:grid-cols-2">
                    <div className="min-w-0">
                      <dt className="font-mono text-zinc-500">
                        {printSecondaryStarLang === 'zh' ? '情境 (S)' : 'Situation'}
                      </dt>
                      <dd className="mt-0.5 break-words leading-relaxed">{star.situation}</dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="font-mono text-zinc-500">
                        {printSecondaryStarLang === 'zh' ? '任务 (T)' : 'Task'}
                      </dt>
                      <dd className="mt-0.5 break-words leading-relaxed">{star.task}</dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="font-mono text-zinc-500">
                        {printSecondaryStarLang === 'zh' ? '行动 (A)' : 'Action'}
                      </dt>
                      <dd className="mt-0.5 break-words leading-relaxed">{star.action}</dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="font-mono text-zinc-500">
                        {printSecondaryStarLang === 'zh' ? '结果 (R)' : 'Result'}
                      </dt>
                      <dd className="mt-0.5 break-words leading-relaxed">
                        {applyStarMetrics(
                          star.result,
                          starMetricValues[`${printSecondaryStarLang}-${printIdx}`],
                        )}
                      </dd>
                    </div>
                  </dl>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {session.turns.length > 0 && (
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-base font-medium text-zinc-100">
              <MessageSquareText className="h-4 w-4 text-zinc-400" />
              {isEn ? 'Round-by-Round Review' : '逐轮复盘对照'}
            </h3>
            {!readOnly && apiBaseUrl && weakestTurnIndex !== null && (
              <button
                type="button"
                onClick={handleJumpToWeakestTurn}
                className="inline-flex items-center gap-1.5 rounded-md border border-amber-500/35 bg-amber-500/10 px-2.5 py-1 font-mono text-[11px] font-medium text-amber-200 transition-colors duration-150 hover:bg-amber-500/20 print:hidden"
              >
                <Crosshair className="h-3.5 w-3.5" />
                优先重练第 {weakestTurnIndex} 轮
              </button>
            )}
          </div>
          <div className="space-y-2.5">
            {session.turns.map((turn) => {
              const isOpen = Boolean(openTurns[turn.turnIndex]);
              const isHintHidden = Boolean(hideReferenceHint[turn.turnIndex]);
              return (
                <div
                  key={turn.turnIndex}
                  id={`turn-review-${turn.turnIndex}`}
                  className="surface-card report-card scroll-mt-20 rounded-xl px-4 py-3"
                >
                  <button
                    type="button"
                    onClick={() =>
                      setOpenTurns((prev) => ({ ...prev, [turn.turnIndex]: !prev[turn.turnIndex] }))
                    }
                    className="flex w-full flex-wrap items-center justify-between gap-2 text-left"
                  >
                    <div className="flex min-w-0 flex-wrap items-center gap-2 font-mono text-xs">
                      {isOpen ? (
                        <ChevronDown className="h-3.5 w-3.5 shrink-0 text-zinc-400 print:hidden" />
                      ) : (
                        <ChevronRight className="h-3.5 w-3.5 shrink-0 text-zinc-400 print:hidden" />
                      )}
                      <span className="shrink-0 text-zinc-100">第 {turn.turnIndex} 轮</span>
                      {turn.isFollowUp && (
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-md border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 text-[10px] text-amber-300">
                          <Flame className="h-2.5 w-2.5" />
                          深挖
                        </span>
                      )}
                      <span className="min-w-0 break-all text-zinc-400">
                        {turn.evidence.filePath}:L{turn.evidence.startLine}-L{turn.evidence.endLine}
                      </span>
                      {typeof turn.durationSec === 'number' && (
                        <span className="tabular-nums-text inline-flex shrink-0 items-center gap-1 rounded-md border border-white/[0.08] bg-white/[0.03] px-1.5 py-0.5 text-[10px] text-zinc-400">
                          <Clock className="h-2.5 w-2.5" />
                          {formatTurnDuration(turn.durationSec)}
                        </span>
                      )}
                    </div>
                    {turn.evaluation && (
                      <span className="inline-flex items-center gap-2 font-mono text-xs text-zinc-200">
                        {turn.evaluation.rubric && (
                          <span className="tabular-nums-text rounded-md border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 text-[10px] text-emerald-300">
                            {turn.evaluation.rubric.totalScore}/100
                          </span>
                        )}
                        <span>{turn.evaluation.depthScore} / 5</span>
                      </span>
                    )}
                  </button>

                  <div
                    className={
                      isOpen
                        ? 'mt-3 space-y-2.5 border-t border-[var(--border-subtle)] pt-3 text-xs leading-relaxed text-zinc-300'
                        : 'mt-3 hidden space-y-2.5 border-t border-[var(--border-subtle)] pt-3 text-xs leading-relaxed text-zinc-300 print:block'
                    }
                  >
                      <p>
                        <span className="font-mono text-zinc-500">追问：</span>
                        {turn.question}
                      </p>
                      {turn.userAnswer && (
                        <p>
                          <span className="font-mono text-zinc-500">我的回答：</span>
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
                            {isHintHidden ? (
                              <span className="italic text-zinc-500">
                                已隐藏参考思路（自测中）
                              </span>
                            ) : (
                              turn.evaluation.referenceAnswerHint
                            )}
                          </p>
                        </>
                      )}

                      {!readOnly && apiBaseUrl && (
                        <div className="pt-1 print:hidden">
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                setRetryOpenTurn((prev) =>
                                  prev === turn.turnIndex ? null : turn.turnIndex,
                                )
                              }
                              className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-white/[0.03] px-3 py-1 text-[11px] font-medium text-zinc-200 transition-colors duration-150 hover:bg-white/[0.07] active:scale-[0.98]"
                            >
                              <RotateCcw className="h-3 w-3" />
                              {retryOpenTurn === turn.turnIndex ? '收起重答特训' : '重答特训'}
                            </button>
                            {turn.evaluation && retryOpenTurn === turn.turnIndex && (
                              <button
                                type="button"
                                onClick={() =>
                                  setHideReferenceHint((prev) => ({
                                    ...prev,
                                    [turn.turnIndex]: !prev[turn.turnIndex],
                                  }))
                                }
                                className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-white/[0.02] px-2.5 py-1 text-[11px] text-zinc-400 transition-colors duration-150 hover:bg-white/[0.06] hover:text-zinc-100"
                              >
                                {isHintHidden ? (
                                  <Eye className="h-3 w-3" />
                                ) : (
                                  <EyeOff className="h-3 w-3" />
                                )}
                                {isHintHidden ? '显示参考思路' : '隐藏参考思路自测'}
                              </button>
                            )}
                          </div>

                          {retryOpenTurn === turn.turnIndex && (
                            <div className="mt-2.5 space-y-2 rounded-lg border border-white/[0.08] bg-[var(--bg-elevated)] p-3">
                              <textarea
                                rows={3}
                                value={retryDrafts[turn.turnIndex] ?? ''}
                                onChange={(e) =>
                                  setRetryDrafts((prev) => ({
                                    ...prev,
                                    [turn.turnIndex]: e.target.value,
                                  }))
                                }
                                onKeyDown={(e) => {
                                  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                                    e.preventDefault();
                                    void submitRetryPractice(turn.turnIndex);
                                  }
                                }}
                                placeholder="针对上一轮漏点重新组织回答（Ctrl+Enter 提交）：补充边界兜底、并发保护、方案权衡与量化指标…"
                                className="w-full resize-none rounded-lg border border-white/[0.08] bg-[var(--bg-surface)] px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-blue-400/60 focus:outline-none focus:ring-2 focus:ring-blue-400/20"
                              />
                              {retryError[turn.turnIndex] && (
                                <p className="text-[11px] text-red-300">
                                  {retryError[turn.turnIndex]}
                                </p>
                              )}
                              <button
                                type="button"
                                disabled={retryLoadingTurn === turn.turnIndex}
                                onClick={() => void submitRetryPractice(turn.turnIndex)}
                                className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-100 px-3.5 py-1.5 text-[11px] font-medium text-zinc-950 transition-colors duration-150 hover:bg-white active:scale-[0.98] disabled:opacity-60"
                              >
                                {retryLoadingTurn === turn.turnIndex ? (
                                  <Loader2 className="h-3 w-3 animate-spin" />
                                ) : (
                                  <Send className="h-3 w-3" />
                                )}
                                提交特训重评
                              </button>
                            </div>
                          )}
                        </div>
                      )}

                      {turn.practiceAttempts && turn.practiceAttempts.length > 0 && (() => {
                        const attempts = turn.practiceAttempts;
                        const latest = attempts[attempts.length - 1]!;
                        const showAll = Boolean(expandedAttemptsTurn[turn.turnIndex]);
                        const prevTotal = turn.evaluation?.rubric?.totalScore;
                        const nextTotal = latest.evaluation.rubric?.totalScore;
                        const delta =
                          prevTotal !== undefined && nextTotal !== undefined
                            ? nextTotal - prevTotal
                            : undefined;
                        return (
                          <div className="mt-2 space-y-2 rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-3">
                            <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px]">
                              <span className="inline-flex items-center gap-1.5 text-emerald-300">
                                <TrendingUp className="h-3.5 w-3.5" />
                                最新特训记录（共 {attempts.length} 次）
                              </span>
                              <span className="tabular-nums-text inline-flex items-center gap-1.5">
                                {prevTotal !== undefined && nextTotal !== undefined && (
                                  <span className="text-slate-300">
                                    原得分 {prevTotal} → 特训得分 {nextTotal}
                                  </span>
                                )}
                                {delta !== undefined && (
                                  <span
                                    className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                                      delta >= 0
                                        ? 'bg-emerald-500/20 text-emerald-200'
                                        : 'bg-rose-500/20 text-rose-200'
                                    }`}
                                  >
                                    {delta >= 0 ? `+${delta} 分` : `${delta} 分`}
                                  </span>
                                )}
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-300">{latest.answer}</p>
                            {latest.evaluation.rubric && (
                              <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 sm:grid-cols-4">
                                {[
                                  { label: '代码准确度', score: latest.evaluation.rubric.accuracy },
                                  { label: '边界容错', score: latest.evaluation.rubric.edgeCases },
                                  { label: '原理取舍', score: latest.evaluation.rubric.depthAndTradeoff },
                                  { label: '表达量化', score: latest.evaluation.rubric.clarity },
                                ].map((m) => (
                                  <div key={m.label}>
                                    <div className="mb-0.5 flex justify-between font-mono text-[10px]">
                                      <span className="text-slate-400">{m.label}</span>
                                      <span className="tabular-nums-text text-slate-200">
                                        {m.score}/25
                                      </span>
                                    </div>
                                    <div className="h-1 overflow-hidden rounded-full bg-white/[0.08]">
                                      <div
                                        className="h-full rounded-full bg-emerald-400"
                                        style={{ width: `${Math.max(4, Math.min(100, m.score * 4))}%` }}
                                      />
                                    </div>
                                  </div>
                                ))}
                              </div>
                            )}
                            {latest.evaluation.rubric?.scoreRationale && (
                              <p className="text-[11px] leading-relaxed text-zinc-200">
                                <span className="font-mono text-zinc-500">评分依据：</span>
                                {latest.evaluation.rubric.scoreRationale}
                              </p>
                            )}
                            {latest.evaluation.gapSummary && (
                              <p className="text-[11px] leading-relaxed text-amber-200/90">
                                <span className="font-mono text-amber-400">仍需补强：</span>
                                {latest.evaluation.gapSummary}
                              </p>
                            )}
                            {latest.evaluation.rubric?.missingPoints &&
                              latest.evaluation.rubric.missingPoints.length > 0 && (
                                <div className="flex flex-wrap gap-1.5">
                                  {latest.evaluation.rubric.missingPoints.map((pt) => (
                                    <span
                                      key={pt}
                                      className="rounded border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[10px] text-amber-200"
                                    >
                                      失分：{pt}
                                    </span>
                                  ))}
                                </div>
                              )}
                            {attempts.length > 1 && (
                              <div className="border-t border-white/[0.08] pt-2 print:hidden">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedAttemptsTurn((prev) => ({
                                      ...prev,
                                      [turn.turnIndex]: !prev[turn.turnIndex],
                                    }))
                                  }
                                  className="font-mono text-[10px] text-zinc-400 transition-colors hover:text-zinc-100"
                                >
                                  {showAll
                                    ? '收起历史特训记录'
                                    : `查看全部 ${attempts.length} 次特训得分演进`}
                                </button>
                                {showAll && (
                                  <ul className="mt-2 space-y-1.5 font-mono text-[10px] text-zinc-300">
                                    {attempts.map((att, attIdx) => (
                                      <li
                                        key={`${att.attemptedAt}-${attIdx}`}
                                        className="rounded-md border border-white/[0.06] bg-white/[0.02] px-2.5 py-1.5"
                                      >
                                        <span className="text-zinc-400">#{attIdx + 1}</span>{' '}
                                        <span className="text-emerald-300">
                                          {att.evaluation.rubric?.totalScore ?? att.evaluation.depthScore * 20}
                                          /100
                                        </span>{' '}
                                        <span className="font-sans text-zinc-400">
                                          {att.evaluation.gapSummary}
                                        </span>
                                      </li>
                                    ))}
                                  </ul>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })()}
                    </div>
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}

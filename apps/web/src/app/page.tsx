'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  CreateInterviewRequestSchema,
  type ApiErrorPayload,
  type InterviewJobStage,
  type InterviewRounds,
  type InterviewStrictness,
  type RepoAnalysisResult,
  type SseJobEvent,
  type TargetRole,
} from '@codegrill/shared';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Code2,
  Loader2,
  Network,
  Play,
  RotateCcw,
} from 'lucide-react';
import { getClientHeaders } from '../lib/client-id';
import { formatApiError, formatNetworkError } from '../lib/error-messages';
import { ROLE_LABELS } from '../lib/labels';

const SAMPLE_REPOS: Array<{
  label: string;
  tag: string;
  dotClass: string;
  url: string;
  role: TargetRole;
  jd: string;
}> = [
  {
    label: 'vercel/swr',
    tag: 'TS 前端',
    dotClass: 'bg-sky-400',
    url: 'https://github.com/vercel/swr',
    role: 'frontend',
    jd: '负责前端核心架构设计与性能优化，深入理解 React Hooks、TypeScript 类型系统、并发请求去重与客户端缓存状态机。',
  },
  {
    label: 'pallets/flask',
    tag: 'Python',
    dotClass: 'bg-amber-400',
    url: 'https://github.com/pallets/flask',
    role: 'backend',
    jd: '负责 Web 服务开发与框架维护，熟悉 HTTP 路由调度、中间件机制、上下文管理及异常边界处理。',
  },
  {
    label: 'gin-gonic/gin',
    tag: 'Go',
    dotClass: 'bg-cyan-400',
    url: 'https://github.com/gin-gonic/gin',
    role: 'backend',
    jd: '负责高并发 API 服务开发，熟悉 Go 语言接口设计、路由树实现、中间件责任链以及内存与性能调优。',
  },
  {
    label: 'dtolnay/anyhow',
    tag: 'Rust',
    dotClass: 'bg-orange-400',
    url: 'https://github.com/dtolnay/anyhow',
    role: 'backend',
    jd: '负责 Rust 基础库与高可靠服务研发，深入理解错误处理、Trait 抽象、内存布局与零成本封装。',
  },
];

const JD_PRESETS: Array<{ label: string; role: TargetRole; jd: string }> = [
  {
    label: '前端架构',
    role: 'frontend',
    jd: '负责 Web 前端核心模块架构设计与性能优化，深入理解 TypeScript、React 状态管理、异步请求调度、缓存一致性与异常兜底。',
  },
  {
    label: '后端并发',
    role: 'backend',
    jd: '负责高可靠 API 与核心服务研发，熟悉并发控制、超时重试与熔断降级、缓存一致性、数据结构复杂度与可观测性设计。',
  },
  {
    label: '全栈工程',
    role: 'fullstack',
    jd: '负责端到端业务与工程链路交付，熟悉前后端接口契约设计、流式交互、数据库事务可靠性、输入校验与安全边界防护。',
  },
];

const STRICTNESS_OPTIONS: Array<{ value: InterviewStrictness; label: string; hint: string }> = [
  { value: 'gentle', label: '引导', hint: '友好启发，先帮你搭起表达框架' },
  { value: 'standard', label: '常规', hint: '标准技术面，兼顾实现与边界' },
  { value: 'pressure', label: '压力', hint: '直戳漏洞，连环深挖取舍与量化' },
];

const ROUND_OPTIONS: InterviewRounds[] = [4, 6, 8];

const STAGE_LABELS: Record<InterviewJobStage, string> = {
  metadata_gate: '1. 核验仓库信息',
  fetching_tree: '2. 扫描目录结构',
  filtering_noise: '3. 过滤构建与依赖文件',
  scoring_and_graph: '4. 识别核心业务模块',
  extracting_ast: '5. 分析关键函数与调用关系',
  generating_first_turn: '6. 生成第 1 轮面试题',
};

const API_BASE_URL = (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001').replace(/\/$/, '');

interface JobProgressItem {
  stage: InterviewJobStage;
  message: string;
  elapsedMs: number;
}

interface StartOverride {
  repoUrl: string;
  targetRole: TargetRole;
  jdText: string;
  strictness?: InterviewStrictness;
  maxTurns?: InterviewRounds;
  focusNote?: string;
}

export default function HomePage() {
  const router = useRouter();
  const [repoUrl, setRepoUrl] = useState('');
  const [targetRole, setTargetRole] = useState<TargetRole>('fullstack');
  const [strictness, setStrictness] = useState<InterviewStrictness>('standard');
  const [maxTurns, setMaxTurns] = useState<InterviewRounds>(6);
  const [focusNote, setFocusNote] = useState('');
  const [showFocusNote, setShowFocusNote] = useState(false);
  const [jdText, setJdText] = useState('');
  const [status, setStatus] = useState<
    'idle' | 'loading-interview' | 'loading-analyze' | 'success' | 'error'
  >('idle');
  const [lastAction, setLastAction] = useState<'interview' | 'analyze' | null>(null);
  const [jobProgress, setJobProgress] = useState<JobProgressItem[]>([]);
  const [errorMessage, setErrorMessage] = useState('');
  const [result, setResult] = useState<RepoAnalysisResult | null>(null);

  const validateInput = (override?: StartOverride) => {
    const parsed = CreateInterviewRequestSchema.safeParse({
      repoUrl: override?.repoUrl ?? repoUrl,
      targetRole: override?.targetRole ?? targetRole,
      strictness: override?.strictness ?? strictness,
      maxTurns: override?.maxTurns ?? maxTurns,
      focusNote: override?.focusNote ?? focusNote,
      jdText: override?.jdText ?? jdText,
    });
    if (!parsed.success) {
      setStatus('error');
      setResult(null);
      setErrorMessage(parsed.error.issues[0]?.message ?? '输入校验未通过，请检查填写内容。');
      return null;
    }
    return parsed.data;
  };

  const startInterview = async (override?: StartOverride) => {
    setLastAction('interview');
    const data = validateInput(override);
    if (!data) return;

    setStatus('loading-interview');
    setErrorMessage('');
    setResult(null);
    setJobProgress([]);

    try {
      const createRes = await fetch(`${API_BASE_URL}/api/interviews/jobs`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...getClientHeaders(),
        },
        body: JSON.stringify(data),
      });

      if (!createRes.ok) {
        const errBody = (await createRes.json().catch(() => null)) as ApiErrorPayload | null;
        setStatus('error');
        setErrorMessage(formatApiError(errBody, createRes.status, '创建面试任务'));
        return;
      }

      const { jobId } = (await createRes.json()) as { jobId: string };
      const streamRes = await fetch(`${API_BASE_URL}/api/interviews/jobs/${jobId}/stream`);
      if (!streamRes.ok || !streamRes.body) {
        setStatus('error');
        setErrorMessage('无法订阅解析进度，请稍后重试。');
        return;
      }

      const reader = streamRes.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const frames = buffer.split('\n\n');
        buffer = frames.pop() ?? '';

        for (const frame of frames) {
          const dataLine = frame
            .split('\n')
            .find((line) => line.startsWith('data:'))
            ?.slice(5)
            .trim();
          if (!dataLine) continue;

          const evt = JSON.parse(dataLine) as SseJobEvent;
          if (evt.type === 'job_stage') {
            setJobProgress((prev) => {
              const filtered = prev.filter((item) => item.stage !== evt.stage);
              return [
                ...filtered,
                { stage: evt.stage, message: evt.message, elapsedMs: evt.elapsedMs },
              ];
            });
          } else if (evt.type === 'job_completed') {
            router.push(`/sessions/${evt.sessionId}`);
            return;
          } else if (evt.type === 'job_error') {
            setStatus('error');
            setErrorMessage(
              formatApiError({ code: evt.code as ApiErrorPayload['code'], message: evt.message }, 500, '解析仓库'),
            );
            return;
          }
        }
      }
    } catch {
      setStatus('error');
      setErrorMessage(formatNetworkError('interview'));
    }
  };

  const handleStartInterview = (event: React.FormEvent) => {
    event.preventDefault();
    void startInterview();
  };

  const handleAnalyzeOnly = async () => {
    setLastAction('analyze');
    const data = validateInput();
    if (!data) return;

    setStatus('loading-analyze');
    setErrorMessage('');
    setResult(null);

    try {
      const response = await fetch(`${API_BASE_URL}/api/repos/analyze`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          repoUrl: data.repoUrl,
          targetRole: data.targetRole,
          jdText: data.jdText,
        }),
      });

      if (!response.ok) {
        const errBody = (await response.json().catch(() => null)) as ApiErrorPayload | null;
        setStatus('error');
        setErrorMessage(formatApiError(errBody, response.status, '预览代码索引'));
        return;
      }

      const analyzed = (await response.json()) as RepoAnalysisResult;
      setResult(analyzed);
      setStatus('success');
    } catch {
      setStatus('error');
      setErrorMessage(formatNetworkError('analyze'));
    }
  };

  const applySample = (sample: (typeof SAMPLE_REPOS)[number]) => {
    setRepoUrl(sample.url);
    setTargetRole(sample.role);
    setJdText(sample.jd);
    setStatus('idle');
    setErrorMessage('');
    setResult(null);
  };

  const handleQuickStartSample = (sample: (typeof SAMPLE_REPOS)[number]) => {
    applySample(sample);
    void startInterview({
      repoUrl: sample.url,
      targetRole: sample.role,
      jdText: sample.jd,
      strictness,
      maxTurns,
      focusNote,
    });
  };

  const handleRetry = () => {
    if (lastAction === 'analyze') {
      void handleAnalyzeOnly();
    } else {
      void startInterview();
    }
  };

  const isLoading = status === 'loading-interview' || status === 'loading-analyze';
  const focusVisible = showFocusNote || focusNote.trim().length > 0;

  return (
    <main className="mx-auto max-w-4xl px-4 pb-16 pt-10 sm:px-6 sm:pt-14">
      <section className="mx-auto mb-8 max-w-2xl text-center">
        <h1 className="text-2xl font-semibold leading-[1.2] tracking-tight text-zinc-50 sm:text-4xl">
          针对你的真实代码，来一场硬核模拟面试
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-zinc-400">
          粘贴 GitHub 仓库与目标 JD，逐行定位核心实现，输出盲区诊断与简历 STAR 改写。{' '}
          <Link
            href="/demo"
            className="inline-flex items-center font-medium text-zinc-200 underline decoration-white/25 underline-offset-4 transition-colors duration-150 hover:text-white hover:decoration-white/60"
          >
            查看示例报告 →
          </Link>
        </p>
      </section>

      <section className="mx-auto max-w-2xl">
        <div className="surface-card rounded-xl p-5 sm:p-6">
          <form onSubmit={handleStartInterview}>
            <div className="mb-4">
              <label className="mb-1.5 block text-xs font-medium text-zinc-300" htmlFor="repoUrl">
                GitHub 仓库链接
              </label>
              <input
                id="repoUrl"
                type="url"
                value={repoUrl}
                onChange={(e) => setRepoUrl(e.target.value)}
                placeholder="https://github.com/owner/repo 或 .../tree/main/packages/core"
                className="w-full rounded-lg border border-white/[0.08] bg-[var(--bg-elevated)] px-3.5 py-2.5 font-mono text-sm text-zinc-100 placeholder:text-zinc-500 transition-colors duration-150 focus:border-blue-400/60 focus:outline-none focus:ring-2 focus:ring-blue-400/20"
              />
            </div>

            <div className="mb-4">
              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-medium text-zinc-300" htmlFor="jdText">
                  目标岗位 JD
                </label>
                <div className="flex flex-wrap items-center gap-1.5">
                  {JD_PRESETS.map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => {
                        setTargetRole(preset.role);
                        setJdText(preset.jd);
                        setErrorMessage('');
                        if (status === 'error') setStatus('idle');
                      }}
                      className="rounded-md border border-white/[0.08] bg-white/[0.03] px-2 py-0.5 text-[11px] text-zinc-400 transition-colors duration-150 hover:border-white/[0.16] hover:bg-white/[0.06] hover:text-zinc-100"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>
              <textarea
                id="jdText"
                rows={3}
                value={jdText}
                onChange={(e) => setJdText(e.target.value)}
                placeholder="粘贴岗位职责与要求，或点右上角套用常见岗位模板…"
                className="w-full resize-none rounded-lg border border-white/[0.08] bg-[var(--bg-elevated)] px-3.5 py-2.5 text-sm leading-relaxed text-zinc-100 placeholder:text-zinc-500 transition-colors duration-150 focus:border-blue-400/60 focus:outline-none focus:ring-2 focus:ring-blue-400/20"
              />
              <div className="mt-1 flex items-center justify-between font-mono text-[11px] text-zinc-500">
                <span>
                  {jdText.trim().length > 0 && jdText.trim().length < 20 ? (
                    <span className="text-amber-300">还差 {20 - jdText.trim().length} 字</span>
                  ) : null}
                </span>
                <span className={`tabular-nums-text ${jdText.length > 7600 ? 'text-amber-300' : ''}`}>
                  {jdText.length} / 8000
                </span>
              </div>
            </div>

            <div className="mb-4 grid gap-3 sm:grid-cols-3">
              <div>
                <span className="mb-1.5 block text-xs font-medium text-zinc-400">方向</span>
                <div className="grid grid-cols-3 gap-1 rounded-lg border border-white/[0.08] bg-[var(--bg-elevated)] p-1">
                  {(['frontend', 'backend', 'fullstack'] as const).map((role) => (
                    <button
                      key={role}
                      type="button"
                      onClick={() => setTargetRole(role)}
                      className={`rounded-md px-1.5 py-1.5 text-xs font-medium transition-colors duration-150 ${
                        targetRole === role
                          ? 'bg-white/[0.10] text-zinc-50 ring-1 ring-white/[0.14]'
                          : 'text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200'
                      }`}
                    >
                      {ROLE_LABELS[role].replace('开发', '')}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <span className="mb-1.5 block text-xs font-medium text-zinc-400">轮数</span>
                <div className="grid grid-cols-3 gap-1 rounded-lg border border-white/[0.08] bg-[var(--bg-elevated)] p-1">
                  {ROUND_OPTIONS.map((rounds) => (
                    <button
                      key={rounds}
                      type="button"
                      onClick={() => setMaxTurns(rounds)}
                      className={`tabular-nums-text rounded-md px-1.5 py-1.5 font-mono text-xs font-medium transition-colors duration-150 ${
                        maxTurns === rounds
                          ? 'bg-white/[0.10] text-zinc-50 ring-1 ring-white/[0.14]'
                          : 'text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200'
                      }`}
                    >
                      {rounds}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <span className="mb-1.5 block text-xs font-medium text-zinc-400">风格</span>
                <div className="grid grid-cols-3 gap-1 rounded-lg border border-white/[0.08] bg-[var(--bg-elevated)] p-1">
                  {STRICTNESS_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      title={opt.hint}
                      onClick={() => setStrictness(opt.value)}
                      className={`rounded-md px-1.5 py-1.5 text-xs font-medium transition-colors duration-150 ${
                        strictness === opt.value
                          ? 'bg-white/[0.10] text-zinc-50 ring-1 ring-white/[0.14]'
                          : 'text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="mb-5">
              <button
                type="button"
                onClick={() => setShowFocusNote((prev) => !prev)}
                className="inline-flex items-center gap-1 text-xs text-zinc-400 transition-colors duration-150 hover:text-zinc-200"
              >
                {focusVisible ? (
                  <ChevronDown className="h-3.5 w-3.5" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5" />
                )}
                指定我重点负责的模块（选填）
              </button>
              {focusVisible && (
                <input
                  id="focusNote"
                  type="text"
                  maxLength={500}
                  value={focusNote}
                  onChange={(e) => setFocusNote(e.target.value)}
                  placeholder="例如：我主要负责缓存与鉴权模块，请重点追问并发一致性"
                  className="mt-2 w-full rounded-lg border border-white/[0.08] bg-[var(--bg-elevated)] px-3.5 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 transition-colors duration-150 focus:border-blue-400/60 focus:outline-none focus:ring-2 focus:ring-blue-400/20"
                />
              )}
            </div>

            <div className="flex flex-col gap-2.5 sm:flex-row">
              <button
                type="submit"
                disabled={isLoading}
                className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg bg-zinc-100 px-5 py-2.5 text-sm font-medium text-zinc-950 transition-colors duration-150 hover:bg-white active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {status === 'loading-interview' ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Play className="h-3.5 w-3.5 fill-current" />
                )}
                <span>
                  {status === 'loading-interview'
                    ? '正在解析仓库并准备首轮问题…'
                    : `开始 ${maxTurns} 轮模拟面试`}
                </span>
              </button>
              <button
                type="button"
                disabled={isLoading}
                onClick={() => void handleAnalyzeOnly()}
                className="inline-flex items-center justify-center gap-2 rounded-lg border border-white/[0.1] bg-white/[0.03] px-4 py-2.5 text-sm font-medium text-zinc-200 transition-colors duration-150 hover:bg-white/[0.07] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {status === 'loading-analyze' ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Code2 className="h-4 w-4" />
                )}
                预览代码索引
              </button>
            </div>

            {status === 'loading-interview' && jobProgress.length > 0 && (
              <div className="mt-4 space-y-2.5 rounded-lg border border-white/[0.08] bg-[var(--bg-elevated)] p-4 font-mono text-xs">
                {jobProgress.map((item, idx) => {
                  const isLast = idx === jobProgress.length - 1;
                  return (
                    <div key={item.stage} className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-2.5">
                        {isLast ? (
                          <Loader2 className="mt-0.5 h-3.5 w-3.5 shrink-0 animate-spin text-zinc-300" />
                        ) : (
                          <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-500" />
                        )}
                        <div>
                          <span className="text-zinc-200">{STAGE_LABELS[item.stage]}</span>
                          <p className="mt-0.5 font-sans text-[11px] text-zinc-500">
                            {item.message}
                          </p>
                        </div>
                      </div>
                      <span className="tabular-nums-text shrink-0 text-[10px] text-zinc-500">
                        {item.elapsedMs}ms
                      </span>
                    </div>
                  );
                })}
              </div>
            )}

            {status === 'error' && (
              <div
                role="alert"
                className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs leading-relaxed text-red-200"
              >
                <div className="flex items-start gap-2">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
                  <p>{errorMessage}</p>
                </div>
                <button
                  type="button"
                  onClick={handleRetry}
                  disabled={isLoading}
                  className="inline-flex shrink-0 items-center gap-1 rounded-md border border-red-400/40 bg-red-500/10 px-2.5 py-1 text-[11px] font-medium text-red-100 transition-colors duration-150 hover:bg-red-500/20 disabled:opacity-50"
                >
                  <RotateCcw className="h-3 w-3" />
                  重试
                </button>
              </div>
            )}

            {status === 'success' && result && (
              <div
                role="status"
                className="mt-4 flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-200"
              >
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" />
                <span>
                  索引完成：{result.owner}/{result.repo}@{result.commitSha.slice(0, 7)} · 精选{' '}
                  {result.indexedFiles.length} 个核心文件
                  {result.cached ? '（命中缓存）' : ''}
                </span>
              </div>
            )}
          </form>
        </div>

        <div className="mt-6">
          <p className="mb-2.5 text-center text-xs text-zinc-500">
            没有现成仓库？点下方示例直接体验：
          </p>
          <div className="grid gap-2 sm:grid-cols-2">
            {SAMPLE_REPOS.map((sample) => {
              const isSelected = repoUrl === sample.url;
              return (
                <div
                  key={sample.url}
                  className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2 transition-colors duration-150 ${
                    isSelected
                      ? 'border-white/25 bg-white/[0.08]'
                      : 'border-white/[0.08] bg-[var(--bg-surface)] hover:border-white/[0.16]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => applySample(sample)}
                    className="flex min-w-0 flex-1 items-center gap-2 text-left"
                  >
                    <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${sample.dotClass}`} />
                    <span className="truncate font-mono text-xs text-zinc-200">{sample.label}</span>
                    <span className="shrink-0 text-[10px] text-zinc-500">{sample.tag}</span>
                  </button>
                  <button
                    type="button"
                    disabled={isLoading}
                    onClick={() => handleQuickStartSample(sample)}
                    className="shrink-0 rounded-md border border-white/[0.1] bg-white/[0.04] px-2 py-1 text-[11px] font-medium text-zinc-200 transition-colors duration-150 hover:bg-zinc-100 hover:text-zinc-950 disabled:opacity-50"
                  >
                    一键开面
                  </button>
                </div>
              );
            })}
          </div>
        </div>

        <p className="mt-6 text-center font-mono text-[11px] text-zinc-500">
          纯静态只读解析 · 严禁执行仓库代码 · 源码与提示词严格隔离
        </p>
      </section>

      {result && (
        <section className="surface-card mt-8 rounded-xl p-5 sm:p-6">
          <div className="mb-5 flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border-subtle)] pb-4">
            <div>
              <h2 className="flex flex-wrap items-center gap-2 font-mono text-base font-semibold text-zinc-100">
                <span>
                  {result.owner}/{result.repo}
                </span>
                <span className="rounded-md border border-white/[0.08] bg-[var(--bg-elevated)] px-2 py-0.5 text-xs font-normal text-zinc-300">
                  {result.defaultBranch}@{result.commitSha.slice(0, 7)}
                </span>
                {result.cached && (
                  <span className="rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 font-sans text-[11px] font-medium text-emerald-300">
                    命中缓存
                  </span>
                )}
              </h2>
              <p className="tabular-nums-text mt-1 font-mono text-xs text-zinc-400">
                扫描 {result.totalFiles} 个文件 → 精选 {result.indexedFiles.length} 个核心文件 · 体积{' '}
                {(result.sizeKb / 1024).toFixed(1)} MB
              </p>
            </div>

            <button
              type="button"
              disabled={isLoading}
              onClick={() => void startInterview()}
              className="inline-flex items-center gap-2 rounded-lg bg-zinc-100 px-4 py-2 text-xs font-medium text-zinc-950 transition-colors duration-150 hover:bg-white active:scale-[0.985] disabled:cursor-not-allowed disabled:opacity-60"
            >
              <Play className="h-3.5 w-3.5 fill-current" />
              基于本次索引开始面试
            </button>
          </div>

          <div className="mb-5 flex flex-wrap gap-1.5">
            {Object.entries(result.languageSummary)
              .sort((a, b) => b[1] - a[1])
              .map(([lang, count]) => (
                <span
                  key={lang}
                  className="tabular-nums-text rounded-md border border-white/[0.08] bg-[var(--bg-elevated)] px-2.5 py-0.5 font-mono text-xs text-zinc-300"
                >
                  {lang}: {count}
                </span>
              ))}
          </div>

          {result.importHubs && result.importHubs.length > 0 && (
            <div className="mb-5 rounded-xl border border-white/[0.08] bg-[var(--bg-elevated)] p-4">
              <h3 className="mb-2.5 flex items-center gap-1.5 text-xs font-medium text-zinc-200">
                <Network className="h-3.5 w-3.5 text-zinc-400" />
                核心依赖模块 Top 5
              </h3>
              <div className="flex flex-wrap gap-2 font-mono text-[11px]">
                {result.importHubs.map((hub) => (
                  <span
                    key={hub.path}
                    className="tabular-nums-text rounded-md border border-white/[0.08] bg-white/[0.03] px-2.5 py-1 text-zinc-300"
                  >
                    {hub.path}{' '}
                    <span className="text-blue-400">被引用 {hub.inDegree}</span>{' '}
                    <span className="text-zinc-500">· 引用 {hub.outDegree}</span>
                  </span>
                ))}
              </div>
            </div>
          )}

          <h3 className="mb-3 text-sm font-medium text-zinc-200">
            精选核心文件与关键函数（{result.indexedFiles.length}）
          </h3>
          <div className="grid gap-3 md:grid-cols-2">
            {result.indexedFiles.map((file) => (
              <div
                key={file.path}
                className="rounded-xl border border-white/[0.08] bg-[var(--bg-elevated)] p-4 font-mono text-xs transition-colors duration-150 hover:border-white/[0.16]"
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="break-all font-medium text-zinc-100">{file.path}</span>
                  <span className="tabular-nums-text shrink-0 rounded-md border border-white/[0.08] bg-white/[0.04] px-1.5 py-0.5 text-[11px] text-zinc-300">
                    权重 {file.score}
                  </span>
                </div>
                <p className="mt-1 text-[11px] text-zinc-500">
                  {file.language} · {file.lineCount} 行 · {file.symbols.length} 个关键符号
                </p>
                {file.symbols.length > 0 ? (
                  <ul className="mt-2.5 space-y-1 border-t border-[var(--border-subtle)] pt-2.5 text-[11px] text-zinc-300">
                    {file.symbols.slice(0, 6).map((sym) => (
                      <li key={`${sym.kind}-${sym.name}-${sym.startLine}`} className="truncate">
                        <span className="tabular-nums-text text-zinc-500">
                          [L{sym.startLine}-L{sym.endLine}]
                        </span>{' '}
                        <span className="text-blue-400/90">{sym.kind}</span> {sym.name}
                      </li>
                    ))}
                    {file.symbols.length > 6 && (
                      <li className="text-zinc-500">+ 其余 {file.symbols.length - 6} 个符号</li>
                    )}
                  </ul>
                ) : (
                  <p className="mt-2 text-[11px] text-zinc-500">未提取到顶层符号</p>
                )}
              </div>
            ))}
          </div>
        </section>
      )}
    </main>
  );
}

'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  CreateInterviewRequestSchema,
  type ApiErrorPayload,
  type CompanyStyle,
  type InterviewJobSnapshot,
  type InterviewJobStage,
  type InterviewMode,
  type InterviewRounds,
  type InterviewStrictness,
  type RepoAnalysisResult,
  type Seniority,
  type SseJobEvent,
  type TargetRole,
} from '@codegrill/shared';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Code2,
  ExternalLink,
  Loader2,
  Lock,
  Network,
  Play,
  RotateCcw,
  X,
} from 'lucide-react';
import { API_BASE_URL } from '../lib/api-base';
import { getClientHeaders } from '../lib/client-id';
import { formatApiError, formatNetworkError } from '../lib/error-messages';
import { clearActiveJob, loadActiveJob, saveActiveJob } from '../lib/job-storage';
import {
  COMPANY_STYLE_LABELS,
  INTERVIEW_MODE_LABELS,
  ROLE_LABELS,
  SENIORITY_LABELS,
} from '../lib/labels';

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
const COMPANY_STYLE_OPTIONS: CompanyStyle[] = [
  'general',
  'bytedance',
  'ali_meituan',
  'tencent',
  'faang_en',
];
const SENIORITY_OPTIONS: Seniority[] = ['intern', 'junior', 'senior'];
const INTERVIEW_MODE_OPTIONS: InterviewMode[] = ['practice', 'realistic'];

const COMPANY_STYLE_SHORT_LABELS: Record<CompanyStyle, string> = {
  general: '通用大厂',
  bytedance: '字节',
  ali_meituan: '阿里/美团',
  tencent: '腾讯',
  faang_en: '海外英文面',
};

const STAGE_LABELS: Record<InterviewJobStage, string> = {
  metadata_gate: '1. 核验仓库信息',
  fetching_tree: '2. 扫描目录结构',
  filtering_noise: '3. 过滤构建与依赖文件',
  scoring_and_graph: '4. 识别核心业务模块',
  extracting_ast: '5. 分析关键函数与调用关系',
  generating_first_turn: '6. 生成第 1 轮面试题',
};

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
  companyStyle?: CompanyStyle;
  seniority?: Seniority;
  interviewMode?: InterviewMode;
  maxTurns?: InterviewRounds;
  focusNote?: string;
  enableIntroRound?: boolean;
  skipPat?: boolean;
}

function normalizeGitHubInputUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return trimmed;
  if (/^(?:www\.)?github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+/i.test(trimmed)) {
    return `https://${trimmed.replace(/^www\./i, '')}`;
  }
  return trimmed;
}

function updateJobUrlParam(jobId: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    const url = new URL(window.location.href);
    if (jobId) {
      url.searchParams.set('job', jobId);
    } else {
      url.searchParams.delete('job');
    }
    window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
  } catch {
    // Ignore history API restrictions.
  }
}

export default function HomePage() {
  const router = useRouter();
  const [repoUrl, setRepoUrl] = useState('');
  const [showPrivateAccess, setShowPrivateAccess] = useState(false);
  const [githubPat, setGithubPat] = useState('');
  const [targetRole, setTargetRole] = useState<TargetRole>('fullstack');
  const [strictness, setStrictness] = useState<InterviewStrictness>('standard');
  const [companyStyle, setCompanyStyle] = useState<CompanyStyle>('general');
  const [seniority, setSeniority] = useState<Seniority>('junior');
  const [interviewMode, setInterviewMode] = useState<InterviewMode>('practice');
  const [enableIntroRound, setEnableIntroRound] = useState(true);
  const [showAdvancedPrefs, setShowAdvancedPrefs] = useState(false);
  const [maxTurns, setMaxTurns] = useState<InterviewRounds>(6);
  const [focusNote, setFocusNote] = useState('');
  const [showFocusNote, setShowFocusNote] = useState(false);
  const [jdText, setJdText] = useState('');
  const [status, setStatus] = useState<
    'idle' | 'loading-interview' | 'loading-analyze' | 'success' | 'error'
  >('idle');
  const [lastAction, setLastAction] = useState<'interview' | 'analyze' | null>(null);
  const [jobProgress, setJobProgress] = useState<JobProgressItem[]>([]);
  const [resumedNotice, setResumedNotice] = useState(false);
  const [resumedMetaMissing, setResumedMetaMissing] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [errorRetryable, setErrorRetryable] = useState(true);
  const [result, setResult] = useState<RepoAnalysisResult | null>(null);

  const jobAbortRef = useRef<AbortController | null>(null);
  const activeJobIdRef = useRef<string | null>(null);
  const retryTimerRef = useRef<number | null>(null);

  const clearPendingTimer = useCallback(() => {
    if (retryTimerRef.current !== null) {
      window.clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
  }, []);

  const clearActiveJobState = useCallback(() => {
    clearPendingTimer();
    clearActiveJob();
    activeJobIdRef.current = null;
    updateJobUrlParam(null);
  }, [clearPendingTimer]);

  const subscribeToJob = useCallback(
    async (
      jobId: string,
      options?: { isResume?: boolean; retryAttempt?: number; fallbackToStartOnNotFound?: boolean },
    ): Promise<'completed' | 'failed' | 'not_found' | 'aborted' | 'disconnected'> => {
      const retryAttempt = options?.retryAttempt ?? 0;
      clearPendingTimer();
      jobAbortRef.current?.abort();
      const controller = new AbortController();
      jobAbortRef.current = controller;

      try {
        const snapshotRes = await fetch(
          `${API_BASE_URL}/api/interviews/jobs/${encodeURIComponent(jobId)}`,
          { signal: controller.signal },
        );
        if (controller.signal.aborted) return 'aborted';

        if (snapshotRes.status === 404) {
          clearActiveJobState();
          setResumedNotice(false);
          setResumedMetaMissing(false);
          if (options?.fallbackToStartOnNotFound) {
            return 'not_found';
          }
          setStatus('error');
          setErrorRetryable(false);
          setErrorMessage('上次的仓库解析任务已过期或中断，请重新填写并点击开始。');
          return 'not_found';
        }

        if (snapshotRes.ok) {
          const snapshot = (await snapshotRes.json()) as InterviewJobSnapshot;
          if (controller.signal.aborted) return 'aborted';

          if (snapshot.stages.length > 0) {
            setJobProgress(
              snapshot.stages.map((item) => ({
                stage: item.stage,
                message: item.message,
                elapsedMs: item.elapsedMs,
              })),
            );
          }

          if (snapshot.status === 'completed' && snapshot.sessionId) {
            clearActiveJobState();
            router.push(`/sessions/${snapshot.sessionId}`);
            return 'completed';
          }

          if (snapshot.status === 'failed') {
            clearActiveJobState();
            setResumedNotice(false);
            setResumedMetaMissing(false);
            setStatus('error');
            setErrorRetryable(
              snapshot.error?.code === 'GITHUB_RATE_LIMITED' ||
                snapshot.error?.code === 'INTERNAL_ERROR' ||
                snapshot.error?.code === 'QUOTA_EXCEEDED',
            );
            setErrorMessage(
              formatApiError(
                snapshot.error
                  ? {
                      code: snapshot.error.code as ApiErrorPayload['code'],
                      message: snapshot.error.message,
                    }
                  : null,
                500,
                '解析仓库',
                snapshot.error?.details,
              ),
            );
            return 'failed';
          }
        }

        const streamRes = await fetch(
          `${API_BASE_URL}/api/interviews/jobs/${encodeURIComponent(jobId)}/stream`,
          { signal: controller.signal },
        );
        if (controller.signal.aborted) return 'aborted';

        if (!streamRes.ok || !streamRes.body) {
          throw new Error(`Stream unavailable: ${streamRes.status}`);
        }

        const reader = streamRes.body.getReader();
        const decoder = new TextDecoder('utf-8');
        let buffer = '';

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (controller.signal.aborted) return 'aborted';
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
              clearActiveJobState();
              router.push(`/sessions/${evt.sessionId}`);
              return 'completed';
            } else if (evt.type === 'job_error') {
              clearActiveJobState();
              setResumedNotice(false);
              setResumedMetaMissing(false);
              setStatus('error');
              setErrorRetryable(
                evt.code === 'GITHUB_RATE_LIMITED' ||
                  evt.code === 'INTERNAL_ERROR' ||
                  evt.code === 'QUOTA_EXCEEDED',
              );
              setErrorMessage(
                formatApiError(
                  { code: evt.code as ApiErrorPayload['code'], message: evt.message },
                  500,
                  '解析仓库',
                  evt.details,
                ),
              );
              return 'failed';
            }
          }
        }

        if (controller.signal.aborted) return 'aborted';
        throw new Error('SSE stream ended before completion');
      } catch (err) {
        if (controller.signal.aborted || (err instanceof Error && err.name === 'AbortError')) {
          return 'aborted';
        }

        if (retryAttempt < 2) {
          const delayMs = (retryAttempt + 1) * 1000;
          await new Promise<void>((resolve) => {
            retryTimerRef.current = window.setTimeout(() => {
              retryTimerRef.current = null;
              resolve();
            }, delayMs);
          });
          if (controller.signal.aborted) return 'aborted';
          setResumedNotice(true);
          return subscribeToJob(jobId, {
            isResume: true,
            retryAttempt: retryAttempt + 1,
          });
        }

        setStatus('error');
        setErrorRetryable(true);
        setErrorMessage('解析进度连接意外中断，请点击「重试」恢复进度或重新发起。');
        return 'disconnected';
      }
    },
    [clearActiveJobState, clearPendingTimer, router],
  );

  useEffect(() => {
    const urlJobId = new URLSearchParams(window.location.search).get('job')?.trim() || null;
    const saved = loadActiveJob();
    const pendingJobId = urlJobId || saved?.jobId || null;

    if (pendingJobId) {
      if (saved && saved.jobId === pendingJobId) {
        setRepoUrl(saved.repoUrl);
        setTargetRole(saved.targetRole);
        setStrictness(saved.strictness);
        setCompanyStyle(saved.companyStyle ?? 'general');
        setSeniority(saved.seniority ?? 'junior');
        setInterviewMode(saved.interviewMode ?? 'practice');
        setMaxTurns(saved.maxTurns);
        setFocusNote(saved.focusNote);
        setJdText(saved.jdText);
        setShowFocusNote(Boolean(saved.focusNote.trim()));
        setResumedMetaMissing(false);
      } else {
        setResumedMetaMissing(true);
      }
      setLastAction('interview');
      setStatus('loading-interview');
      setResumedNotice(true);
      setErrorMessage('');
      activeJobIdRef.current = pendingJobId;
      updateJobUrlParam(pendingJobId);
      void subscribeToJob(pendingJobId, { isResume: true, retryAttempt: 0 });
    }

    return () => {
      clearPendingTimer();
      jobAbortRef.current?.abort();
    };
  }, [clearPendingTimer, subscribeToJob]);

  const validateInput = (override?: StartOverride) => {
    const normalizedRepoUrl = normalizeGitHubInputUrl(override?.repoUrl ?? repoUrl);
    if (!override?.repoUrl && normalizedRepoUrl !== repoUrl) {
      setRepoUrl(normalizedRepoUrl);
    }
    const parsed = CreateInterviewRequestSchema.safeParse({
      repoUrl: normalizedRepoUrl,
      targetRole: override?.targetRole ?? targetRole,
      strictness: override?.strictness ?? strictness,
      companyStyle: override?.companyStyle ?? companyStyle,
      seniority: override?.seniority ?? seniority,
      interviewMode: override?.interviewMode ?? interviewMode,
      maxTurns: override?.maxTurns ?? maxTurns,
      focusNote: override?.focusNote ?? focusNote,
      jdText: override?.jdText ?? jdText,
      enableIntroRound: override?.enableIntroRound ?? enableIntroRound,
    });
    if (!parsed.success) {
      setStatus('error');
      setErrorRetryable(false);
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

    clearPendingTimer();
    jobAbortRef.current?.abort();
    clearActiveJobState();

    setStatus('loading-interview');
    setResumedNotice(false);
    setResumedMetaMissing(false);
    setErrorMessage('');
    setErrorRetryable(true);
    setResult(null);
    setJobProgress([]);

    try {
      const ephemeralPat = override?.skipPat ? '' : githubPat.trim();
      const createRes = await fetch(`${API_BASE_URL}/api/interviews/jobs`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...getClientHeaders(),
          ...(ephemeralPat ? { 'x-github-token': ephemeralPat } : {}),
        },
        body: JSON.stringify(data),
      });

      if (!createRes.ok) {
        const errBody = (await createRes.json().catch(() => null)) as ApiErrorPayload | null;
        setStatus('error');
        setErrorRetryable(createRes.status >= 500 || createRes.status === 429);
        setErrorMessage(
          formatApiError(errBody, createRes.status, '创建面试任务', errBody?.details),
        );
        return;
      }

      if (ephemeralPat) {
        setGithubPat('');
      }
      const { jobId } = (await createRes.json()) as { jobId: string };
      saveActiveJob({
        jobId,
        repoUrl: data.repoUrl,
        targetRole: data.targetRole,
        strictness: data.strictness,
        companyStyle: data.companyStyle,
        seniority: data.seniority,
        interviewMode: data.interviewMode,
        maxTurns: data.maxTurns,
        focusNote: data.focusNote,
        jdText: data.jdText,
        createdAt: Date.now(),
      });
      activeJobIdRef.current = jobId;
      updateJobUrlParam(jobId);

      await subscribeToJob(jobId, { isResume: false, retryAttempt: 0 });
    } catch {
      setStatus('error');
      setErrorRetryable(true);
      setErrorMessage(formatNetworkError('interview'));
    }
  };

  const handleCancelJob = () => {
    jobAbortRef.current?.abort();
    clearActiveJobState();
    setStatus('idle');
    setJobProgress([]);
    setResumedNotice(false);
    setResumedMetaMissing(false);
    setErrorMessage('');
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
      const ephemeralPat = githubPat.trim();
      const response = await fetch(`${API_BASE_URL}/api/repos/analyze`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(ephemeralPat ? { 'x-github-token': ephemeralPat } : {}),
        },
        body: JSON.stringify({
          repoUrl: data.repoUrl,
          targetRole: data.targetRole,
          jdText: data.jdText,
        }),
      });

      if (!response.ok) {
        const errBody = (await response.json().catch(() => null)) as ApiErrorPayload | null;
        setStatus('error');
        setErrorRetryable(response.status >= 500 || response.status === 429);
        setErrorMessage(
          formatApiError(errBody, response.status, '预览代码索引', errBody?.details),
        );
        return;
      }

      const analyzed = (await response.json()) as RepoAnalysisResult;
      setResult(analyzed);
      setStatus('success');
    } catch {
      setStatus('error');
      setErrorRetryable(true);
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
      companyStyle,
      seniority,
      interviewMode,
      maxTurns,
      focusNote,
      enableIntroRound: false,
      skipPat: true,
    });
  };

  const handleRetry = () => {
    if (lastAction === 'analyze') {
      void handleAnalyzeOnly();
      return;
    }

    const pendingJobId = activeJobIdRef.current;
    if (pendingJobId) {
      setStatus('loading-interview');
      setErrorMessage('');
      setResumedNotice(true);
      void subscribeToJob(pendingJobId, {
        isResume: true,
        retryAttempt: 0,
        fallbackToStartOnNotFound: true,
      }).then((outcome) => {
        if (outcome === 'not_found') {
          const parsed = CreateInterviewRequestSchema.safeParse({
            repoUrl,
            targetRole,
            strictness,
            companyStyle,
            seniority,
            interviewMode,
            maxTurns,
            focusNote,
            jdText,
            enableIntroRound,
          });
          if (parsed.success) {
            void startInterview();
          } else {
            setStatus('error');
            setErrorRetryable(false);
            setErrorMessage('上次的仓库解析任务已过期，请检查仓库链接与 JD 后重新发起。');
          }
        }
      });
      return;
    }

    void startInterview();
  };

  const isLoading = status === 'loading-interview' || status === 'loading-analyze';
  const focusVisible = showFocusNote || focusNote.trim().length > 0;
  const hasCustomPrefs =
    companyStyle !== 'general' || seniority !== 'junior' || interviewMode !== 'practice';
  const activePrefsSummary = [
    companyStyle !== 'general' ? COMPANY_STYLE_SHORT_LABELS[companyStyle] : null,
    seniority !== 'junior' ? SENIORITY_LABELS[seniority] : null,
    interviewMode !== 'practice' ? INTERVIEW_MODE_LABELS[interviewMode] : null,
  ]
    .filter((item): item is string => Boolean(item))
    .join(' · ');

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
          <form onSubmit={handleStartInterview} noValidate>
            <div className="mb-4">
              <label className="mb-1.5 block text-xs font-medium text-zinc-300" htmlFor="repoUrl">
                GitHub 仓库链接
              </label>
              <input
                id="repoUrl"
                type="text"
                inputMode="url"
                value={repoUrl}
                onChange={(e) => setRepoUrl(e.target.value)}
                onBlur={() => setRepoUrl((prev) => normalizeGitHubInputUrl(prev))}
                placeholder="https://github.com/owner/repo 或 github.com/owner/repo"
                className="w-full rounded-lg border border-white/[0.08] bg-[var(--bg-elevated)] px-3.5 py-2.5 font-mono text-sm text-zinc-100 placeholder:text-zinc-500 transition-colors duration-150 focus:border-blue-400/60 focus:outline-none focus:ring-2 focus:ring-blue-400/20"
              />
              <div className="mt-2">
                <button
                  type="button"
                  onClick={() => setShowPrivateAccess((prev) => !prev)}
                  className="inline-flex items-center gap-1.5 text-xs text-zinc-400 transition-colors duration-150 hover:text-zinc-200"
                >
                  {showPrivateAccess || githubPat.trim().length > 0 ? (
                    <ChevronDown className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5" />
                  )}
                  <Lock className="h-3 w-3" />
                  私有仓库访问（选填）
                  {githubPat.trim().length > 0 && (
                    <span className="rounded border border-emerald-500/35 bg-emerald-500/10 px-1.5 py-0.5 font-mono text-[10px] text-emerald-300">
                      已填写
                    </span>
                  )}
                </button>
                {(showPrivateAccess || githubPat.trim().length > 0) && (
                  <div className="mt-2 space-y-2 rounded-lg border border-white/[0.08] bg-[var(--bg-elevated)] p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label htmlFor="githubPat" className="text-[11px] font-medium text-zinc-300">
                        只读 Fine-grained PAT（仅内存使用，用完即焚）
                      </label>
                      <a
                        href="https://github.com/settings/personal-access-tokens/new"
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-[11px] text-blue-400 transition-colors duration-150 hover:text-blue-300 hover:underline"
                      >
                        去 GitHub 创建只读 PAT
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        id="githubPat"
                        type="password"
                        autoComplete="off"
                        spellCheck={false}
                        value={githubPat}
                        onChange={(e) => setGithubPat(e.target.value)}
                        placeholder="粘贴 github_pat_...（不写入浏览器存储或日志）"
                        className="w-full rounded-md border border-white/[0.08] bg-[var(--bg-surface)] px-3 py-1.5 font-mono text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-blue-400/60 focus:outline-none focus:ring-2 focus:ring-blue-400/20"
                      />
                      {githubPat && (
                        <button
                          type="button"
                          onClick={() => setGithubPat('')}
                          className="shrink-0 rounded-md border border-white/[0.1] bg-white/[0.03] px-2.5 py-1.5 text-[11px] text-zinc-400 transition-colors duration-150 hover:bg-white/[0.07] hover:text-zinc-100"
                        >
                          清空
                        </button>
                      )}
                    </div>
                    <p className="text-[11px] leading-relaxed text-zinc-500">
                      权限提示：仅勾选目标仓库 + <code className="text-zinc-300">Contents: Read-only</code>（建议 7 天过期）。令牌不会进入 URL、共享缓存、数据库或本地存储；预览索引时暂存于页面内存，开始面试后立即销毁。
                    </p>
                  </div>
                )}
              </div>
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

            <div className="mb-5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5">
                <button
                  type="button"
                  onClick={() => setShowAdvancedPrefs((prev) => !prev)}
                  className="inline-flex items-center gap-1.5 text-xs text-zinc-400 transition-colors duration-150 hover:text-zinc-200"
                >
                  {showAdvancedPrefs ? (
                    <ChevronDown className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5" />
                  )}
                  大厂风格与职级（选填）
                  {hasCustomPrefs && (
                    <span className="rounded border border-blue-400/35 bg-blue-500/10 px-1.5 py-0.5 text-[10px] text-blue-300">
                      {activePrefsSummary}
                    </span>
                  )}
                </button>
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
              </div>

              {showAdvancedPrefs && (
                <div className="space-y-2.5 rounded-lg border border-white/[0.08] bg-[var(--bg-elevated)] p-3">
                  <div>
                    <span className="mb-1.5 block text-[11px] font-medium text-zinc-400">
                      大厂风格
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {COMPANY_STYLE_OPTIONS.map((style) => (
                        <button
                          key={style}
                          type="button"
                          onClick={() => setCompanyStyle(style)}
                          className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors duration-150 ${
                            companyStyle === style
                              ? 'bg-white/[0.12] text-zinc-50 ring-1 ring-white/[0.18]'
                              : 'border border-white/[0.06] bg-white/[0.02] text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-200'
                          }`}
                        >
                          {COMPANY_STYLE_LABELS[style]}
                        </button>
                      ))}
                    </div>
                    {companyStyle === 'faang_en' && (
                      <p className="mt-1.5 text-[11px] text-sky-300/90">
                        已切换为海外大厂英文面：全程使用英文提问、评估与 STAR 报告，侧重 Clarify / Trade-off / Testability。
                      </p>
                    )}
                  </div>

                  <div className="grid gap-2.5 sm:grid-cols-2">
                    <div>
                      <span className="mb-1.5 block text-[11px] font-medium text-zinc-400">
                        目标职级
                      </span>
                      <div className="grid grid-cols-3 gap-1 rounded-lg border border-white/[0.08] bg-[var(--bg-surface)] p-1">
                        {SENIORITY_OPTIONS.map((tier) => (
                          <button
                            key={tier}
                            type="button"
                            onClick={() => setSeniority(tier)}
                            className={`rounded-md px-1.5 py-1 text-[11px] font-medium transition-colors duration-150 ${
                              seniority === tier
                                ? 'bg-white/[0.10] text-zinc-50 ring-1 ring-white/[0.14]'
                                : 'text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200'
                            }`}
                          >
                            {SENIORITY_LABELS[tier]}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <span className="mb-1.5 block text-[11px] font-medium text-zinc-400">
                        面试模式
                      </span>
                      <div className="grid grid-cols-2 gap-1 rounded-lg border border-white/[0.08] bg-[var(--bg-surface)] p-1">
                        {INTERVIEW_MODE_OPTIONS.map((mode) => (
                          <button
                            key={mode}
                            type="button"
                            onClick={() => setInterviewMode(mode)}
                            className={`rounded-md px-1.5 py-1 text-[11px] font-medium transition-colors duration-150 ${
                              interviewMode === mode
                                ? 'bg-white/[0.10] text-zinc-50 ring-1 ring-white/[0.14]'
                                : 'text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200'
                            }`}
                          >
                            {INTERVIEW_MODE_LABELS[mode]}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                  <label className="flex cursor-pointer items-center gap-2 border-t border-white/[0.06] pt-2 text-[11px] text-zinc-300">
                    <input
                      type="checkbox"
                      checked={enableIntroRound}
                      onChange={(e) => setEnableIntroRound(e.target.checked)}
                      className="h-3.5 w-3.5 rounded border-white/20 bg-[var(--bg-surface)] accent-zinc-100"
                    />
                    <span>开启第 0 轮项目开场自述（选填暖场，示例「一键开面」默认直达第 1 问）</span>
                  </label>
                </div>
              )}

              {focusVisible && (
                <input
                  id="focusNote"
                  type="text"
                  maxLength={500}
                  value={focusNote}
                  onChange={(e) => setFocusNote(e.target.value)}
                  placeholder="例如：我主要负责缓存与鉴权模块，请重点追问并发一致性"
                  className="w-full rounded-lg border border-white/[0.08] bg-[var(--bg-elevated)] px-3.5 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 transition-colors duration-150 focus:border-blue-400/60 focus:outline-none focus:ring-2 focus:ring-blue-400/20"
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

            {status === 'loading-interview' && (
              <div className="mt-4 space-y-2.5 rounded-lg border border-white/[0.08] bg-[var(--bg-elevated)] p-4 font-mono text-xs">
                <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-2.5">
                  <span className="inline-flex items-center gap-2 text-zinc-200">
                    <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-zinc-300" />
                    {resumedNotice
                      ? resumedMetaMissing
                        ? '正在跨标签恢复解析任务（完成后自动跳转）…'
                        : '已自动恢复上次未完成的解析进度'
                      : '正在解析仓库并准备首轮问题…'}
                  </span>
                  <button
                    type="button"
                    onClick={handleCancelJob}
                    className="inline-flex shrink-0 items-center gap-1 rounded-md border border-white/[0.1] bg-white/[0.03] px-2 py-0.5 text-[11px] text-zinc-400 transition-colors duration-150 hover:bg-white/[0.07] hover:text-zinc-100"
                  >
                    <X className="h-3 w-3" />
                    取消
                  </button>
                </div>
                {jobProgress.length > 0 ? (
                  jobProgress.map((item, idx) => {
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
                  })
                ) : (
                  <p className="font-sans text-[11px] text-zinc-500">
                    正在连接解析任务流，刷新页面也可自动恢复当前进度…
                  </p>
                )}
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
                {errorRetryable && (
                  <button
                    type="button"
                    onClick={handleRetry}
                    disabled={isLoading}
                    className="inline-flex shrink-0 items-center gap-1 rounded-md border border-red-400/40 bg-red-500/10 px-2.5 py-1 text-[11px] font-medium text-red-100 transition-colors duration-150 hover:bg-red-500/20 disabled:opacity-50"
                  >
                    <RotateCcw className="h-3 w-3" />
                    重试
                  </button>
                )}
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
                {result.isPrivateRepo && (
                  <span className="inline-flex items-center gap-1 rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 font-sans text-[11px] font-medium text-amber-200">
                    <Lock className="h-3 w-3" />
                    私有仓库
                  </span>
                )}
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

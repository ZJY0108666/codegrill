'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  CreateInterviewRequestSchema,
  REPO_LIMITS,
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
  FileCode2,
  GitBranch,
  History,
  Loader2,
  Network,
  Play,
  ShieldCheck,
  Terminal,
} from 'lucide-react';
import { getClientHeaders } from '../lib/client-id';
import { ROLE_LABELS } from '../lib/labels';

const SAMPLE_REPOS: Array<{ label: string; url: string; role: TargetRole; jd: string }> = [
  {
    label: 'vercel/swr (TS 前端)',
    url: 'https://github.com/vercel/swr',
    role: 'frontend',
    jd: '负责前端核心架构设计与性能优化，深入理解 React Hooks、TypeScript 类型系统、并发请求去重与客户端缓存状态机。',
  },
  {
    label: 'pallets/flask (Python 后端)',
    url: 'https://github.com/pallets/flask',
    role: 'backend',
    jd: '负责 Web 后端服务开发与框架维护，熟悉 HTTP 路由调度、中间件机制、上下文管理及异常边界处理。',
  },
  {
    label: 'gin-gonic/gin (Go 后端)',
    url: 'https://github.com/gin-gonic/gin',
    role: 'backend',
    jd: '负责高并发 API 服务开发，熟悉 Go 语言接口设计、路由树实现、中间件责任链以及内存与性能调优。',
  },
  {
    label: 'dtolnay/anyhow (Rust 后端)',
    url: 'https://github.com/dtolnay/anyhow',
    role: 'backend',
    jd: '负责 Rust 基础库与高可靠后端服务研发，深入理解错误处理、Trait 抽象、内存布局与零成本封装。',
  },
];

const STRICTNESS_OPTIONS: Array<{ value: InterviewStrictness; label: string; hint: string }> = [
  { value: 'gentle', label: '引导型', hint: '友好启发' },
  { value: 'standard', label: '常规技术面', hint: '标准深挖' },
  { value: 'pressure', label: '压力深挖型', hint: '直戳漏洞' },
];

const ROUND_OPTIONS: InterviewRounds[] = [4, 6, 8];

const PIPELINE_STEPS = [
  {
    step: '01',
    title: '准入门禁与 SSRF 拦截',
    desc: `仅放行 HTTPS github.com 公开仓库；硬限制 ≤ ${REPO_LIMITS.maxSizeKb / 1024}MB、≤ ${REPO_LIMITS.maxFiles} 文件。`,
  },
  {
    step: '02',
    title: 'Import Graph + AST 骨架',
    desc: '过滤噪音 → 跨文件扇入度 + JD 打分选 Top 12 枢纽文件 → 提取 Repo Map（≤ 4k tokens）。',
  },
  {
    step: '03',
    title: '自适应连环深挖追问',
    desc: '先评估回答深度，含糊则锁定同一段代码再追问（最多连追 2 轮），配合真行号高亮定位。',
  },
  {
    step: '04',
    title: '盲区诊断与 STAR 改写',
    desc: '支持刷新恢复、历史二刷对比、代码证据归因盲区报告与 Markdown 一键导出。',
  },
];

const STAGE_LABELS: Record<InterviewJobStage, string> = {
  metadata_gate: '1. 元数据与体积门禁',
  fetching_tree: '2. 拉取 Git Trees',
  filtering_noise: '3. 噪音资源过滤',
  scoring_and_graph: '4. Import Graph 与打分',
  extracting_ast: '5. AST 骨架与裁剪',
  generating_first_turn: '6. 生成第 1 轮追问',
};

const API_BASE_URL = (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001').replace(/\/$/, '');

interface JobProgressItem {
  stage: InterviewJobStage;
  message: string;
  elapsedMs: number;
}

export default function HomePage() {
  const router = useRouter();
  const [repoUrl, setRepoUrl] = useState('');
  const [targetRole, setTargetRole] = useState<TargetRole>('fullstack');
  const [strictness, setStrictness] = useState<InterviewStrictness>('standard');
  const [maxTurns, setMaxTurns] = useState<InterviewRounds>(6);
  const [focusNote, setFocusNote] = useState('');
  const [jdText, setJdText] = useState('');
  const [status, setStatus] = useState<
    'idle' | 'loading-interview' | 'loading-analyze' | 'success' | 'error'
  >('idle');
  const [jobProgress, setJobProgress] = useState<JobProgressItem[]>([]);
  const [errorMessage, setErrorMessage] = useState('');
  const [result, setResult] = useState<RepoAnalysisResult | null>(null);
  const [showRepoMap, setShowRepoMap] = useState(false);

  const validateInput = () => {
    const parsed = CreateInterviewRequestSchema.safeParse({
      repoUrl,
      targetRole,
      strictness,
      maxTurns,
      focusNote,
      jdText,
    });
    if (!parsed.success) {
      setStatus('error');
      setResult(null);
      setErrorMessage(parsed.error.issues[0]?.message ?? '输入校验未通过，请检查填写内容。');
      return null;
    }
    return parsed.data;
  };

  const handleStartInterview = async (event: React.FormEvent) => {
    event.preventDefault();
    const data = validateInput();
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
        setErrorMessage(
          errBody?.message || `创建解析任务失败（HTTP ${createRes.status}），请稍后重试。`,
        );
        return;
      }

      const { jobId } = (await createRes.json()) as { jobId: string };
      const streamRes = await fetch(`${API_BASE_URL}/api/interviews/jobs/${jobId}/stream`);
      if (!streamRes.ok || !streamRes.body) {
        setStatus('error');
        setErrorMessage('无法订阅异步解析进度流，请稍后重试。');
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
            setErrorMessage(evt.message);
            return;
          }
        }
      }
    } catch {
      setStatus('error');
      setErrorMessage(
        `无法连接到本地 API（${API_BASE_URL}）。请先运行 pnpm dev:api 启动后端服务后重试。`,
      );
    }
  };

  const handleAnalyzeOnly = async () => {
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
        setErrorMessage(
          errBody?.message || `解析请求失败（HTTP ${response.status}），请确认后端服务状态。`,
        );
        return;
      }

      const analyzed = (await response.json()) as RepoAnalysisResult;
      setResult(analyzed);
      setStatus('success');
      setShowRepoMap(false);
    } catch {
      setStatus('error');
      setErrorMessage(
        `无法连接到本地解析 API（${API_BASE_URL}）。请先运行 pnpm dev:api 启动后端服务后重试。`,
      );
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

  const isLoading = status === 'loading-interview' || status === 'loading-analyze';

  return (
    <main className="mx-auto max-w-6xl px-6 py-12">
      <header className="mb-10 flex flex-col gap-4 border-b border-slate-800 pb-8 md:flex-row md:items-end md:justify-between">
        <div>
          <div className="mb-3 inline-flex items-center gap-2 rounded border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 font-mono text-xs text-emerald-300">
            <Terminal className="h-3.5 w-3.5" />
            v1.0 · 支持 TS / JS / Python / Go / Java / Rust · 零代码执行
          </div>
          <h1 className="text-3xl font-semibold tracking-tight text-slate-50 md:text-4xl">
            CodeGrill
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-400 md:text-base">
            基于真实公开 GitHub 仓库的硬核 AI 模拟面试官。不问通用八股，只盯着你某一行真实代码与
            回答漏洞连环深挖。
          </p>
        </div>
        <div className="flex items-center gap-3 font-mono text-xs text-slate-400">
          <Link
            href="/history"
            className="inline-flex items-center gap-1.5 rounded border border-slate-700 bg-slate-900 px-3 py-1.5 text-slate-200 transition hover:border-emerald-500/60"
          >
            <History className="h-3.5 w-3.5" />
            历史记录
          </Link>
          <span className="hidden items-center gap-1.5 sm:inline-flex">
            <ShieldCheck className="h-4 w-4 text-emerald-400" />
            纯静态只读解析
          </span>
        </div>
      </header>

      <section className="grid gap-8 lg:grid-cols-12">
        <form
          onSubmit={handleStartInterview}
          className="rounded-lg border border-slate-800 bg-[#11161f] p-6 lg:col-span-7"
        >
          <div className="mb-5 flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-base font-medium text-slate-100">
              <GitBranch className="h-4 w-4 text-slate-400" />
              配置你的模拟面试
            </h2>
            <span className="font-mono text-xs text-slate-500">实时流式解析 · 支持刷新恢复</span>
          </div>

          <div className="mb-4 flex flex-wrap gap-2">
            {SAMPLE_REPOS.map((sample) => (
              <button
                key={sample.url}
                type="button"
                onClick={() => applySample(sample)}
                className="rounded border border-slate-700 bg-slate-900/70 px-2.5 py-1 font-mono text-xs text-slate-300 transition hover:border-emerald-500/50 hover:text-emerald-300"
              >
                {sample.label}
              </button>
            ))}
          </div>

          <label className="mb-1.5 block text-xs font-medium text-slate-300" htmlFor="repoUrl">
            公开 GitHub 仓库链接
          </label>
          <input
            id="repoUrl"
            type="url"
            value={repoUrl}
            onChange={(e) => setRepoUrl(e.target.value)}
            placeholder="https://github.com/owner/repo"
            className="mb-4 w-full rounded border border-slate-700 bg-[#0b0e14] px-3 py-2 font-mono text-sm text-slate-100 placeholder:text-slate-600 focus:border-emerald-500 focus:outline-none"
          />

          <div className="mb-4 grid gap-4 sm:grid-cols-2">
            <div>
              <span className="mb-1.5 block text-xs font-medium text-slate-300">目标方向</span>
              <div className="grid grid-cols-3 gap-1.5">
                {(['frontend', 'backend', 'fullstack'] as const).map((role) => (
                  <button
                    key={role}
                    type="button"
                    onClick={() => setTargetRole(role)}
                    className={`rounded border px-2 py-1.5 text-xs transition ${
                      targetRole === role
                        ? 'border-emerald-500 bg-emerald-500/15 text-emerald-300'
                        : 'border-slate-700 bg-[#0b0e14] text-slate-400 hover:border-slate-600'
                    }`}
                  >
                    {ROLE_LABELS[role]}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <span className="mb-1.5 block text-xs font-medium text-slate-300">面试轮数</span>
              <div className="grid grid-cols-3 gap-1.5">
                {ROUND_OPTIONS.map((rounds) => (
                  <button
                    key={rounds}
                    type="button"
                    onClick={() => setMaxTurns(rounds)}
                    className={`rounded border px-2 py-1.5 font-mono text-xs transition ${
                      maxTurns === rounds
                        ? 'border-emerald-500 bg-emerald-500/15 text-emerald-300'
                        : 'border-slate-700 bg-[#0b0e14] text-slate-400 hover:border-slate-600'
                    }`}
                  >
                    {rounds} 轮
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="mb-4">
            <span className="mb-1.5 block text-xs font-medium text-slate-300">面试严格度</span>
            <div className="grid grid-cols-3 gap-2">
              {STRICTNESS_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setStrictness(opt.value)}
                  className={`rounded border px-2.5 py-2 text-left transition ${
                    strictness === opt.value
                      ? 'border-violet-500/70 bg-violet-500/15 text-violet-200'
                      : 'border-slate-700 bg-[#0b0e14] text-slate-400 hover:border-slate-600'
                  }`}
                >
                  <div className="text-xs font-medium">{opt.label}</div>
                  <div className="text-[10px] text-slate-500">{opt.hint}</div>
                </button>
              ))}
            </div>
          </div>

          <label className="mb-1.5 block text-xs font-medium text-slate-300" htmlFor="jdText">
            目标岗位 JD（20 ~ 8,000 字）
          </label>
          <textarea
            id="jdText"
            rows={4}
            value={jdText}
            onChange={(e) => setJdText(e.target.value)}
            placeholder="粘贴招聘 JD 中的岗位职责与任职要求，用于核心文件相关性打分与追问侧重..."
            className="mb-1.5 w-full resize-none rounded border border-slate-700 bg-[#0b0e14] px-3 py-2 text-sm text-slate-100 placeholder:text-slate-600 focus:border-emerald-500 focus:outline-none"
          />
          <div className="mb-4 flex items-center justify-between font-mono text-[11px] text-slate-500">
            <span>
              {jdText.trim().length > 0 && jdText.trim().length < 20 ? (
                <span className="text-amber-300">还差 {20 - jdText.trim().length} 字</span>
              ) : (
                '用于核心文件相关性加权与追问侧重'
              )}
            </span>
            <span className={jdText.length > 7600 ? 'text-amber-300' : undefined}>
              {jdText.length} / 8000
            </span>
          </div>

          <label className="mb-1.5 block text-xs font-medium text-slate-300" htmlFor="focusNote">
            自述 / 重点考察方向（选填，最多 500 字）
          </label>
          <input
            id="focusNote"
            type="text"
            maxLength={500}
            value={focusNote}
            onChange={(e) => setFocusNote(e.target.value)}
            placeholder="例如：我主要负责缓存与鉴权模块，请重点追问并发一致性"
            className="mb-5 w-full rounded border border-slate-700 bg-[#0b0e14] px-3 py-2 text-sm text-slate-100 placeholder:text-slate-600 focus:border-emerald-500 focus:outline-none"
          />

          <div className="flex flex-col gap-2.5 sm:flex-row">
            <button
              type="submit"
              disabled={isLoading}
              className="inline-flex flex-1 items-center justify-center gap-2 rounded bg-emerald-600 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {status === 'loading-interview' ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  异步解析中（见下方实时进度）…
                </>
              ) : (
                <>
                  <Play className="h-4 w-4" />
                  开始 {maxTurns} 轮模拟面试
                </>
              )}
            </button>
            <button
              type="button"
              disabled={isLoading}
              onClick={() => void handleAnalyzeOnly()}
              className="inline-flex items-center justify-center gap-2 rounded border border-slate-700 bg-slate-900 px-4 py-2.5 text-sm font-medium text-slate-200 transition hover:border-slate-500 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {status === 'loading-analyze' ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Code2 className="h-4 w-4" />
              )}
              仅静态解析
            </button>
          </div>

          {status === 'loading-interview' && jobProgress.length > 0 && (
            <div className="mt-4 space-y-2 rounded border border-slate-800 bg-[#0b0e14] p-4 font-mono text-xs">
              {jobProgress.map((item, idx) => {
                const isLast = idx === jobProgress.length - 1;
                return (
                  <div key={item.stage} className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-2">
                      {isLast ? (
                        <Loader2 className="mt-0.5 h-3.5 w-3.5 shrink-0 animate-spin text-sky-400" />
                      ) : (
                        <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
                      )}
                      <div>
                        <span className="text-slate-200">{STAGE_LABELS[item.stage]}</span>
                        <p className="text-[11px] text-slate-500">{item.message}</p>
                      </div>
                    </div>
                    <span className="shrink-0 text-[10px] text-slate-500">{item.elapsedMs}ms</span>
                  </div>
                );
              })}
            </div>
          )}

          {status === 'error' && (
            <div
              role="alert"
              className="mt-4 flex items-start gap-2.5 rounded border border-rose-500/40 bg-rose-500/10 px-3.5 py-3 text-xs leading-relaxed text-rose-200"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
              <p>{errorMessage}</p>
            </div>
          )}

          {status === 'success' && result && (
            <div
              role="status"
              className="mt-4 flex items-center gap-2 rounded border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-200"
            >
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
              <span>
                解析完成：{result.owner}/{result.repo}@{result.commitSha.slice(0, 7)} · 精选{' '}
                {result.indexedFiles.length} 个核心文件 · Repo Map{' '}
                {result.estimatedRepoMapTokens} / {REPO_LIMITS.maxRepoMapTokens} tokens
                {result.cached ? '（命中缓存）' : ''}
              </span>
            </div>
          )}
        </form>

        <aside className="flex flex-col gap-4 lg:col-span-5">
          <div className="rounded-lg border border-slate-800 bg-[#11161f] p-6">
            <h2 className="mb-4 flex items-center gap-2 text-base font-medium text-slate-100">
              <FileCode2 className="h-4 w-4 text-slate-400" />
              四阶段核心管线
            </h2>
            <ol className="space-y-4">
              {PIPELINE_STEPS.map((item) => (
                <li key={item.step} className="flex gap-3">
                  <span className="mt-0.5 font-mono text-xs text-emerald-400">{item.step}</span>
                  <div>
                    <h3 className="text-sm font-medium text-slate-200">{item.title}</h3>
                    <p className="mt-0.5 text-xs leading-relaxed text-slate-400">{item.desc}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>

          <div className="rounded-lg border border-slate-800 bg-[#11161f] p-5 text-xs leading-relaxed text-slate-400">
            <p className="font-mono text-slate-300">安全边界承诺</p>
            <ul className="mt-2 list-disc space-y-1 pl-4">
              <li>绝不执行目标仓库任何代码、依赖安装或构建脚本</li>
              <li>严格 GitHub URL 白名单防 SSRF，禁止内网地址与路径穿越</li>
              <li>源码与用户自述一律放入不可信隔离标签，防 Prompt Injection</li>
            </ul>
          </div>
        </aside>
      </section>

      {result && (
        <section className="mt-8 rounded-lg border border-slate-800 bg-[#11161f] p-6">
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
            <div>
              <h2 className="font-mono text-base font-semibold text-slate-100">
                {result.owner}/{result.repo}
                <span className="ml-2 rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-xs font-normal text-slate-300">
                  {result.defaultBranch}@{result.commitSha.slice(0, 7)}
                </span>
                {result.cached && (
                  <span className="ml-2 rounded border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 text-xs font-normal text-emerald-300">
                    命中缓存
                  </span>
                )}
              </h2>
              <p className="mt-1 font-mono text-xs text-slate-400">
                总文件 {result.totalFiles} → 过滤后 {result.filteredFiles} · 体积{' '}
                {(result.sizeKb / 1024).toFixed(1)} MB · Repo Map {result.estimatedRepoMapTokens}{' '}
                / {REPO_LIMITS.maxRepoMapTokens} tokens
              </p>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {Object.entries(result.languageSummary)
                .sort((a, b) => b[1] - a[1])
                .map(([lang, count]) => (
                  <span
                    key={lang}
                    className="rounded border border-slate-700 bg-[#0b0e14] px-2 py-0.5 font-mono text-xs text-slate-300"
                  >
                    {lang}: {count}
                  </span>
                ))}
            </div>
          </div>

          {result.importHubs && result.importHubs.length > 0 && (
            <div className="mb-5 rounded border border-slate-800 bg-[#0b0e14] p-4">
              <h3 className="mb-2 flex items-center gap-1.5 text-xs font-medium text-slate-200">
                <Network className="h-3.5 w-3.5 text-sky-400" />
                架构依赖枢纽 Top 5（Import Graph 扇入度）
              </h3>
              <div className="flex flex-wrap gap-2 font-mono text-[11px]">
                {result.importHubs.map((hub) => (
                  <span
                    key={hub.path}
                    className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-slate-300"
                  >
                    {hub.path}{' '}
                    <span className="text-sky-300">被引用 {hub.inDegree}</span>{' '}
                    <span className="text-slate-500">· 引用 {hub.outDegree}</span>
                  </span>
                ))}
              </div>
            </div>
          )}

          <h3 className="mb-3 text-sm font-medium text-slate-200">
            Top 核心文件与 AST 符号证据（{result.indexedFiles.length}）
          </h3>
          <div className="grid gap-3 md:grid-cols-2">
            {result.indexedFiles.map((file) => (
              <div
                key={file.path}
                className="rounded border border-slate-800 bg-[#0b0e14] p-4 font-mono text-xs"
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="break-all font-medium text-emerald-300">{file.path}</span>
                  <span className="shrink-0 rounded bg-slate-800 px-1.5 py-0.5 text-[11px] text-slate-300">
                    权重 {file.score}
                  </span>
                </div>
                <p className="mt-1 text-[11px] text-slate-500">
                  {file.language} · {file.lineCount} 行 · {file.scoreReasons.join(' · ')}
                </p>
                {file.symbols.length > 0 ? (
                  <ul className="mt-2.5 space-y-1 border-t border-slate-800/80 pt-2 text-[11px] text-slate-300">
                    {file.symbols.slice(0, 6).map((sym) => (
                      <li key={`${sym.kind}-${sym.name}-${sym.startLine}`} className="truncate">
                        <span className="text-slate-500">
                          [L{sym.startLine}-L{sym.endLine}]
                        </span>{' '}
                        <span className="text-sky-300">{sym.kind}</span> {sym.name}
                      </li>
                    ))}
                    {file.symbols.length > 6 && (
                      <li className="text-slate-500">+ 其余 {file.symbols.length - 6} 个符号</li>
                    )}
                  </ul>
                ) : (
                  <p className="mt-2 text-[11px] text-slate-500">未提取到顶层符号</p>
                )}
              </div>
            ))}
          </div>

          <div className="mt-5">
            <button
              type="button"
              onClick={() => setShowRepoMap((prev) => !prev)}
              className="inline-flex items-center gap-1.5 font-mono text-xs text-slate-300 hover:text-emerald-300"
            >
              {showRepoMap ? (
                <ChevronDown className="h-4 w-4" />
              ) : (
                <ChevronRight className="h-4 w-4" />
              )}
              {showRepoMap ? '收起' : '展开'} Repo Map 原文预览
            </button>
            {showRepoMap && (
              <pre className="mt-3 max-h-96 overflow-auto rounded border border-slate-800 bg-[#0b0e14] p-4 font-mono text-xs leading-relaxed text-slate-300">
                {result.repoMap}
              </pre>
            )}
          </div>
        </section>
      )}
    </main>
  );
}

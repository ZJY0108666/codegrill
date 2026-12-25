'use client';

import { useState } from 'react';
import {
  CreateInterviewRequestSchema,
  REPO_LIMITS,
  type TargetRole,
  parsePublicGitHubUrl,
} from '@codegrill/shared';
import {
  AlertCircle,
  CheckCircle2,
  Code2,
  FileCode2,
  GitBranch,
  ShieldCheck,
  Terminal,
} from 'lucide-react';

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
];

const PIPELINE_STEPS = [
  {
    step: '01',
    title: '准入门禁与 SSRF 拦截',
    desc: `仅放行 HTTPS github.com 公开仓库；硬限制 ≤ ${REPO_LIMITS.maxSizeKb / 1024}MB、≤ ${REPO_LIMITS.maxFiles} 文件。`,
  },
  {
    step: '02',
    title: '四级漏斗与 AST 骨架',
    desc: '过滤噪音文件 → 清单与 JD 打分选 Top 10–15 文件 → 提取 Repo Map（≤ 4k tokens）。',
  },
  {
    step: '03',
    title: '6 轮代码证据追问',
    desc: 'SSE 流式输出，每道追问绑定真实 filePath / symbolName / 行号并通过存在性校验。',
  },
  {
    step: '04',
    title: '盲区诊断与 STAR 改写',
    desc: '生成按代码证据归因的盲区报告及 2~3 条可直接粘贴的简历 STAR 改写，支持 MD 导出。',
  },
];

export default function HomePage() {
  const [repoUrl, setRepoUrl] = useState('');
  const [targetRole, setTargetRole] = useState<TargetRole>('fullstack');
  const [jdText, setJdText] = useState('');
  const [validationState, setValidationState] = useState<{
    status: 'idle' | 'ok' | 'error';
    message: string;
    normalizedUrl?: string;
  }>({ status: 'idle', message: '' });

  const handleValidate = (event: React.FormEvent) => {
    event.preventDefault();
    const parsed = CreateInterviewRequestSchema.safeParse({
      repoUrl,
      targetRole,
      jdText,
    });

    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0]?.message ?? '输入校验未通过，请检查填写内容。';
      setValidationState({ status: 'error', message: firstIssue });
      return;
    }

    const repo = parsePublicGitHubUrl(parsed.data.repoUrl);
    setValidationState({
      status: 'ok',
      normalizedUrl: repo.normalizedUrl,
      message: `校验通过：${repo.owner}/${repo.repo}（${targetRole}）。Phase 1–2 将在此接入异步 AST 解析与 6 轮 SSE 拷打。`,
    });
  };

  const applySample = (sample: (typeof SAMPLE_REPOS)[number]) => {
    setRepoUrl(sample.url);
    setTargetRole(sample.role);
    setJdText(sample.jd);
    setValidationState({ status: 'idle', message: '' });
  };

  return (
    <main className="mx-auto max-w-6xl px-6 py-12">
      <header className="mb-10 flex flex-col gap-4 border-b border-slate-800 pb-8 md:flex-row md:items-end md:justify-between">
        <div>
          <div className="mb-3 inline-flex items-center gap-2 rounded border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 font-mono text-xs text-emerald-300">
            <Terminal className="h-3.5 w-3.5" />
            Phase 0 Preview · 解析与追问引擎将在 Phase 1–2 接入
          </div>
          <h1 className="text-3xl font-semibold tracking-tight text-slate-50 md:text-4xl">
            CodeGrill
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-400 md:text-base">
            基于真实公开 GitHub 仓库的硬核 AI 模拟面试官。不问通用八股，只针对你代码里的真实实现、
            并发与边界取舍追问 6 轮。
          </p>
        </div>
        <div className="flex items-center gap-2 font-mono text-xs text-slate-400">
          <ShieldCheck className="h-4 w-4 text-emerald-400" />
          <span>纯静态只读解析 · 零代码执行</span>
        </div>
      </header>

      <section className="grid gap-8 lg:grid-cols-12">
        <form
          onSubmit={handleValidate}
          className="rounded-lg border border-slate-800 bg-[#11161f] p-6 lg:col-span-7"
        >
          <div className="mb-5 flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-base font-medium text-slate-100">
              <GitBranch className="h-4 w-4 text-slate-400" />
              创建模拟面试（本地实时校验预览）
            </h2>
            <span className="font-mono text-xs text-slate-500">@codegrill/shared</span>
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

          <div className="mb-4">
            <span className="mb-1.5 block text-xs font-medium text-slate-300">目标岗位方向</span>
            <div className="grid grid-cols-3 gap-2">
              {(['frontend', 'backend', 'fullstack'] as const).map((role) => (
                <button
                  key={role}
                  type="button"
                  onClick={() => setTargetRole(role)}
                  className={`rounded border px-3 py-1.5 font-mono text-xs transition ${
                    targetRole === role
                      ? 'border-emerald-500 bg-emerald-500/15 text-emerald-300'
                      : 'border-slate-700 bg-[#0b0e14] text-slate-400 hover:border-slate-600'
                  }`}
                >
                  {role}
                </button>
              ))}
            </div>
          </div>

          <label className="mb-1.5 block text-xs font-medium text-slate-300" htmlFor="jdText">
            目标岗位 JD（20 ~ 8,000 字）
          </label>
          <textarea
            id="jdText"
            rows={5}
            value={jdText}
            onChange={(e) => setJdText(e.target.value)}
            placeholder="粘贴招聘 JD 中的岗位职责与任职要求，用于核心文件相关性打分与追问侧重..."
            className="mb-5 w-full resize-none rounded border border-slate-700 bg-[#0b0e14] px-3 py-2 text-sm text-slate-100 placeholder:text-slate-600 focus:border-emerald-500 focus:outline-none"
          />

          <button
            type="submit"
            className="inline-flex w-full items-center justify-center gap-2 rounded bg-emerald-600 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-emerald-500"
          >
            <Code2 className="h-4 w-4" />
            运行契约校验（Phase 0 Preview）
          </button>

          {validationState.status !== 'idle' && (
            <div
              role="status"
              className={`mt-4 flex items-start gap-2.5 rounded border px-3.5 py-3 text-xs leading-relaxed ${
                validationState.status === 'ok'
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
                  : 'border-rose-500/40 bg-rose-500/10 text-rose-200'
              }`}
            >
              {validationState.status === 'ok' ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
              ) : (
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
              )}
              <div>
                <p>{validationState.message}</p>
                {validationState.normalizedUrl && (
                  <p className="mt-1 font-mono text-[11px] text-emerald-300/90">
                    normalized: {validationState.normalizedUrl}
                  </p>
                )}
              </div>
            </div>
          )}
        </form>

        <aside className="flex flex-col gap-4 lg:col-span-5">
          <div className="rounded-lg border border-slate-800 bg-[#11161f] p-6">
            <h2 className="mb-4 flex items-center gap-2 text-base font-medium text-slate-100">
              <FileCode2 className="h-4 w-4 text-slate-400" />
              四阶段核心管线预览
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
              <li>源码片段一律放入不可信隔离标签，防止 Prompt Injection</li>
            </ul>
          </div>
        </aside>
      </section>
    </main>
  );
}

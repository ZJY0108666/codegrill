'use client';

import { useEffect, useState } from 'react';
import type { CodeChallenge, InterviewTurnRecord } from '@codegrill/shared';
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Code2,
  Lightbulb,
  Loader2,
  Play,
  RotateCcw,
  Send,
  Sparkles,
  XCircle,
  Zap,
} from 'lucide-react';
import {
  formatSandboxValue,
  runChallengeInSandbox,
  type SandboxRunResult,
} from '../lib/js-sandbox';

interface CodeChallengePanelProps {
  apiBaseUrl: string;
  sessionId: string;
  turn: InterviewTurnRecord;
  cachedChallenge?: CodeChallenge;
  onChallengeLoaded: (turnIndex: number, challenge: CodeChallenge) => void;
  onSolved: (turnIndex: number) => void;
  onInjectSolution: (code: string, summary: string) => void;
}

export function CodeChallengePanel({
  apiBaseUrl,
  sessionId,
  turn,
  cachedChallenge,
  onChallengeLoaded,
  onSolved,
  onInjectSolution,
}: CodeChallengePanelProps) {
  const challenge = cachedChallenge ?? turn.challenge ?? null;

  const [code, setCode] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isRunning, setIsRunning] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [runResult, setRunResult] = useState<SandboxRunResult | null>(null);
  const [showHint, setShowHint] = useState(false);
  const [showSolution, setShowSolution] = useState(false);
  const [openCaseIdx, setOpenCaseIdx] = useState<number | null>(null);
  const [feedbackTip, setFeedbackTip] = useState<string | null>(null);

  useEffect(() => {
    setCode(challenge?.starterCode ?? '');
    setRunResult(null);
    setLoadError('');
    setShowHint(false);
    setShowSolution(false);
    setOpenCaseIdx(null);
  }, [turn.turnIndex, challenge?.title, challenge?.starterCode]);

  const fetchChallenge = async (preferBank: boolean) => {
    if (isLoading) return;
    setLoadError('');
    setIsLoading(true);
    try {
      const res = await fetch(
        `${apiBaseUrl}/api/interviews/${encodeURIComponent(sessionId)}/turns/${turn.turnIndex}/challenge`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ preferBank }),
        },
      );
      if (!res.ok) {
        const err = (await res.json().catch(() => null)) as { message?: string } | null;
        setLoadError(err?.message || `获取实战题失败（HTTP ${res.status}）。`);
        return;
      }
      const loaded = (await res.json()) as CodeChallenge;
      setCode(loaded.starterCode);
      setRunResult(null);
      onChallengeLoaded(turn.turnIndex, loaded);
    } catch {
      setLoadError('网络异常，无法加载代码实战题，请稍后重试。');
    } finally {
      setIsLoading(false);
    }
  };

  const handleRun = async () => {
    if (!challenge || isRunning) return;
    setIsRunning(true);
    setOpenCaseIdx(null);
    try {
      const result = await runChallengeInSandbox(
        code,
        challenge.functionName,
        challenge.tests,
        2_000,
      );
      setRunResult(result);
      if (result.allPassed) {
        onSolved(turn.turnIndex);
      } else {
        const firstFail = result.cases.findIndex((c) => !c.passed);
        if (firstFail !== -1) setOpenCaseIdx(firstFail);
      }
    } finally {
      setIsRunning(false);
    }
  };

  const handleInject = () => {
    if (!challenge) return;
    const summary = runResult
      ? `已完成实战题《${challenge.title}》（${runResult.passedCount}/${runResult.totalCount} 用例通过，耗时 ${runResult.totalDurationMs}ms）。`
      : `针对《${challenge.title}》的参考代码实现如下：`;
    onInjectSolution(code, summary);
    setFeedbackTip('已带入左侧回答');
    window.setTimeout(() => setFeedbackTip((cur) => (cur === '已带入左侧回答' ? null : cur)), 2_000);
  };

  if (!challenge) {
    return (
      <div className="surface-card space-y-4 rounded-2xl p-5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 text-sm font-medium text-slate-100">
            <Code2 className="h-4 w-4 text-emerald-400" />
            代码实战沙箱
          </h3>
          <span className="rounded-full border border-emerald-500/25 bg-emerald-500/10 px-2 py-0.5 font-mono text-[10px] text-emerald-300">
            浏览器 Web Worker
          </span>
        </div>

        <p className="text-xs leading-relaxed text-slate-400">
          围绕 <code className="text-sky-300">{turn.evidence.symbolName}</code> 写一个独立 JS 函数并跑测试用例（仅在本地浏览器沙箱运行，2s 超时保护）。
        </p>

        <div className="grid gap-2.5 sm:grid-cols-2">
          <button
            type="button"
            disabled={isLoading}
            onClick={() => void fetchChallenge(true)}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-2.5 text-xs font-semibold text-slate-950 shadow-[0_6px_18px_-6px_rgba(16,185,129,0.5)] transition hover:bg-emerald-400 active:scale-[0.98] disabled:opacity-60"
          >
            {isLoading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Zap className="h-3.5 w-3.5" />
            )}
            秒开内置实战题
          </button>
          <button
            type="button"
            disabled={isLoading}
            onClick={() => void fetchChallenge(false)}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-white/[0.1] bg-white/[0.04] px-3.5 py-2.5 text-xs font-medium text-slate-200 transition hover:bg-white/[0.08] active:scale-[0.98] disabled:opacity-60"
          >
            {isLoading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Sparkles className="h-3.5 w-3.5 text-emerald-300" />
            )}
            AI 按源码出题
          </button>
        </div>

        {loadError && (
          <p className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
            {loadError}
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="surface-card space-y-3 rounded-2xl p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-semibold text-slate-100">{challenge.title}</h3>
            <span className="rounded-full border border-emerald-500/25 bg-emerald-500/10 px-2 py-0.5 font-mono text-[10px] text-emerald-300">
              {challenge.source === 'llm' ? 'AI 定制' : '内置题库'}
            </span>
          </div>
          <p className="mt-1 whitespace-pre-wrap text-[11px] leading-relaxed text-slate-400">
            {challenge.description}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 font-mono text-[10px]">
        {challenge.hint && (
          <button
            type="button"
            onClick={() => setShowHint((prev) => !prev)}
            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-sans transition ${
              showHint
                ? 'border-amber-400/45 bg-amber-500/15 text-amber-200'
                : 'border-white/[0.1] bg-white/[0.03] text-slate-300 hover:bg-white/[0.08]'
            }`}
          >
            <Lightbulb className="h-3 w-3" />
            {showHint ? '收起提示' : '思路提示'}
          </button>
        )}
        <button
          type="button"
          onClick={() => setShowSolution((prev) => !prev)}
          className="rounded-full border border-white/[0.1] bg-white/[0.03] px-2.5 py-0.5 font-sans text-slate-300 transition hover:bg-white/[0.08]"
        >
          {showSolution ? '隐藏参考解' : '查看参考解'}
        </button>
        <button
          type="button"
          onClick={() => {
            setCode(challenge.starterCode);
            setRunResult(null);
          }}
          className="inline-flex items-center gap-1 rounded-full border border-white/[0.1] bg-white/[0.03] px-2.5 py-0.5 font-sans text-slate-300 transition hover:bg-white/[0.08]"
        >
          <RotateCcw className="h-2.5 w-2.5" />
          重置
        </button>
      </div>

      {showHint && challenge.hint && (
        <p className="rounded-xl border border-amber-500/25 bg-amber-500/5 px-3 py-2 text-[11px] text-amber-100/90">
          提示：{challenge.hint}
        </p>
      )}

      {showSolution && (
        <div className="rounded-xl border border-white/[0.08] bg-[#090b0f] p-2.5">
          <div className="mb-1.5 flex items-center justify-between font-mono text-[10px] text-slate-400">
            <span>参考实现（纯 JS）</span>
            <button
              type="button"
              onClick={() => {
                setCode(challenge.referenceSolution);
                setShowSolution(false);
                setFeedbackTip('已填入参考解');
                window.setTimeout(
                  () => setFeedbackTip((cur) => (cur === '已填入参考解' ? null : cur)),
                  2_000,
                );
              }}
              className="text-emerald-300 hover:underline"
            >
              填入编辑器
            </button>
          </div>
          <pre className="max-h-40 overflow-auto whitespace-pre font-mono text-[11px] leading-5 text-emerald-100/90">
            {challenge.referenceSolution}
          </pre>
        </div>
      )}

      <div className="overflow-hidden rounded-xl border border-white/[0.08] bg-[#090b0f]">
        <div className="flex items-center justify-between border-b border-white/[0.06] px-3 py-1.5 font-mono text-[10px] text-slate-500">
          <span>{challenge.functionName}.js · Tab 缩进</span>
          <span>Ctrl+Enter 运行</span>
        </div>
        <textarea
          rows={9}
          spellCheck={false}
          value={code}
          onChange={(e) => setCode(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Tab') {
              e.preventDefault();
              const el = e.currentTarget;
              const start = el.selectionStart;
              const end = el.selectionEnd;
              const next = `${code.slice(0, start)}  ${code.slice(end)}`;
              setCode(next);
              window.requestAnimationFrame(() => {
                el.selectionStart = el.selectionEnd = start + 2;
              });
            } else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
              e.preventDefault();
              void handleRun();
            }
          }}
          className="w-full resize-y bg-[#090b0f] p-3 font-mono text-[11px] leading-5 text-slate-100 focus:outline-none"
        />
      </div>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={isRunning}
          onClick={() => void handleRun()}
          className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-slate-950 shadow-[0_6px_18px_-6px_rgba(16,185,129,0.5)] transition hover:bg-emerald-400 active:scale-[0.98] disabled:opacity-60"
        >
          {isRunning ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Play className="h-3.5 w-3.5 fill-current" />
          )}
          {isRunning ? '沙箱执行中…' : `运行全部用例 (${challenge.tests.length})`}
        </button>
        <button
          type="button"
          onClick={handleInject}
          className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-white/[0.1] bg-white/[0.04] px-3 py-2 text-xs text-slate-200 transition hover:bg-white/[0.08] active:scale-[0.98]"
        >
          <Send className="h-3.5 w-3.5" />
          {feedbackTip === '已带入左侧回答' ? '已带入 ✓' : '带入左侧回答'}
        </button>
      </div>

      {feedbackTip && feedbackTip !== '已带入左侧回答' && (
        <p role="status" className="font-mono text-[11px] text-emerald-300">
          ✓ {feedbackTip}
        </p>
      )}

      {runResult && (
        <div className="space-y-2 rounded-xl border border-white/[0.08] bg-[#090b0f] p-3">
          <div className="flex items-center justify-between font-mono text-xs">
            <span
              className={`inline-flex items-center gap-1.5 font-semibold ${
                runResult.allPassed ? 'text-emerald-300' : 'text-rose-300'
              }`}
            >
              {runResult.allPassed ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-400" />
              ) : (
                <XCircle className="h-4 w-4 text-rose-400" />
              )}
              {runResult.compileError
                ? runResult.timedOut
                  ? '执行超时'
                  : '编译/语法错误'
                : runResult.allPassed
                  ? `全部通过 ${runResult.passedCount}/${runResult.totalCount}`
                  : `通过 ${runResult.passedCount}/${runResult.totalCount}`}
            </span>
            <span className="tabular-nums-text text-[10px] text-slate-500">
              {runResult.totalDurationMs}ms
            </span>
          </div>

          {runResult.compileError && (
            <pre className="whitespace-pre-wrap rounded-lg border border-rose-500/30 bg-rose-500/10 p-2 font-mono text-[11px] text-rose-200">
              {runResult.compileError}
            </pre>
          )}

          {runResult.cases.length > 0 && (
            <div className="space-y-1.5">
              {runResult.cases.map((tc, idx) => {
                const isOpen = openCaseIdx === idx;
                return (
                  <div
                    key={`${tc.name}-${idx}`}
                    className={`rounded-lg border px-2.5 py-1.5 font-mono text-[11px] ${
                      tc.passed
                        ? 'border-emerald-500/20 bg-emerald-500/5'
                        : 'border-rose-500/25 bg-rose-500/5'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setOpenCaseIdx((prev) => (prev === idx ? null : idx))}
                      className="flex w-full items-center justify-between gap-2 text-left"
                    >
                      <span className="inline-flex items-center gap-1.5">
                        {isOpen ? (
                          <ChevronDown className="h-3 w-3 text-slate-400" />
                        ) : (
                          <ChevronRight className="h-3 w-3 text-slate-400" />
                        )}
                        <span className={tc.passed ? 'text-emerald-300' : 'text-rose-300'}>
                          {tc.passed ? 'PASS' : 'FAIL'}
                        </span>
                        <span className="font-sans text-slate-200">{tc.name}</span>
                      </span>
                      <span className="tabular-nums-text text-[10px] text-slate-500">
                        {tc.durationMs}ms
                      </span>
                    </button>

                    {isOpen && (
                      <div className="mt-2 space-y-1 border-t border-white/[0.06] pt-2 text-[10px] leading-relaxed text-slate-300">
                        <p className="break-all">
                          <span className="text-slate-500">输入：</span>
                          {formatSandboxValue(tc.args)}
                        </p>
                        <p className="break-all">
                          <span className="text-slate-500">期望：</span>
                          <span className="text-emerald-300">
                            {formatSandboxValue(tc.expected)}
                          </span>
                        </p>
                        {tc.error ? (
                          <p className="break-all text-rose-300">异常：{tc.error}</p>
                        ) : (
                          <p className="break-all">
                            <span className="text-slate-500">实际：</span>
                            <span className={tc.passed ? 'text-emerald-300' : 'text-rose-300'}>
                              {formatSandboxValue(tc.actual)}
                            </span>
                          </p>
                        )}
                        {tc.logs.length > 0 && (
                          <p className="break-all text-sky-300">
                            <span className="text-slate-500">日志：</span>
                            {tc.logs.join(' | ')}
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

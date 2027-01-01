'use client';

import { useEffect, useState } from 'react';
import type {
  CodeChallenge,
  CodeChallengeReviewResult,
  CodeReviewVerdict,
  InterviewTurnRecord,
  SupportedLanguage,
} from '@codegrill/shared';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Code2,
  Lightbulb,
  Loader2,
  Play,
  RotateCcw,
  Send,
  ShieldCheck,
  Sparkles,
  XCircle,
  Zap,
} from 'lucide-react';
import { getClientHeaders } from '../lib/client-id';
import { resolveEditorLanguage } from '../lib/code-editor-lang';
import {
  formatSandboxValue,
  runChallengeInSandbox,
  type SandboxRunResult,
} from '../lib/js-sandbox';
import { CodeEditor } from './CodeEditor';

interface CodeChallengePanelProps {
  apiBaseUrl: string;
  sessionId: string;
  turn: InterviewTurnRecord;
  fileLanguage?: SupportedLanguage;
  cachedChallenge?: CodeChallenge;
  isEn?: boolean;
  onChallengeLoaded: (turnIndex: number, challenge: CodeChallenge) => void;
  onSolved: (turnIndex: number) => void;
  onInjectSolution: (code: string, summary: string) => void;
}

const LANG_DISPLAY_NAMES: Record<string, string> = {
  javascript: 'JavaScript',
  typescript: 'TypeScript',
  python: 'Python',
  go: 'Go',
  java: 'Java',
  rust: 'Rust',
  other: '源码',
};

const TASK_TYPE_LABELS: Record<'bug_fix' | 'edge_hardening' | 'refactor', string> = {
  bug_fix: 'Bug 修复',
  edge_hardening: '边界加固',
  refactor: '核心重构',
};

const VERDICT_META: Record<
  CodeReviewVerdict,
  { label: string; badgeClass: string; textClass: string }
> = {
  pass: {
    label: '通过',
    badgeClass: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200',
    textClass: 'text-emerald-400',
  },
  partial: {
    label: '部分通过',
    badgeClass: 'border-amber-500/40 bg-amber-500/15 text-amber-200',
    textClass: 'text-amber-300',
  },
  needs_work: {
    label: '需修改',
    badgeClass: 'border-red-500/40 bg-red-500/15 text-red-200',
    textClass: 'text-red-400',
  },
};

const TASK_TYPE_LABELS_EN: Record<'bug_fix' | 'edge_hardening' | 'refactor', string> = {
  bug_fix: 'Bug Fix',
  edge_hardening: 'Edge Hardening',
  refactor: 'Refactor',
};

const VERDICT_META_EN: Record<
  CodeReviewVerdict,
  { label: string; badgeClass: string; textClass: string }
> = {
  pass: {
    label: 'Pass',
    badgeClass: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200',
    textClass: 'text-emerald-400',
  },
  partial: {
    label: 'Partial',
    badgeClass: 'border-amber-500/40 bg-amber-500/15 text-amber-200',
    textClass: 'text-amber-300',
  },
  needs_work: {
    label: 'Needs Work',
    badgeClass: 'border-red-500/40 bg-red-500/15 text-red-200',
    textClass: 'text-red-400',
  },
};

export function CodeChallengePanel({
  apiBaseUrl,
  sessionId,
  turn,
  fileLanguage,
  cachedChallenge,
  isEn = false,
  onChallengeLoaded,
  onSolved,
  onInjectSolution,
}: CodeChallengePanelProps) {
  const editorLang = resolveEditorLanguage(fileLanguage, turn.evidence.filePath);
  const isJsTurn =
    !editorLang || editorLang === 'javascript' || editorLang === 'typescript';
  const expectedMode: 'sandbox' | 'review' = isJsTurn ? 'sandbox' : 'review';
  const rawChallenge = cachedChallenge ?? turn.challenge ?? null;
  const challenge =
    rawChallenge && (rawChallenge.mode ?? 'sandbox') === expectedMode ? rawChallenge : null;
  const turnLangLabel = LANG_DISPLAY_NAMES[editorLang ?? fileLanguage ?? 'other'] ?? '源码';

  const entryKey = challenge
    ? `${sessionId}:${turn.turnIndex}:${challenge.mode ?? 'sandbox'}:${challenge.title}`
    : `${sessionId}:${turn.turnIndex}:none`;

  const [codeByKey, setCodeByKey] = useState<Record<string, string>>({});
  const [runResultByKey, setRunResultByKey] = useState<Record<string, SandboxRunResult | null>>({});
  const [reviewResultByKey, setReviewResultByKey] = useState<
    Record<string, CodeChallengeReviewResult | null>
  >({});
  const [isLoading, setIsLoading] = useState(false);
  const [isRunning, setIsRunning] = useState(false);
  const [isReviewing, setIsReviewing] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [reviewError, setReviewError] = useState('');
  const [showHint, setShowHint] = useState(false);
  const [showSolution, setShowSolution] = useState(false);
  const [openCaseIdx, setOpenCaseIdx] = useState<number | null>(null);
  const [feedbackTip, setFeedbackTip] = useState<string | null>(null);

  const code = codeByKey[entryKey] ?? challenge?.starterCode ?? '';
  const runResult = runResultByKey[entryKey] ?? null;
  const reviewResult = reviewResultByKey[entryKey] ?? null;

  const setCode = (next: string) => {
    setCodeByKey((prev) => ({ ...prev, [entryKey]: next }));
  };
  const setRunResult = (next: SandboxRunResult | null) => {
    setRunResultByKey((prev) => ({ ...prev, [entryKey]: next }));
  };
  const setReviewResult = (next: CodeChallengeReviewResult | null) => {
    setReviewResultByKey((prev) => ({ ...prev, [entryKey]: next }));
  };

  useEffect(() => {
    setLoadError('');
    setReviewError('');
    setShowHint(false);
    setShowSolution(false);
    setOpenCaseIdx(null);
  }, [entryKey]);

  const fetchChallenge = async (preferBank: boolean) => {
    if (isLoading) return;
    setLoadError('');
    setIsLoading(true);
    try {
      const res = await fetch(
        `${apiBaseUrl}/api/interviews/${encodeURIComponent(sessionId)}/turns/${turn.turnIndex}/challenge`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...getClientHeaders() },
          body: JSON.stringify({ preferBank }),
        },
      );
      if (!res.ok) {
        const err = (await res.json().catch(() => null)) as { message?: string } | null;
        setLoadError(err?.message || `获取实战题失败（HTTP ${res.status}）。`);
        return;
      }
      const loaded = (await res.json()) as CodeChallenge;
      const loadedKey = `${sessionId}:${turn.turnIndex}:${loaded.mode ?? 'sandbox'}:${loaded.title}`;
      setCodeByKey((prev) => ({ ...prev, [loadedKey]: loaded.starterCode }));
      setRunResultByKey((prev) => ({ ...prev, [loadedKey]: null }));
      setReviewResultByKey((prev) => ({ ...prev, [loadedKey]: null }));
      onChallengeLoaded(turn.turnIndex, loaded);
    } catch {
      setLoadError('网络异常，无法加载代码实战题，请稍后重试。');
    } finally {
      setIsLoading(false);
    }
  };

  const handleRun = async () => {
    if (!challenge || challenge.mode === 'review' || isRunning) return;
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

  const handleReview = async () => {
    if (!challenge || challenge.mode !== 'review' || isReviewing) return;
    if (code.trim().length < 10) {
      setReviewError('提交评审的代码至少需要 10 个字符。');
      return;
    }
    setReviewError('');
    setIsReviewing(true);
    try {
      const res = await fetch(
        `${apiBaseUrl}/api/interviews/${encodeURIComponent(sessionId)}/turns/${turn.turnIndex}/challenge/review`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...getClientHeaders() },
          body: JSON.stringify({ code }),
        },
      );
      if (!res.ok) {
        const err = (await res.json().catch(() => null)) as { message?: string } | null;
        setReviewError(err?.message || `提交评审失败（HTTP ${res.status}）。`);
        return;
      }
      const reviewed = (await res.json()) as CodeChallengeReviewResult;
      setReviewResult(reviewed);
      if (reviewed.verdict === 'pass') {
        onSolved(turn.turnIndex);
      }
    } catch {
      setReviewError('网络异常，代码评审请求失败，请稍后重试。');
    } finally {
      setIsReviewing(false);
    }
  };

  const handleInject = () => {
    if (!challenge) return;
    let summary: string;
    if (challenge.mode === 'review') {
      const langName = LANG_DISPLAY_NAMES[challenge.language] ?? challenge.language;
      if (reviewResult) {
        const passedChecks = reviewResult.checks.filter((c) => c.passed).length;
        const verdictLabel = VERDICT_META[reviewResult.verdict].label;
        summary = `已完成 ${langName} 源码实战《${challenge.title}》（AI Review：${verdictLabel}，${reviewResult.score}/100，${passedChecks}/${reviewResult.checks.length} 项检查通过）。${reviewResult.summary}`;
      } else {
        summary = `针对 ${langName} 源码实战《${challenge.title}》的改写方案如下：`;
      }
    } else if (runResult) {
      summary = `已完成实战题《${challenge.title}》（${runResult.passedCount}/${runResult.totalCount} 用例通过，耗时 ${runResult.totalDurationMs}ms）。`;
    } else {
      summary = `针对《${challenge.title}》的参考代码实现如下：`;
    }

    onInjectSolution(code, summary);
    setFeedbackTip('已带入左侧回答');
    window.setTimeout(() => setFeedbackTip((cur) => (cur === '已带入左侧回答' ? null : cur)), 2_000);
  };

  if (!challenge) {
    return (
      <div className="surface-card space-y-4 rounded-xl p-5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 text-sm font-medium text-zinc-100">
            <Code2 className="h-4 w-4 text-zinc-400" />
            {isJsTurn
              ? isEn
                ? 'Coding Challenge Sandbox'
                : '代码实战沙箱'
              : isEn
                ? 'Source Hardening · AI Line Review'
                : '真实源码实战 · AI 逐行 Review'}
          </h3>
          <span className="rounded-md border border-white/[0.1] bg-white/[0.04] px-2 py-0.5 font-mono text-[10px] text-zinc-300">
            {isJsTurn ? '浏览器 Web Worker' : turnLangLabel}
          </span>
        </div>

        <p className="text-xs leading-relaxed text-zinc-400">
          {isJsTurn ? (
            <>
              围绕 <code className="text-blue-400">{turn.evidence.symbolName}</code> 写一个独立 JS
              函数并跑测试用例（仅在本地浏览器沙箱运行，2s 超时保护）。
            </>
          ) : (
            <>
              围绕 <code className="text-blue-400">{turn.evidence.symbolName}</code> 的真实{' '}
              {turnLangLabel} 源码做 Bug 修复 / 边界加固 / 重构，提交后由 AI 逐行静态 Review
              （零服务端代码执行）。
            </>
          )}
        </p>

        <div className="grid gap-2.5 sm:grid-cols-2">
          <button
            type="button"
            disabled={isLoading}
            onClick={() => void fetchChallenge(true)}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-zinc-100 px-3.5 py-2.5 text-xs font-medium text-zinc-950 transition-colors duration-150 hover:bg-white active:scale-[0.98] disabled:opacity-60"
          >
            {isLoading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Zap className="h-3.5 w-3.5" />
            )}
            {isJsTurn
              ? isEn
                ? 'Instant Bank Challenge'
                : '秒开内置实战题'
              : isEn
                ? 'Instant Hardening Prompt'
                : '秒开源码加固题'}
          </button>
          <button
            type="button"
            disabled={isLoading}
            onClick={() => void fetchChallenge(false)}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-white/[0.1] bg-white/[0.03] px-3.5 py-2.5 text-xs font-medium text-zinc-200 transition-colors duration-150 hover:bg-white/[0.07] active:scale-[0.98] disabled:opacity-60"
          >
            {isLoading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Sparkles className="h-3.5 w-3.5 text-zinc-400" />
            )}
            {isJsTurn
              ? isEn
                ? 'AI Code Challenge'
                : 'AI 按源码出题'
              : isEn
                ? 'AI Refactor Prompt'
                : 'AI 定制重构题'}
          </button>
        </div>

        {loadError && (
          <p className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-200">
            {loadError}
          </p>
        )}
      </div>
    );
  }

  const isReviewMode = challenge.mode === 'review';
  const langLabel = isReviewMode
    ? (LANG_DISPLAY_NAMES[challenge.language] ?? challenge.language)
    : 'JavaScript';
  const editorFilePath = isReviewMode ? challenge.filePath : `${challenge.functionName}.js`;
  const editorLanguage = isReviewMode
    ? challenge.language === 'other'
      ? undefined
      : challenge.language
    : 'javascript';

  return (
    <div className="surface-card space-y-3 rounded-xl p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-semibold text-zinc-100">{challenge.title}</h3>
            <span className="rounded-md border border-white/[0.1] bg-white/[0.04] px-2 py-0.5 font-mono text-[10px] text-zinc-300">
              {langLabel}
            </span>
            {isReviewMode && (
              <span className="rounded-md border border-blue-500/30 bg-blue-500/10 px-2 py-0.5 font-mono text-[10px] text-blue-300">
                {(isEn ? TASK_TYPE_LABELS_EN : TASK_TYPE_LABELS)[
                  challenge.taskType ?? 'edge_hardening'
                ]}
              </span>
            )}
            <span className="rounded-md border border-white/[0.1] bg-white/[0.04] px-2 py-0.5 font-mono text-[10px] text-zinc-400">
              {challenge.source === 'llm'
                ? isEn
                  ? 'AI Generated'
                  : 'AI 定制'
                : isReviewMode
                  ? isEn
                    ? 'Source Template'
                    : '源码模板'
                  : isEn
                    ? 'Built-in Bank'
                    : '内置题库'}
            </span>
          </div>
          {challenge.fallbackReason && (
            <p
              role="status"
              className="mt-2 rounded-md border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-[11px] leading-relaxed text-amber-200"
            >
              {challenge.fallbackReason}
            </p>
          )}
          <p className="mt-1 whitespace-pre-wrap text-[11px] leading-relaxed text-zinc-400">
            {challenge.description}
          </p>
        </div>
      </div>

      {isReviewMode && (
        <div className="rounded-lg border border-white/[0.08] bg-[var(--bg-elevated)] p-3">
          <p className="mb-1.5 flex items-center gap-1.5 font-mono text-[10px] text-zinc-400">
            <ShieldCheck className="h-3 w-3 text-emerald-400" />
            验收检查清单（纯静态 AI 逐行 Review，不执行代码）
          </p>
          <ul className="space-y-1 text-[11px] leading-relaxed text-zinc-300">
            {challenge.checklist.map((item, idx) => (
              <li key={idx} className="flex items-start gap-2">
                <span className="tabular-nums-text font-mono text-[10px] text-zinc-500">
                  {idx + 1}.
                </span>
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2 font-mono text-[10px]">
        {challenge.hint && (
          <button
            type="button"
            onClick={() => setShowHint((prev) => !prev)}
            className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-0.5 font-sans transition-colors duration-150 ${
              showHint
                ? 'border-amber-400/45 bg-amber-500/15 text-amber-200'
                : 'border-white/[0.1] bg-white/[0.03] text-zinc-300 hover:bg-white/[0.07]'
            }`}
          >
            <Lightbulb className="h-3 w-3" />
            {showHint ? '收起提示' : '思路提示'}
          </button>
        )}
        <button
          type="button"
          onClick={() => setShowSolution((prev) => !prev)}
          className="rounded-md border border-white/[0.1] bg-white/[0.03] px-2.5 py-0.5 font-sans text-zinc-300 transition-colors duration-150 hover:bg-white/[0.07]"
        >
          {showSolution ? '隐藏参考解' : '查看参考解'}
        </button>
        <button
          type="button"
          onClick={() => {
            setCode(challenge.starterCode);
            setRunResult(null);
            setReviewResult(null);
            setReviewError('');
          }}
          className="inline-flex items-center gap-1 rounded-md border border-white/[0.1] bg-white/[0.03] px-2.5 py-0.5 font-sans text-zinc-300 transition-colors duration-150 hover:bg-white/[0.07]"
        >
          <RotateCcw className="h-2.5 w-2.5" />
          重置
        </button>
      </div>

      {showHint && challenge.hint && (
        <p className="rounded-lg border border-amber-500/25 bg-amber-500/5 px-3 py-2 text-[11px] text-amber-100/90">
          提示：{challenge.hint}
        </p>
      )}

      {showSolution && (
        <div className="rounded-lg border border-white/[0.08] bg-[var(--bg-elevated)] p-2.5">
          <div className="mb-1.5 flex items-center justify-between font-mono text-[10px] text-zinc-400">
            <span>参考实现（{langLabel}）</span>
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
              className="text-blue-400 hover:underline"
            >
              填入编辑器
            </button>
          </div>
          <pre className="max-h-40 overflow-auto whitespace-pre font-mono text-[11px] leading-5 text-zinc-200">
            {challenge.referenceSolution}
          </pre>
        </div>
      )}

      <div className="overflow-hidden rounded-lg border border-white/[0.08] bg-[var(--bg-elevated)] transition-colors duration-150 focus-within:border-blue-400/60 focus-within:ring-2 focus-within:ring-blue-400/20">
        <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-3 py-1.5 font-mono text-[10px] text-zinc-500">
          <span className="truncate">
            {editorFilePath} · Tab 缩进 · Ctrl+Z 撤销
          </span>
          <span className="shrink-0">
            {isReviewMode ? 'Ctrl+Enter 评审' : 'Ctrl+Enter 运行'}
          </span>
        </div>
        <CodeEditor
          value={code}
          onChange={setCode}
          language={editorLanguage}
          filePath={editorFilePath}
          resetKey={`${turn.turnIndex}:${challenge.mode ?? 'sandbox'}:${challenge.title}`}
          onSubmitShortcut={() => {
            if (isReviewMode) {
              void handleReview();
            } else {
              void handleRun();
            }
          }}
          minHeight="180px"
          maxHeight="320px"
          ariaLabel="代码实战编辑器"
        />
      </div>

      <div className="flex flex-wrap gap-2">
        {isReviewMode ? (
          <button
            type="button"
            disabled={isReviewing}
            onClick={() => void handleReview()}
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-zinc-100 px-3.5 py-2 text-xs font-medium text-zinc-950 transition-colors duration-150 hover:bg-white active:scale-[0.98] disabled:opacity-60"
          >
            {isReviewing ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Sparkles className="h-3.5 w-3.5" />
            )}
            {isReviewing
              ? isEn
                ? 'AI Line Review running…'
                : 'AI 逐行 Review 中…'
              : isEn
                ? 'Submit for AI Line Review'
                : '提交 AI 逐行 Review'}
          </button>
        ) : (
          <button
            type="button"
            disabled={isRunning}
            onClick={() => void handleRun()}
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-zinc-100 px-3.5 py-2 text-xs font-medium text-zinc-950 transition-colors duration-150 hover:bg-white active:scale-[0.98] disabled:opacity-60"
          >
            {isRunning ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Play className="h-3.5 w-3.5 fill-current" />
            )}
            {isRunning ? '沙箱执行中…' : `运行全部用例 (${challenge.tests.length})`}
          </button>
        )}
        <button
          type="button"
          onClick={handleInject}
          className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-white/[0.1] bg-white/[0.03] px-3 py-2 text-xs font-medium text-zinc-200 transition-colors duration-150 hover:bg-white/[0.07] active:scale-[0.98]"
        >
          <Send className="h-3.5 w-3.5" />
          {feedbackTip === '已带入左侧回答' ? '已带入 ✓' : '带入左侧回答'}
        </button>
      </div>

      {reviewError && (
        <p className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-200">
          {reviewError}
        </p>
      )}

      {feedbackTip && feedbackTip !== '已带入左侧回答' && (
        <p role="status" className="font-mono text-[11px] text-emerald-400">
          ✓ {feedbackTip}
        </p>
      )}

      {isReviewMode && reviewResult && (
        <div className="space-y-3 rounded-lg border border-white/[0.08] bg-[var(--bg-elevated)] p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span
                className={`rounded-md border px-2 py-0.5 font-mono text-[11px] font-semibold ${(isEn ? VERDICT_META_EN : VERDICT_META)[reviewResult.verdict].badgeClass}`}
              >
                {(isEn ? VERDICT_META_EN : VERDICT_META)[reviewResult.verdict].label}
              </span>
              <span
                className={`tabular-nums-text font-mono text-sm font-semibold ${(isEn ? VERDICT_META_EN : VERDICT_META)[reviewResult.verdict].textClass}`}
              >
                {reviewResult.score}/100
              </span>
            </div>
            <span className="font-mono text-[10px] text-zinc-500">
              {reviewResult.source === 'llm'
                ? isEn
                  ? 'AI Static Review'
                  : 'AI 静态评审'
                : isEn
                  ? 'Heuristic Review'
                  : '离线规则评审'}
            </span>
          </div>

          <p className="text-xs leading-relaxed text-zinc-200">{reviewResult.summary}</p>

          <div className="space-y-1.5">
            {reviewResult.checks.map((item) => (
              <div
                key={`${item.dimension}-${item.label}`}
                className={`rounded-md border px-2.5 py-2 text-[11px] ${
                  item.passed
                    ? 'border-emerald-500/20 bg-emerald-500/5'
                    : 'border-amber-500/25 bg-amber-500/5'
                }`}
              >
                <div className="flex items-center gap-1.5 font-medium">
                  {item.passed ? (
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                  ) : (
                    <XCircle className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                  )}
                  <span className="text-zinc-100">{item.label}</span>
                </div>
                <p className="mt-1 leading-relaxed text-zinc-300">{item.detail}</p>
              </div>
            ))}
          </div>

          {reviewResult.lineNotes && reviewResult.lineNotes.length > 0 && (
            <div className="space-y-1.5 border-t border-[var(--border-subtle)] pt-2.5">
              <p className="font-mono text-[10px] text-zinc-400">行级批注</p>
              {reviewResult.lineNotes.map((note, idx) => (
                <div
                  key={idx}
                  className="flex items-start gap-2 rounded-md border border-white/[0.06] bg-white/[0.02] px-2.5 py-1.5 text-[11px]"
                >
                  {note.severity === 'issue' ? (
                    <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0 text-red-400" />
                  ) : note.severity === 'praise' ? (
                    <CheckCircle2 className="mt-0.5 h-3 w-3 shrink-0 text-emerald-400" />
                  ) : (
                    <Lightbulb className="mt-0.5 h-3 w-3 shrink-0 text-amber-400" />
                  )}
                  <span className="text-zinc-300">
                    {note.line ? (
                      <code className="mr-1.5 font-mono text-[10px] text-blue-400">
                        L{note.line}
                      </code>
                    ) : null}
                    {note.comment}
                  </span>
                </div>
              ))}
            </div>
          )}

          {reviewResult.improvements.length > 0 && (
            <div className="space-y-1 border-t border-[var(--border-subtle)] pt-2.5">
              <p className="font-mono text-[10px] text-zinc-400">改进建议</p>
              <ul className="list-disc space-y-1 pl-4 text-[11px] leading-relaxed text-zinc-300">
                {reviewResult.improvements.map((tip, idx) => (
                  <li key={idx}>{tip}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {!isReviewMode && runResult && (
        <div className="space-y-2 rounded-lg border border-white/[0.08] bg-[var(--bg-elevated)] p-3">
          <div className="flex items-center justify-between font-mono text-xs">
            <span
              className={`inline-flex items-center gap-1.5 font-semibold ${
                runResult.allPassed ? 'text-emerald-400' : 'text-red-400'
              }`}
            >
              {runResult.allPassed ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-400" />
              ) : (
                <XCircle className="h-4 w-4 text-red-400" />
              )}
              {runResult.compileError
                ? runResult.timedOut
                  ? '执行超时'
                  : '编译/语法错误'
                : runResult.allPassed
                  ? `全部通过 ${runResult.passedCount}/${runResult.totalCount}`
                  : `通过 ${runResult.passedCount}/${runResult.totalCount}`}
            </span>
            <span className="tabular-nums-text text-[10px] text-zinc-500">
              {runResult.totalDurationMs}ms
            </span>
          </div>

          {runResult.compileError && (
            <pre className="whitespace-pre-wrap rounded-md border border-red-500/30 bg-red-500/10 p-2 font-mono text-[11px] text-red-200">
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
                    className={`rounded-md border px-2.5 py-1.5 font-mono text-[11px] ${
                      tc.passed
                        ? 'border-emerald-500/20 bg-emerald-500/5'
                        : 'border-red-500/25 bg-red-500/5'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setOpenCaseIdx((prev) => (prev === idx ? null : idx))}
                      className="flex w-full items-center justify-between gap-2 text-left"
                    >
                      <span className="inline-flex items-center gap-1.5">
                        {isOpen ? (
                          <ChevronDown className="h-3 w-3 text-zinc-400" />
                        ) : (
                          <ChevronRight className="h-3 w-3 text-zinc-400" />
                        )}
                        <span className={tc.passed ? 'text-emerald-400' : 'text-red-400'}>
                          {tc.passed ? 'PASS' : 'FAIL'}
                        </span>
                        <span className="font-sans text-zinc-200">{tc.name}</span>
                      </span>
                      <span className="tabular-nums-text text-[10px] text-zinc-500">
                        {tc.durationMs}ms
                      </span>
                    </button>

                    {isOpen && (
                      <div className="mt-2 space-y-1 border-t border-[var(--border-subtle)] pt-2 text-[10px] leading-relaxed text-zinc-300">
                        <p className="break-all">
                          <span className="text-zinc-500">输入：</span>
                          {formatSandboxValue(tc.args)}
                        </p>
                        <p className="break-all">
                          <span className="text-zinc-500">期望：</span>
                          <span className="text-emerald-400">
                            {formatSandboxValue(tc.expected)}
                          </span>
                        </p>
                        {tc.error ? (
                          <p className="break-all text-red-300">异常：{tc.error}</p>
                        ) : (
                          <p className="break-all">
                            <span className="text-zinc-500">实际：</span>
                            <span className={tc.passed ? 'text-emerald-400' : 'text-red-400'}>
                              {formatSandboxValue(tc.actual)}
                            </span>
                          </p>
                        )}
                        {tc.logs.length > 0 && (
                          <p className="break-all text-blue-400">
                            <span className="text-zinc-500">日志：</span>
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

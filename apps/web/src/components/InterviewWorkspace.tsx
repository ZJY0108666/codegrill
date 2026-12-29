'use client';

import { useEffect, useRef, useState } from 'react';
import {
  SubmitAnswerRequestSchema,
  type ApiErrorPayload,
  type CodeChallenge,
  type InterviewSessionState,
  type SseInterviewEvent,
  type SseInterviewStage,
  type TurnEvaluation,
} from '@codegrill/shared';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Code2,
  Flag,
  Flame,
  Lightbulb,
  Loader2,
  Mic,
  MicOff,
  PencilLine,
  RotateCcw,
  Send,
  SkipForward,
  Sparkles,
  Terminal,
  Trophy,
  Zap,
} from 'lucide-react';
import { CodeChallengePanel } from './CodeChallengePanel';
import { CodeEditor } from './CodeEditor';
import { CodeEvidencePanel } from './CodeEvidencePanel';
import {
  analyzeAnswerSignals,
  appendCodePatch,
  composeStructuredAnswer,
} from '../lib/answer-signals';
import { formatApiError, formatNetworkError } from '../lib/error-messages';
import { LLM_MODE_LABELS, ROLE_LABELS, STRICTNESS_LABELS } from '../lib/labels';

interface BrowserSpeechRecognitionResultItem {
  transcript: string;
}

interface BrowserSpeechRecognitionResult {
  isFinal: boolean;
  0: BrowserSpeechRecognitionResultItem;
}

interface BrowserSpeechRecognitionEvent {
  resultIndex: number;
  results: ArrayLike<BrowserSpeechRecognitionResult>;
}

interface BrowserSpeechRecognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: BrowserSpeechRecognitionEvent) => void) | null;
  onend: (() => void) | null;
  onerror: (() => void) | null;
  start(): void;
  stop(): void;
}

type SpeechRecognitionCtor = new () => BrowserSpeechRecognition;

interface WindowWithSpeech extends Window {
  SpeechRecognition?: SpeechRecognitionCtor;
  webkitSpeechRecognition?: SpeechRecognitionCtor;
}

interface InterviewWorkspaceProps {
  apiBaseUrl: string;
  session: InterviewSessionState;
  onSessionUpdate: (next: InterviewSessionState) => void;
  onReset: () => void;
}

export function InterviewWorkspace({
  apiBaseUrl,
  session,
  onSessionUpdate,
  onReset,
}: InterviewWorkspaceProps) {
  const [answer, setAnswer] = useState('');
  const [isStreaming, setIsStreaming] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [stageMessage, setStageMessage] = useState('');
  const [activeStage, setActiveStage] = useState<SseInterviewStage | null>(null);
  const [streamingText, setStreamingText] = useState('');
  const [streamingTurnIndex, setStreamingTurnIndex] = useState<number | null>(null);
  const [liveEvaluations, setLiveEvaluations] = useState<Record<number, TurnEvaluation>>({});
  const [scoreToast, setScoreToast] = useState<{
    turnIndex: number;
    evaluation: TurnEvaluation;
  } | null>(null);
  const [expandedFeedback, setExpandedFeedback] = useState<Record<number, boolean>>({});
  const [errorMessage, setErrorMessage] = useState('');
  const [isFinishing, setIsFinishing] = useState(false);
  const [showHint, setShowHint] = useState(false);
  const [answerMode, setAnswerMode] = useState<'free' | 'structured'>('free');
  const [structuredFields, setStructuredFields] = useState({ core: '', edge: '', tradeoff: '' });
  const [showPatchEditor, setShowPatchEditor] = useState(false);
  const [codePatch, setCodePatch] = useState('');
  const [speechSupported, setSpeechSupported] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);
  const [selectedTurnIndex, setSelectedTurnIndex] = useState<number>(session.currentTurn);
  const [mobileTab, setMobileTab] = useState<'chat' | 'code' | 'challenge'>('chat');
  const [rightTab, setRightTab] = useState<'evidence' | 'challenge'>('evidence');
  const [challengesByTurn, setChallengesByTurn] = useState<Record<number, CodeChallenge>>({});
  const [solvedTurns, setSolvedTurns] = useState<Record<number, boolean>>({});

  const answeredCount = session.turns.filter((t) => Boolean(t.userAnswer?.trim())).length;

  const evaluatedList = session.turns
    .map((t) => t.evaluation ?? liveEvaluations[t.turnIndex])
    .filter((ev): ev is TurnEvaluation => Boolean(ev));
  const avgRubricScore = (() => {
    const rubricScores = evaluatedList
      .map((ev) => ev.rubric?.totalScore)
      .filter((n): n is number => typeof n === 'number');
    if (rubricScores.length > 0) {
      return Math.round(rubricScores.reduce((sum, n) => sum + n, 0) / rubricScores.length);
    }
    if (evaluatedList.length > 0) {
      const avgDepth = evaluatedList.reduce((sum, ev) => sum + ev.depthScore, 0) / evaluatedList.length;
      return Math.round(avgDepth * 20);
    }
    return null;
  })();
  const highScoreStreak = (() => {
    let streak = 0;
    for (let i = evaluatedList.length - 1; i >= 0; i -= 1) {
      if ((evaluatedList[i]?.depthScore ?? 0) >= 4) {
        streak += 1;
      } else {
        break;
      }
    }
    return streak;
  })();
  const solvedCount = Object.values(solvedTurns).filter(Boolean).length;

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    setShowHint(false);
    setStructuredFields({ core: '', edge: '', tradeoff: '' });
    setShowPatchEditor(false);
    setCodePatch('');
  }, [session.currentTurn]);

  useEffect(() => {
    const win = window as WindowWithSpeech;
    setSpeechSupported(Boolean(win.SpeechRecognition || win.webkitSpeechRecognition));
    return () => {
      recognitionRef.current?.stop();
      recognitionRef.current = null;
    };
  }, []);

  const toggleVoiceInput = () => {
    if (isRecording) {
      recognitionRef.current?.stop();
      setIsRecording(false);
      return;
    }
    const win = window as WindowWithSpeech;
    const Ctor = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!Ctor) return;

    try {
      const recognition = new Ctor();
      recognition.lang = 'zh-CN';
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.onresult = (event) => {
        let finalChunk = '';
        for (let i = event.resultIndex; i < event.results.length; i += 1) {
          const item = event.results[i];
          if (item && item.isFinal && item[0]?.transcript) {
            finalChunk += item[0].transcript;
          }
        }
        if (finalChunk) {
          setAnswer((prev) => `${prev}${prev && !prev.endsWith(' ') ? ' ' : ''}${finalChunk}`.slice(0, 4_000));
        }
      };
      recognition.onend = () => {
        setIsRecording(false);
        recognitionRef.current = null;
      };
      recognition.onerror = () => {
        setIsRecording(false);
        recognitionRef.current = null;
      };
      recognitionRef.current = recognition;
      setIsRecording(true);
      recognition.start();
    } catch {
      setIsRecording(false);
    }
  };

  const draftKey = `codegrill_draft_${session.id}_${session.currentTurn}`;

  useEffect(() => {
    try {
      const saved = window.sessionStorage.getItem(draftKey);
      setAnswer(saved ?? '');
    } catch {
      setAnswer('');
    }
  }, [draftKey]);

  useEffect(() => {
    try {
      if (answer) {
        window.sessionStorage.setItem(draftKey, answer);
      } else {
        window.sessionStorage.removeItem(draftKey);
      }
    } catch {
      // Ignore storage quota or private-mode restrictions.
    }
  }, [answer, draftKey]);

  useEffect(() => {
    if (!isStreaming && !isFinishing) {
      setElapsedSeconds(0);
      return;
    }
    const startedAt = Date.now();
    const timer = window.setInterval(() => {
      setElapsedSeconds(Math.floor((Date.now() - startedAt) / 1000));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isStreaming, isFinishing]);

  const inspectedTurn =
    session.turns.find((t) => t.turnIndex === selectedTurnIndex) ??
    session.turns[session.turns.length - 1];

  const inspectedFile = inspectedTurn
    ? session.repoAnalysis.indexedFiles.find((f) => f.path === inspectedTurn.evidence.filePath)
    : undefined;

  const toggleFeedback = (turnIndex: number) => {
    setExpandedFeedback((prev) => ({ ...prev, [turnIndex]: !prev[turnIndex] }));
  };

  useEffect(() => {
    const el = chatScrollRef.current;
    if (!el || !streamingText) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    if (distanceFromBottom < 140) {
      el.scrollTop = el.scrollHeight;
    }
  }, [streamingText]);

  const activeTurn = session.turns[session.turns.length - 1];
  const composedAnswer =
    answerMode === 'structured'
      ? composeStructuredAnswer(structuredFields, showPatchEditor ? codePatch : '')
      : appendCodePatch(answer, showPatchEditor ? codePatch : '');

  const answerSignals = analyzeAnswerSignals(
    composedAnswer,
    activeTurn?.evidence.symbolName ?? '',
  );

  const handleCiteLine = (lineNumber: number) => {
    const token = `[L${lineNumber}] `;
    if (answerMode === 'structured') {
      setStructuredFields((prev) => ({
        ...prev,
        core: `${prev.core}${prev.core && !prev.core.endsWith(' ') ? ' ' : ''}${token}`.slice(
          0,
          1_500,
        ),
      }));
    } else {
      setAnswer((prev) =>
        `${prev}${prev && !prev.endsWith(' ') ? ' ' : ''}${token}`.slice(0, 4_000),
      );
    }
  };

  const handleOpenPatchEditor = (initialCode: string) => {
    setShowPatchEditor(true);
    setCodePatch((prev) => (prev.trim() ? prev : initialCode));
  };

  const handleSubmit = async (event?: React.FormEvent, overrideAnswer?: string) => {
    event?.preventDefault();
    if (isStreaming) return;

    const finalText = overrideAnswer ?? composedAnswer;
    const parsed = SubmitAnswerRequestSchema.safeParse({ answer: finalText });
    if (!parsed.success) {
      setErrorMessage(parsed.error.issues[0]?.message ?? '回答内容不合法。');
      return;
    }

    if (isRecording) {
      recognitionRef.current?.stop();
      setIsRecording(false);
    }

    setErrorMessage('');
    setIsStreaming(true);
    setActiveStage('evaluating_answer');
    setStageMessage('正在提交回答并启动评估管线…');
    setStreamingText('');
    setStreamingTurnIndex(null);

    try {
      const response = await fetch(`${apiBaseUrl}/api/interviews/${session.id}/answer-stream`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(parsed.data),
      });

      if (!response.ok || !response.body) {
        const errBody = (await response.json().catch(() => null)) as ApiErrorPayload | null;
        setErrorMessage(formatApiError(errBody, response.status, '提交回答'));
        return;
      }

      const reader = response.body.getReader();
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

          const evt = JSON.parse(dataLine) as SseInterviewEvent;
          if (evt.type === 'stage') {
            setActiveStage(evt.stage);
            setStageMessage(evt.message);
          } else if (evt.type === 'turn_evaluated') {
            setLiveEvaluations((prev) => ({ ...prev, [evt.turnIndex]: evt.evaluation }));
            setScoreToast({ turnIndex: evt.turnIndex, evaluation: evt.evaluation });
            if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
            toastTimerRef.current = window.setTimeout(() => {
              setScoreToast(null);
            }, 4_500);
          } else if (evt.type === 'turn_chunk') {
            setStreamingTurnIndex(evt.turnIndex);
            setStreamingText((prev) => prev + evt.delta);
          } else if (evt.type === 'turn_chunk_reset') {
            setStreamingTurnIndex(evt.turnIndex);
            setStreamingText('');
          } else if (evt.type === 'turn_ready') {
            try {
              window.sessionStorage.removeItem(draftKey);
            } catch {
              // Ignore storage restrictions.
            }
            setAnswer('');
            setStructuredFields({ core: '', edge: '', tradeoff: '' });
            setCodePatch('');
            setShowPatchEditor(false);
            setStageMessage('');
            setActiveStage(null);
            setStreamingText('');
            setStreamingTurnIndex(null);
            setSelectedTurnIndex(evt.session.currentTurn);
            onSessionUpdate(evt.session);
          } else if (evt.type === 'report_ready') {
            try {
              window.sessionStorage.removeItem(draftKey);
            } catch {
              // Ignore storage restrictions.
            }
            setAnswer('');
            setStructuredFields({ core: '', edge: '', tradeoff: '' });
            setCodePatch('');
            setShowPatchEditor(false);
            setStageMessage('');
            setActiveStage(null);
            setStreamingText('');
            setStreamingTurnIndex(null);
            onSessionUpdate(evt.session);
          } else if (evt.type === 'error') {
            setErrorMessage(evt.message);
          }
        }
      }
    } catch {
      setErrorMessage(formatNetworkError('stream'));
    } finally {
      setIsStreaming(false);
    }
  };

  const finishProgressLabel =
    elapsedSeconds < 12
      ? '正在汇总已答轮次并计算五维评分…'
      : elapsedSeconds < 25
        ? '正在校验盲区代码证据与行号范围…'
        : '正在生成中英文 STAR 简历改写建议…';

  const handleFinishEarly = async () => {
    if (isStreaming || isFinishing || answeredCount < 1) return;
    if (isRecording) {
      recognitionRef.current?.stop();
      setIsRecording(false);
    }

    setErrorMessage('');
    setIsFinishing(true);
    setStageMessage('正在提前汇总已完成轮次并生成诊断报告…');
    try {
      const response = await fetch(`${apiBaseUrl}/api/interviews/${session.id}/finish`, {
        method: 'POST',
      });
      if (!response.ok) {
        const errBody = (await response.json().catch(() => null)) as ApiErrorPayload | null;
        setErrorMessage(formatApiError(errBody, response.status, '提前交卷'));
        return;
      }
      const updated = (await response.json()) as InterviewSessionState;
      setStageMessage('');
      onSessionUpdate(updated);
    } catch {
      setErrorMessage(formatNetworkError('interview'));
    } finally {
      setIsFinishing(false);
    }
  };

  const activeBlueprint = session.blueprint?.find((item) => item.turnIndex === session.currentTurn);

  return (
    <div className="space-y-6">
      <div className="surface-card flex flex-wrap items-center justify-between gap-3 rounded-xl px-5 py-3.5">
        <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
          <span className="inline-flex items-center gap-1.5 font-medium text-slate-100">
            <Terminal className="h-4 w-4 text-emerald-400" />
            {session.owner}/{session.repo}@{session.commitSha.slice(0, 7)}
          </span>
          <span className="tabular-nums-text rounded-md border border-emerald-500/35 bg-emerald-500/10 px-2 py-0.5 text-emerald-300">
            第 {session.currentTurn} / {session.maxTurns} 轮
          </span>
          {activeBlueprint && (
            <span className="rounded-md border border-white/[0.1] bg-white/[0.04] px-2 py-0.5 font-sans text-slate-200">
              维度：{activeBlueprint.label}
            </span>
          )}
          <span className="rounded-md border border-white/[0.08] bg-white/[0.04] px-2 py-0.5 font-sans text-slate-300">
            {ROLE_LABELS[session.targetRole]}
          </span>
          <span className="rounded-md border border-white/[0.08] bg-white/[0.04] px-2 py-0.5 font-sans text-slate-300">
            {STRICTNESS_LABELS[session.strictness]}
          </span>
          {session.llmMode === 'mock' && (
            <span className="rounded-md border border-amber-500/35 bg-amber-500/10 px-2 py-0.5 font-sans text-amber-300">
              {LLM_MODE_LABELS.mock}
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {answeredCount >= 1 && (
            <button
              type="button"
              disabled={isStreaming || isFinishing}
              onClick={() => void handleFinishEarly()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-white/[0.03] px-3 py-1.5 text-xs font-medium text-zinc-200 transition-colors duration-150 hover:bg-white/[0.07] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isFinishing ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Flag className="h-3.5 w-3.5" />
              )}
              {isFinishing ? `生成报告中 ${elapsedSeconds}s…` : '提前交卷生成报告'}
            </button>
          )}
          <button
            type="button"
            onClick={onReset}
            className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.1] bg-white/[0.03] px-3 py-1.5 font-mono text-xs text-slate-300 transition hover:bg-white/[0.08] hover:text-white active:scale-[0.98]"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            重新开始
          </button>
        </div>
      </div>

      <div className="surface-card flex flex-wrap items-center justify-between gap-4 rounded-xl px-5 py-3">
        <div className="flex min-w-[200px] flex-1 items-center gap-3">
          <div className="h-2 flex-1 overflow-hidden rounded-full bg-white/[0.07]">
            <div
              className="h-full rounded-full bg-zinc-200 transition-all duration-150"
              style={{
                width: `${Math.max(8, Math.min(100, Math.round((session.currentTurn / session.maxTurns) * 100)))}%`,
              }}
            />
          </div>
          <span className="tabular-nums-text shrink-0 font-mono text-[11px] text-slate-400">
            {answeredCount}/{session.maxTurns} 已答
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
          <span className="inline-flex items-center gap-1 rounded-full border border-white/[0.08] bg-white/[0.03] px-2.5 py-0.5 text-slate-300">
            <Sparkles className="h-3 w-3 text-emerald-400" />
            均分{' '}
            <strong className="tabular-nums-text text-emerald-300">
              {avgRubricScore !== null ? `${avgRubricScore}` : '--'}
            </strong>
          </span>
          <span
            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 ${
              highScoreStreak >= 1
                ? 'border-amber-500/35 bg-amber-500/10 text-amber-200'
                : 'border-white/[0.08] bg-white/[0.03] text-slate-400'
            }`}
          >
            <Flame className={`h-3 w-3 ${highScoreStreak >= 1 ? 'text-amber-400' : 'text-slate-500'}`} />
            连击 <strong className="tabular-nums-text">{highScoreStreak}</strong>
          </span>
          <span
            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 ${
              solvedCount >= 1
                ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-200'
                : 'border-white/[0.08] bg-white/[0.03] text-slate-400'
            }`}
          >
            <Trophy className={`h-3 w-3 ${solvedCount >= 1 ? 'text-emerald-400' : 'text-slate-500'}`} />
            实战通过 <strong className="tabular-nums-text">{solvedCount}</strong>
          </span>
        </div>
      </div>

      {scoreToast && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-500/25 bg-emerald-500/[0.08] px-4 py-2.5 font-mono text-xs text-emerald-100"
        >
          <span className="inline-flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-400" />
            第 {scoreToast.turnIndex} 轮评分完成：
            {scoreToast.evaluation.rubric && (
              <strong className="tabular-nums-text text-emerald-300">
                {scoreToast.evaluation.rubric.totalScore}/100
              </strong>
            )}
            <span className="text-slate-300">深度 {scoreToast.evaluation.depthScore}/5</span>
          </span>
          <span className="rounded-full border border-white/[0.1] bg-[var(--bg-elevated)]/70 px-2.5 py-0.5 text-[11px] text-slate-200">
            {scoreToast.evaluation.action === 'follow_up' ? '触发连环深挖' : '切入下一维度'}
          </span>
        </div>
      )}

      <div className="surface-card flex rounded-xl p-1 font-mono text-[11px] lg:hidden">
        <button
          type="button"
          onClick={() => setMobileTab('chat')}
          className={`flex-1 rounded-lg py-2 font-medium transition-colors duration-150 ${
            mobileTab === 'chat' ? 'bg-zinc-100 text-zinc-950' : 'text-zinc-400'
          }`}
        >
          面试 ({session.currentTurn}/{session.maxTurns})
        </button>
        <button
          type="button"
          onClick={() => {
            setMobileTab('code');
            setRightTab('evidence');
          }}
          className={`flex-1 rounded-lg py-2 font-medium transition-colors duration-150 ${
            mobileTab === 'code' ? 'bg-zinc-100 text-zinc-950' : 'text-zinc-400'
          }`}
        >
          代码证据
        </button>
        <button
          type="button"
          onClick={() => {
            setMobileTab('challenge');
            setRightTab('challenge');
          }}
          className={`flex-1 rounded-lg py-2 font-medium transition-colors duration-150 ${
            mobileTab === 'challenge' ? 'bg-zinc-100 text-zinc-950' : 'text-zinc-400'
          }`}
        >
          代码实战
        </button>
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        <div
          className={`surface-card flex-col rounded-xl lg:col-span-7 lg:flex ${
            mobileTab === 'chat' ? 'flex' : 'hidden'
          }`}
        >
          <div ref={chatScrollRef} className="max-h-[560px] flex-1 space-y-5 overflow-y-auto p-5">
            {session.turns.map((turn) => {
              const evaluation = turn.evaluation ?? liveEvaluations[turn.turnIndex];
              const isOpen = Boolean(expandedFeedback[turn.turnIndex]);

              return (
                <div key={turn.turnIndex} className="space-y-3">
                  <div
                    className={`rounded-lg border p-4 transition ${
                      inspectedTurn?.turnIndex === turn.turnIndex
                        ? 'border-emerald-500/40 bg-[var(--bg-elevated)]'
                        : 'border-slate-800 bg-[var(--bg-elevated)]/70'
                    }`}
                  >
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2 font-mono text-[11px]">
                      <div className="flex items-center gap-2">
                        <span className="text-emerald-400">
                          面试官 · 第 {turn.turnIndex} / {session.maxTurns} 轮
                        </span>
                        {turn.isFollowUp && (
                          <span className="inline-flex items-center gap-1 rounded border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 text-[10px] text-amber-300">
                            <Flame className="h-3 w-3" />
                            连环深挖
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => setSelectedTurnIndex(turn.turnIndex)}
                        className="rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-sky-300 hover:border-sky-500/60"
                      >
                        {turn.evidence.filePath}:L{turn.evidence.startLine}-L{turn.evidence.endLine}
                      </button>
                    </div>
                    <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-100">
                      {turn.question}
                    </p>
                  </div>

                  {turn.userAnswer && (
                    <div className="ml-6 space-y-2">
                      <div className="rounded-lg border border-slate-700/80 bg-slate-900/60 p-3.5">
                        <p className="mb-1 font-mono text-[11px] text-slate-400">你的回答</p>
                        <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-200">
                          {turn.userAnswer}
                        </p>
                      </div>

                      {evaluation && (
                        <div className="rounded border border-slate-800 bg-[var(--bg-elevated)] px-3 py-2 text-xs">
                          <button
                            type="button"
                            onClick={() => toggleFeedback(turn.turnIndex)}
                            className="flex w-full items-center justify-between gap-2 text-left"
                          >
                            <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-slate-300">
                              {isOpen ? (
                                <ChevronDown className="h-3.5 w-3.5" />
                              ) : (
                                <ChevronRight className="h-3.5 w-3.5" />
                              )}
                              即时复盘 · 深度评分{' '}
                              <span
                                className={
                                  evaluation.depthScore >= 4
                                    ? 'text-emerald-400'
                                    : evaluation.depthScore === 3
                                      ? 'text-amber-300'
                                      : 'text-rose-300'
                                }
                              >
                                {evaluation.depthScore}/5
                              </span>
                              {evaluation.rubric && (
                                <span className="tabular-nums-text ml-1 rounded border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 text-[10px] text-emerald-300">
                                  {evaluation.rubric.totalScore}/100
                                </span>
                              )}
                            </span>
                            <span className="font-mono text-[10px] text-slate-500">
                              {evaluation.action === 'follow_up' ? '触发深挖' : '切换下题'}
                            </span>
                          </button>

                          {isOpen && (
                            <div className="mt-2.5 space-y-2.5 border-t border-white/[0.06] pt-2.5 text-[11px] leading-relaxed text-slate-300">
                              {evaluation.rubric && (
                                <div className="space-y-2 rounded-lg border border-white/[0.06] bg-[var(--bg-elevated)]/90 p-2.5">
                                  <div className="grid grid-cols-2 gap-x-4 gap-y-2">
                                    {[
                                      { label: '代码准确度', score: evaluation.rubric.accuracy },
                                      { label: '边界容错', score: evaluation.rubric.edgeCases },
                                      { label: '原理取舍', score: evaluation.rubric.depthAndTradeoff },
                                      { label: '表达量化', score: evaluation.rubric.clarity },
                                    ].map((metric) => (
                                      <div key={metric.label}>
                                        <div className="mb-1 flex items-center justify-between font-mono text-[10px]">
                                          <span className="text-slate-400">{metric.label}</span>
                                          <span className="tabular-nums-text text-slate-200">
                                            {metric.score}/25
                                          </span>
                                        </div>
                                        <div className="h-1.5 overflow-hidden rounded-full bg-white/[0.06]">
                                          <div
                                            className={`h-full rounded-full ${
                                              metric.score >= 20
                                                ? 'bg-emerald-400'
                                                : metric.score >= 14
                                                  ? 'bg-sky-400'
                                                  : 'bg-amber-400'
                                            }`}
                                            style={{ width: `${Math.max(4, Math.min(100, metric.score * 4))}%` }}
                                          />
                                        </div>
                                      </div>
                                    ))}
                                  </div>
                                  {evaluation.rubric.scoreRationale && (
                                    <p className="text-[11px] text-slate-300">
                                      <span className="text-slate-500">评分依据：</span>
                                      {evaluation.rubric.scoreRationale}
                                    </p>
                                  )}
                                  {evaluation.rubric.missingPoints &&
                                    evaluation.rubric.missingPoints.length > 0 && (
                                      <div className="flex flex-wrap gap-1.5">
                                        {evaluation.rubric.missingPoints.map((pt) => (
                                          <span
                                            key={pt}
                                            className="rounded border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[10px] text-amber-200"
                                          >
                                            失分：{pt}
                                          </span>
                                        ))}
                                      </div>
                                    )}
                                </div>
                              )}
                              <p>
                                <span className="text-slate-500">已覆盖：</span>
                                {evaluation.coveredPoints.join('；') || '基础思路'}
                              </p>
                              <p>
                                <span className="text-amber-300">漏点：</span>
                                {evaluation.gapSummary}
                              </p>
                              <p>
                                <span className="text-emerald-300">参考思路：</span>
                                {evaluation.referenceAnswerHint}
                              </p>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}

            {isStreaming && stageMessage && (
              <div className="space-y-2.5 rounded-xl border border-emerald-500/25 bg-[var(--bg-elevated)]/95 p-3.5 font-mono text-xs">
                <div className="flex items-center justify-between gap-2 text-emerald-200">
                  <div className="flex items-center gap-2">
                    <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-emerald-400" />
                    <span>{stageMessage}</span>
                  </div>
                  <span className="tabular-nums-text shrink-0 text-[11px] text-emerald-300/90">
                    {elapsedSeconds}s
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-1.5 text-[10px]">
                  {[
                    { key: 'eval', label: '① 评估回答', done: activeStage !== 'evaluating_answer' && activeStage !== null, active: activeStage === 'evaluating_answer' },
                    { key: 'verify', label: '② 校验证据', done: activeStage === 'generating_question' || activeStage === 'generating_report', active: activeStage === 'selecting_evidence' || activeStage === 'verifying_evidence' },
                    { key: 'gen', label: '③ 生成追问', done: false, active: activeStage === 'generating_question' || activeStage === 'generating_report' },
                  ].map((step) => (
                    <div
                      key={step.key}
                      className={`rounded-md border px-2 py-1 text-center transition ${
                        step.done
                          ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200'
                          : step.active
                            ? 'border-sky-400/45 bg-sky-500/15 text-sky-200'
                            : 'border-white/[0.06] bg-white/[0.02] text-slate-500'
                      }`}
                    >
                      {step.done ? '✓ ' : ''}
                      {step.label}
                    </div>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setRightTab('challenge');
                    setMobileTab('challenge');
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 font-sans text-[11px] text-emerald-200 transition hover:bg-emerald-500/20"
                >
                  <Zap className="h-3 w-3 text-emerald-400" />
                  等待时先练一道代码实战 →
                </button>
              </div>
            )}

            {streamingText && (
              <div className="rounded-lg border border-white/[0.12] bg-[var(--bg-elevated)] p-4">
                <p className="mb-2 font-mono text-[11px] text-emerald-400">
                  面试官 · 第 {streamingTurnIndex ?? session.currentTurn + 1} 轮（流式追问中…）
                </p>
                <p className="whitespace-pre-wrap text-sm leading-relaxed text-zinc-100">
                  {streamingText}
                  <span
                    className="ml-0.5 inline-block h-3.5 w-1.5 animate-pulse bg-zinc-300 align-middle"
                    aria-hidden="true"
                  />
                </p>
              </div>
            )}
          </div>

          <form onSubmit={handleSubmit} className="border-t border-white/[0.06] p-4 sm:p-5">
            {isFinishing && (
              <div className="mb-3 flex items-center justify-between gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 font-mono text-xs text-emerald-200">
                <div className="flex items-center gap-2">
                  <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-emerald-400" />
                  <span>{finishProgressLabel}</span>
                </div>
                <span className="tabular-nums-text shrink-0 text-[11px] text-emerald-300/90">
                  已耗时 {elapsedSeconds}s
                </span>
              </div>
            )}

            {showHint && activeTurn && (
              <div className="mb-3 space-y-1 rounded-xl border border-amber-500/25 bg-amber-500/5 px-3.5 py-2.5 text-xs leading-relaxed text-amber-100/90">
                <p className="font-mono text-[11px] text-amber-300">
                  答题框架提示 · 考察点：{activeTurn.intent}
                </p>
                <p className="text-[11px] text-slate-300">
                  1. 说明 <code className="text-emerald-300">{activeTurn.evidence.symbolName}</code> 的核心职责与输入输出契约；
                </p>
                <p className="text-[11px] text-slate-300">
                  2. 补齐异常处理、超时/重试或并发竞态边界；
                </p>
                <p className="text-[11px] text-slate-300">
                  3. 点出 1 个设计取舍或可观测指标（复杂度 / 命中率 / P95）。
                </p>
              </div>
            )}

            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex rounded-full border border-white/[0.08] bg-[var(--bg-elevated)] p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setAnswerMode('free')}
                  className={`rounded-full px-3 py-1 transition ${
                    answerMode === 'free'
                      ? 'bg-emerald-500/15 font-medium text-emerald-300'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  自由作答
                </button>
                <button
                  type="button"
                  onClick={() => setAnswerMode('structured')}
                  className={`rounded-full px-3 py-1 transition ${
                    answerMode === 'structured'
                      ? 'bg-emerald-500/15 font-medium text-emerald-300'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  结构化三段式
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px]">
                {[
                  { label: '代码引用', ok: answerSignals.hasCodeRef },
                  { label: '边界容错', ok: answerSignals.hasEdgeCase },
                  { label: '取舍指标', ok: answerSignals.hasTradeoffMetric },
                ].map((chip) => (
                  <span
                    key={chip.label}
                    className={`rounded-full border px-2 py-0.5 transition ${
                      chip.ok
                        ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300'
                        : 'border-white/[0.08] bg-white/[0.02] text-slate-500'
                    }`}
                  >
                    {chip.ok ? '✓ ' : ''}
                    {chip.label}
                  </span>
                ))}
              </div>
            </div>

            {answerMode === 'free' ? (
              <textarea
                rows={3}
                value={answer}
                onChange={(e) => setAnswer(e.target.value)}
                onKeyDown={(e) => {
                  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                    void handleSubmit();
                  }
                }}
                placeholder={
                  session.currentTurn >= session.maxTurns
                    ? '输入最后一轮回答，提交后生成报告…'
                    : '输入你的实现思路、边界兜底或取舍…'
                }
                className="mb-2 w-full resize-none rounded-xl border border-white/[0.08] bg-[var(--bg-elevated)]/90 px-3.5 py-2.5 text-sm leading-relaxed text-slate-100 placeholder:text-slate-600 transition focus:border-emerald-500/60 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
              />
            ) : (
              <div className="mb-2 space-y-2">
                <input
                  type="text"
                  value={structuredFields.core}
                  onChange={(e) =>
                    setStructuredFields((prev) => ({ ...prev, core: e.target.value }))
                  }
                  placeholder="① 核心实现：关键函数/状态流转（可点右侧行号引用）"
                  className="w-full rounded-xl border border-white/[0.08] bg-[var(--bg-elevated)]/90 px-3.5 py-2 text-xs text-slate-100 placeholder:text-slate-600 focus:border-emerald-500/60 focus:outline-none"
                />
                <input
                  type="text"
                  value={structuredFields.edge}
                  onChange={(e) =>
                    setStructuredFields((prev) => ({ ...prev, edge: e.target.value }))
                  }
                  placeholder="② 边界与并发：超时、重试、锁、空值兜底"
                  className="w-full rounded-xl border border-white/[0.08] bg-[var(--bg-elevated)]/90 px-3.5 py-2 text-xs text-slate-100 placeholder:text-slate-600 focus:border-emerald-500/60 focus:outline-none"
                />
                <input
                  type="text"
                  value={structuredFields.tradeoff}
                  onChange={(e) =>
                    setStructuredFields((prev) => ({ ...prev, tradeoff: e.target.value }))
                  }
                  placeholder="③ 取舍与量化：备选方案对比、复杂度/命中率/P95"
                  className="w-full rounded-xl border border-white/[0.08] bg-[var(--bg-elevated)]/90 px-3.5 py-2 text-xs text-slate-100 placeholder:text-slate-600 focus:border-emerald-500/60 focus:outline-none"
                />
              </div>
            )}

            {showPatchEditor && (
              <div className="mb-2.5 overflow-hidden rounded-lg border border-white/[0.08] bg-[var(--bg-elevated)] transition-colors duration-150 focus-within:border-blue-400/60 focus-within:ring-2 focus-within:ring-blue-400/20">
                <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-3 py-1.5 font-mono text-[10px] text-zinc-400">
                  <span>改写代码补丁 · Tab 缩进 · Ctrl+Z 撤销</span>
                  <button
                    type="button"
                    onClick={() => setShowPatchEditor(false)}
                    className="text-zinc-400 transition-colors duration-150 hover:text-zinc-100"
                  >
                    收起
                  </button>
                </div>
                <CodeEditor
                  value={codePatch}
                  onChange={setCodePatch}
                  language={inspectedFile?.language}
                  filePath={inspectedTurn?.evidence.filePath}
                  resetKey={`${session.id}:${session.currentTurn}:patch`}
                  onSubmitShortcut={() => void handleSubmit()}
                  placeholder="// 在此补全或改写关键代码行…"
                  minHeight="132px"
                  maxHeight="240px"
                  ariaLabel="改写代码补丁编辑器"
                />
              </div>
            )}

            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] text-slate-500">
              <div className="flex flex-wrap items-center gap-2">
                <span>Ctrl+Enter 提交</span>
                <button
                  type="button"
                  onClick={() => setShowPatchEditor((prev) => !prev)}
                  className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-sans text-[11px] transition active:scale-[0.98] ${
                    showPatchEditor
                      ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-200'
                      : 'border-white/[0.1] bg-white/[0.03] text-slate-300 hover:bg-white/[0.08]'
                  }`}
                >
                  <PencilLine className="h-3 w-3" />
                  代码补丁
                </button>
                <button
                  type="button"
                  onClick={() => setShowHint((prev) => !prev)}
                  className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-sans text-[11px] transition active:scale-[0.98] ${
                    showHint
                      ? 'border-amber-400/50 bg-amber-500/15 text-amber-200'
                      : 'border-white/[0.1] bg-white/[0.03] text-slate-300 hover:bg-white/[0.08]'
                  }`}
                >
                  <Lightbulb className="h-3 w-3" />
                  {showHint ? '收起提示' : '给点提示'}
                </button>
                <button
                  type="button"
                  disabled={isStreaming || isFinishing || !activeTurn}
                  onClick={() => {
                    if (!activeTurn) return;
                    void handleSubmit(
                      undefined,
                      `[跳过本题] 当前对 ${activeTurn.evidence.symbolName} 暂不熟悉，请给出参考思路并进入下一题。`,
                    );
                  }}
                  className="inline-flex items-center gap-1 rounded-full border border-white/[0.1] bg-white/[0.03] px-2.5 py-0.5 font-sans text-[11px] text-slate-300 transition hover:bg-white/[0.08] active:scale-[0.98] disabled:opacity-50"
                >
                  <SkipForward className="h-3 w-3" />
                  跳过本题
                </button>
                {speechSupported && (
                  <button
                    type="button"
                    disabled={isStreaming}
                    onClick={toggleVoiceInput}
                    className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-sans text-[11px] transition active:scale-[0.98] disabled:opacity-50 ${
                      isRecording
                        ? 'border-emerald-400/60 bg-emerald-500/20 text-emerald-200'
                        : 'border-white/[0.1] bg-white/[0.03] text-slate-300 hover:bg-white/[0.08]'
                    }`}
                  >
                    {isRecording ? (
                      <>
                        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />
                        <MicOff className="h-3 w-3" />
                        停止录音
                      </>
                    ) : (
                      <>
                        <Mic className="h-3 w-3" />
                        语音口述
                      </>
                    )}
                  </button>
                )}
              </div>
              <span
                className={`tabular-nums-text ${
                  composedAnswer.length > 3800 ? 'text-amber-300' : ''
                }`}
              >
                {composedAnswer.length} / 4000
              </span>
            </div>

            {errorMessage && (
              <div
                role="alert"
                className="mb-3 flex items-center justify-between gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200"
              >
                <div className="flex items-start gap-2">
                  <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-400" />
                  <span>{errorMessage}</span>
                </div>
                <button
                  type="button"
                  onClick={() => void handleSubmit()}
                  disabled={isStreaming}
                  className="shrink-0 rounded-lg border border-rose-400/50 px-2.5 py-1 font-mono text-[11px] text-rose-100 transition hover:bg-rose-500/20 disabled:opacity-50"
                >
                  重试本轮
                </button>
              </div>
            )}

            <button
              type="submit"
              disabled={isStreaming}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-zinc-100 px-4 py-2.5 text-sm font-medium text-zinc-950 transition-colors duration-150 hover:bg-white active:scale-[0.985] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isStreaming ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  {stageMessage || '处理中…'}
                </>
              ) : (
                <>
                  <Send className="h-4 w-4" />
                  {session.currentTurn >= session.maxTurns ? '提交并生成诊断报告' : '提交回答'}
                </>
              )}
            </button>
          </form>
        </div>

        <aside
          className={`flex-col gap-3 lg:col-span-5 lg:flex ${
            mobileTab === 'code' || mobileTab === 'challenge' ? 'flex' : 'hidden'
          }`}
        >
          <div className="surface-card flex rounded-xl p-1 font-mono text-[11px]">
            <button
              type="button"
              onClick={() => setRightTab('evidence')}
              className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg py-1.5 font-medium transition-colors duration-150 ${
                rightTab === 'evidence'
                  ? 'bg-white/[0.10] text-zinc-50 ring-1 ring-white/[0.14]'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Code2 className="h-3.5 w-3.5" />
              代码证据
            </button>
            <button
              type="button"
              onClick={() => setRightTab('challenge')}
              className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg py-1.5 font-medium transition-colors duration-150 ${
                rightTab === 'challenge'
                  ? 'bg-white/[0.10] text-zinc-50 ring-1 ring-white/[0.14]'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Zap className="h-3.5 w-3.5" />
              代码实战 (可运行)
              {inspectedTurn && solvedTurns[inspectedTurn.turnIndex] && (
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
              )}
            </button>
          </div>

          {inspectedTurn &&
            (rightTab === 'evidence' ? (
              <CodeEvidencePanel
                turn={inspectedTurn}
                indexedFile={inspectedFile}
                importHub={session.repoAnalysis.importHubs?.find(
                  (h) => h.path === inspectedTurn.evidence.filePath,
                )}
                onCiteLine={handleCiteLine}
                onOpenPatchEditor={handleOpenPatchEditor}
              />
            ) : (
              <CodeChallengePanel
                apiBaseUrl={apiBaseUrl}
                sessionId={session.id}
                turn={inspectedTurn}
                cachedChallenge={challengesByTurn[inspectedTurn.turnIndex]}
                onChallengeLoaded={(turnIdx, loaded) =>
                  setChallengesByTurn((prev) => ({ ...prev, [turnIdx]: loaded }))
                }
                onSolved={(turnIdx) =>
                  setSolvedTurns((prev) => ({ ...prev, [turnIdx]: true }))
                }
                onInjectSolution={(injectedCode, summary) => {
                  setShowPatchEditor(true);
                  setCodePatch(injectedCode);
                  const challengePrefix = summary.split('（')[0]?.split('：')[0] ?? summary;
                  const mergeSummary = (prev: string) => {
                    const trimmed = prev.trim();
                    if (!trimmed) return summary;
                    const lines = trimmed.split('\n');
                    const existingIdx = lines.findIndex((line) =>
                      line.startsWith(challengePrefix),
                    );
                    if (existingIdx !== -1) {
                      lines[existingIdx] = summary;
                      return lines.join('\n');
                    }
                    return `${trimmed}\n${summary}`;
                  };
                  if (answerMode === 'structured') {
                    setStructuredFields((prev) => ({
                      ...prev,
                      core: mergeSummary(prev.core),
                    }));
                  } else {
                    setAnswer(mergeSummary);
                  }
                  setMobileTab('chat');
                }}
              />
            ))}
        </aside>
      </div>
    </div>
  );
}

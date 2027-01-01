'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  SubmitAnswerRequestSchema,
  SubmitIntroPitchRequestSchema,
  type ApiErrorPayload,
  type CodeChallenge,
  type InterviewSessionState,
  type InterviewTurnRecord,
  type SseInterviewEvent,
  type SseInterviewStage,
  type TurnEvaluation,
  type TurnHintResponse,
  type TurnProgressiveHints,
} from '@codegrill/shared';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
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
  Volume2,
  VolumeX,
  X,
  Zap,
} from 'lucide-react';
import { CodeChallengePanel } from './CodeChallengePanel';
import { CodeEditor } from './CodeEditor';
import { CodeEvidencePanel } from './CodeEvidencePanel';
import {
  analyzeAnswerSignals,
  appendRawCodePatch,
  composeRawStructuredAnswer,
} from '../lib/answer-signals';
import {
  buildDraftKey,
  clearTurnDraft,
  loadTurnDraft,
  pruneExpiredDrafts,
  saveTurnDraft,
} from '../lib/draft-storage';
import { getClientHeaders } from '../lib/client-id';
import { formatApiError, formatNetworkError } from '../lib/error-messages';
import { resolveEditorLanguage } from '../lib/code-editor-lang';
import { getWorkspaceVisibility, isRoundZeroPending } from '../lib/interview-mode';
import {
  COMPANY_STYLE_LABELS,
  INTERVIEW_MODE_LABELS,
  LLM_MODE_LABELS,
  SENIORITY_LABELS,
} from '../lib/labels';
import {
  formatSpeechError,
  mergeSpeechTranscript,
  UNSUPPORTED_SPEECH_GUIDE,
} from '../lib/speech-input';
import { cancelSpeech, isTtsSupported, speakText } from '../lib/speech-tts';
import {
  clampDurationSec,
  formatTurnDuration,
  isTurnOverSoftLimit,
} from '../lib/turn-timer';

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

interface BrowserSpeechRecognitionErrorEvent {
  error?: string;
}

interface BrowserSpeechRecognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: BrowserSpeechRecognitionEvent) => void) | null;
  onend: (() => void) | null;
  onerror: ((event: BrowserSpeechRecognitionErrorEvent) => void) | null;
  start(): void;
  stop(): void;
}

function buildLocalFallbackHints(
  turn: InterviewTurnRecord,
  isEn = false,
): TurnProgressiveHints {
  const { filePath, symbolName, startLine, endLine } = turn.evidence;
  if (isEn) {
    return {
      level1: `Start around "${turn.intent}": clarify ${symbolName}'s contract and where the riskiest state transition occurs.`,
      level2: `Inspect branches near ${filePath} [L${startLine}-L${endLine}] for missing guards on timeout, null, or concurrent updates.`,
      level3: `Suggested 4-step outline: 1) Clarify ${symbolName}'s contract; 2) Trace [L${startLine}-L${endLine}]; 3) Cover failure & concurrency trade-offs; 4) State testability & metrics.`,
    };
  }
  return {
    level1: `先围绕「${turn.intent}」思考：${symbolName} 的核心职责与输入输出契约是什么？最关键的状态变化发生在哪里？`,
    level2: `查看 ${filePath} [L${startLine}-L${endLine}] 附近的分支逻辑，检查异常、空值、超时或并发场景下是否缺少守卫条件。`,
    level3: `建议按 4 步作答：1) 概括 ${symbolName} 的核心职责；2) 沿 [L${startLine}-L${endLine}] 说明主流程；3) 补充边界与并发兜底；4) 点明取舍与量化指标。`,
  };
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
  const [hintLevel, setHintLevel] = useState<0 | 1 | 2 | 3>(0);
  const [hintsByTurn, setHintsByTurn] = useState<Record<number, TurnProgressiveHints>>({});
  const [hintLoading, setHintLoading] = useState(false);
  const [answerMode, setAnswerMode] = useState<'free' | 'structured'>('free');
  const [structuredFields, setStructuredFields] = useState({ core: '', edge: '', tradeoff: '' });
  const [showPatchEditor, setShowPatchEditor] = useState(false);
  const [codePatch, setCodePatch] = useState('');
  const [speechSupported, setSpeechSupported] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [interimTranscript, setInterimTranscript] = useState('');
  const [speechNotice, setSpeechNotice] = useState('');
  const [turnDurationSec, setTurnDurationSec] = useState(0);
  const [ttsSupported, setTtsSupported] = useState(false);
  const [ttsEnabled, setTtsEnabled] = useState(false);
  const [speakingTurnIndex, setSpeakingTurnIndex] = useState<number | null>(null);
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const answerModeRef = useRef<'free' | 'structured'>('free');
  const ttsEnabledRef = useRef(false);
  const toastTimerRef = useRef<number | null>(null);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);
  const [selectedTurnIndex, setSelectedTurnIndex] = useState<number>(session.currentTurn);
  const [mobileTab, setMobileTab] = useState<'chat' | 'code' | 'challenge'>('chat');
  const [rightTab, setRightTab] = useState<'evidence' | 'challenge'>('evidence');
  const [challengesByTurn, setChallengesByTurn] = useState<Record<number, CodeChallenge>>({});
  const [solvedTurns, setSolvedTurns] = useState<Record<number, boolean>>({});
  const [loadedDraftKey, setLoadedDraftKey] = useState<string | null>(null);
  const [introPitch, setIntroPitch] = useState('');
  const [confirmFinish, setConfirmFinish] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const autoSpokenTurnRef = useRef<number | null>(null);
  const lastSubmissionRef = useRef<{ overrideAnswer?: string } | null>(null);
  const isEn = session.companyStyle === 'faang_en';
  const visibility = getWorkspaceVisibility(session.interviewMode);
  const isIntroPending = isRoundZeroPending(session);
  const isIntroPendingRef = useRef(isIntroPending);

  useEffect(() => {
    isIntroPendingRef.current = isIntroPending;
  }, [isIntroPending]);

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

  useEffect(() => {
    pruneExpiredDrafts();
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    answerModeRef.current = answerMode;
  }, [answerMode]);

  useEffect(() => {
    ttsEnabledRef.current = ttsEnabled;
  }, [ttsEnabled]);

  const stopTts = useCallback(() => {
    cancelSpeech();
    setSpeakingTurnIndex(null);
  }, []);

  const stopVoiceRecognition = (clearNotice = false) => {
    try {
      recognitionRef.current?.stop();
    } catch {
      // Ignore stop failures when session already ended.
    }
    recognitionRef.current = null;
    setIsRecording(false);
    setInterimTranscript('');
    if (clearNotice) {
      setSpeechNotice('');
    }
  };

  const playTurnSpeech = useCallback(
    (turnIndex: number, text: string, options?: { forcePlay?: boolean }) => {
      if (!ttsSupported) return;
      if (!options?.forcePlay && speakingTurnIndex === turnIndex) {
        stopTts();
        return;
      }
      if (recognitionRef.current) {
        stopVoiceRecognition(false);
      }
      const started = speakText(text, {
        companyStyle: session.companyStyle,
        onStart: () => setSpeakingTurnIndex(turnIndex),
        onEnd: () => setSpeakingTurnIndex((prev) => (prev === turnIndex ? null : prev)),
        onError: () => setSpeakingTurnIndex((prev) => (prev === turnIndex ? null : prev)),
      });
      if (started) {
        setSpeakingTurnIndex(turnIndex);
      }
    },
    [session.companyStyle, speakingTurnIndex, stopTts, ttsSupported],
  );

  useEffect(() => {
    const win = window as WindowWithSpeech;
    setSpeechSupported(Boolean(win.SpeechRecognition || win.webkitSpeechRecognition));
    setTtsSupported(isTtsSupported());

    const handleBeforeUnload = () => {
      cancelSpeech();
    };
    window.addEventListener('beforeunload', handleBeforeUnload);

    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      cancelSpeech();
      try {
        recognitionRef.current?.stop();
      } catch {
        // Ignore cleanup errors.
      }
      recognitionRef.current = null;
    };
  }, []);

  const toggleVoiceInput = () => {
    // Always cut off interviewer TTS before opening the mic so speech and playback never collide.
    stopTts();

    if (!speechSupported) {
      setSpeechNotice((prev) =>
        prev === UNSUPPORTED_SPEECH_GUIDE ? '' : UNSUPPORTED_SPEECH_GUIDE,
      );
      return;
    }

    if (isRecording) {
      stopVoiceRecognition(false);
      return;
    }

    const win = window as WindowWithSpeech;
    const Ctor = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!Ctor) {
      setSpeechNotice(UNSUPPORTED_SPEECH_GUIDE);
      return;
    }

    try {
      const recognition = new Ctor();
      recognition.lang = session.companyStyle === 'faang_en' ? 'en-US' : 'zh-CN';
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.onresult = (event) => {
        let finalChunk = '';
        let interimChunk = '';
        for (let i = event.resultIndex; i < event.results.length; i += 1) {
          const item = event.results[i];
          const transcript = item?.[0]?.transcript ?? '';
          if (!transcript) continue;
          if (item?.isFinal) {
            finalChunk += transcript;
          } else {
            interimChunk += transcript;
          }
        }
        setInterimTranscript(interimChunk.trim());
        if (finalChunk.trim()) {
          setSpeechNotice('');
          if (isIntroPendingRef.current) {
            setIntroPitch((prev) => mergeSpeechTranscript(prev, finalChunk, 1_000));
          } else if (answerModeRef.current === 'structured') {
            setStructuredFields((prev) => ({
              ...prev,
              core: mergeSpeechTranscript(prev.core, finalChunk, 1_500),
            }));
          } else {
            setAnswer((prev) => mergeSpeechTranscript(prev, finalChunk, 4_000));
          }
        }
      };
      recognition.onend = () => {
        setIsRecording(false);
        setInterimTranscript('');
        recognitionRef.current = null;
      };
      recognition.onerror = (event) => {
        const message = formatSpeechError(event?.error);
        setIsRecording(false);
        setInterimTranscript('');
        recognitionRef.current = null;
        if (message) {
          setSpeechNotice(message);
        }
      };
      recognitionRef.current = recognition;
      setSpeechNotice('');
      setInterimTranscript('');
      setIsRecording(true);
      recognition.start();
    } catch {
      setIsRecording(false);
      setInterimTranscript('');
      recognitionRef.current = null;
      setSpeechNotice(formatSpeechError('audio-capture'));
    }
  };

  const draftKey = buildDraftKey(session.id, session.currentTurn);

  useEffect(() => {
    stopVoiceRecognition(true);
    if (autoSpokenTurnRef.current === session.currentTurn) {
      autoSpokenTurnRef.current = null;
    } else {
      stopTts();
    }
    setTurnDurationSec(0);
    setHintLevel(0);
    setConfirmFinish(false);
    const saved = loadTurnDraft(session.id, session.currentTurn);
    if (saved) {
      setAnswerMode(saved.answerMode);
      setAnswer(saved.answer);
      setStructuredFields(saved.structuredFields);
      setCodePatch(saved.codePatch);
      setShowPatchEditor(saved.codePatch.trim().length > 0);
    } else {
      setAnswerMode('free');
      setAnswer('');
      setStructuredFields({ core: '', edge: '', tradeoff: '' });
      setCodePatch('');
      setShowPatchEditor(false);
    }
    setLoadedDraftKey(draftKey);
  }, [draftKey, isIntroPending, session.currentTurn, session.id, stopTts]);

  useEffect(() => {
    if (isIntroPending || isStreaming || isFinishing) {
      return;
    }
    const timer = window.setInterval(() => {
      setTurnDurationSec((prev) => clampDurationSec(prev + 1));
    }, 1_000);
    return () => window.clearInterval(timer);
  }, [isFinishing, isIntroPending, isStreaming, session.currentTurn, session.id]);

  useEffect(() => {
    if (loadedDraftKey !== draftKey) return;
    saveTurnDraft(session.id, session.currentTurn, {
      answerMode,
      answer,
      structuredFields,
      codePatch,
    });
  }, [answer, answerMode, codePatch, draftKey, loadedDraftKey, session.currentTurn, session.id, structuredFields]);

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
  const inspectedEditorLang = resolveEditorLanguage(
    inspectedFile?.language,
    inspectedTurn?.evidence.filePath,
  );
  const isJsChallengeTurn =
    !inspectedEditorLang ||
    inspectedEditorLang === 'javascript' ||
    inspectedEditorLang === 'typescript';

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

  useEffect(() => {
    const el = chatScrollRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [session.turns.length, isStreaming]);

  const activeTurn = session.turns[session.turns.length - 1];
  const activeHints = activeTurn
    ? (hintsByTurn[activeTurn.turnIndex] ?? activeTurn.progressiveHints)
    : undefined;

  const handleToggleHint = async () => {
    if (!visibility.showProgressiveHints || !activeTurn || hintLoading) return;
    if (hintLevel > 0) {
      setHintLevel(0);
      return;
    }
    if (activeHints) {
      setHintLevel(1);
      return;
    }

    setHintLoading(true);
    try {
      const res = await fetch(
        `${apiBaseUrl}/api/interviews/${encodeURIComponent(session.id)}/turns/${activeTurn.turnIndex}/hint`,
        { method: 'POST', headers: getClientHeaders() },
      );
      if (!res.ok) {
        setHintsByTurn((prev) => ({
          ...prev,
          [activeTurn.turnIndex]: buildLocalFallbackHints(activeTurn, isEn),
        }));
      } else {
        const data = (await res.json()) as TurnHintResponse;
        setHintsByTurn((prev) => ({ ...prev, [activeTurn.turnIndex]: data.hints }));
      }
      setHintLevel(1);
    } catch {
      setHintsByTurn((prev) => ({
        ...prev,
        [activeTurn.turnIndex]: buildLocalFallbackHints(activeTurn, isEn),
      }));
      setHintLevel(1);
    } finally {
      setHintLoading(false);
    }
  };
  const rawComposedAnswer =
    answerMode === 'structured'
      ? composeRawStructuredAnswer(structuredFields, showPatchEditor ? codePatch : '')
      : appendRawCodePatch(answer, showPatchEditor ? codePatch : '');
  const isOverAnswerLimit = rawComposedAnswer.length > 4_000;
  const composedAnswer = rawComposedAnswer;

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

  const consumeInterviewSseStream = async (
    body: ReadableStream<Uint8Array>,
    onTurnOrReportReady: (evt: SseInterviewEvent) => void,
  ) => {
    const reader = body.getReader();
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
          if (visibility.showScoreToast) {
            setScoreToast({ turnIndex: evt.turnIndex, evaluation: evt.evaluation });
            if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
            toastTimerRef.current = window.setTimeout(() => {
              setScoreToast(null);
            }, 4_500);
          }
        } else if (evt.type === 'turn_chunk') {
          setStreamingTurnIndex(evt.turnIndex);
          setStreamingText((prev) => prev + evt.delta);
        } else if (evt.type === 'turn_chunk_reset') {
          setStreamingTurnIndex(evt.turnIndex);
          setStreamingText('');
        } else if (evt.type === 'turn_ready' || evt.type === 'report_ready') {
          onTurnOrReportReady(evt);
        } else if (evt.type === 'error') {
          setErrorMessage(evt.message);
        }
      }
    }
  };

  const handleToggleTts = () => {
    if (!ttsSupported) return;
    if (ttsEnabled) {
      setTtsEnabled(false);
      ttsEnabledRef.current = false;
      stopTts();
      return;
    }
    setTtsEnabled(true);
    ttsEnabledRef.current = true;
    if (!isIntroPending && !isStreaming && activeTurn) {
      playTurnSpeech(activeTurn.turnIndex, activeTurn.question, { forcePlay: true });
    }
  };

  const handleSubmitIntro = async (skip: boolean) => {
    if (isStreaming) return;
    const payload = SubmitIntroPitchRequestSchema.safeParse({
      introPitch: skip ? '' : introPitch,
      skip,
    });
    if (!payload.success) {
      setErrorMessage(
        isEn
          ? 'Please write at least 10 characters about your project pain point and owned module, or click "Skip & Start Round 1".'
          : (payload.error.issues[0]?.message ?? '请填写至少 10 字的开场自述，或点击跳过。'),
      );
      return;
    }

    stopTts();
    if (isRecording) {
      stopVoiceRecognition(false);
    }

    setErrorMessage('');
    setIsStreaming(true);
    setActiveStage('generating_question');
    setStageMessage(
      skip
        ? isEn
          ? 'Preparing your first code-grounded question…'
          : '正在基于核心代码生成第 1 轮提问…'
        : isEn
          ? 'Reviewing your project pitch and anchoring Round 1 to your source code…'
          : '正在结合你的项目自述，定位相关源码并生成第 1 问…',
    );
    setStreamingText('');
    setStreamingTurnIndex(1);

    try {
      const response = await fetch(`${apiBaseUrl}/api/interviews/${session.id}/intro-stream`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getClientHeaders() },
        body: JSON.stringify(payload.data),
      });

      if (!response.ok || !response.body) {
        const errBody = (await response.json().catch(() => null)) as ApiErrorPayload | null;
        setErrorMessage(formatApiError(errBody, response.status, isEn ? 'Start Round 1' : '开启第 1 轮'));
        return;
      }

      await consumeInterviewSseStream(response.body, (evt) => {
        if (evt.type === 'turn_ready') {
          const nextTurn = evt.session.turns[evt.session.turns.length - 1];
          setIntroPitch('');
          setStageMessage('');
          setActiveStage(null);
          setStreamingText('');
          setStreamingTurnIndex(null);
          setSelectedTurnIndex(evt.session.currentTurn);
          setMobileTab('chat');
          onSessionUpdate(evt.session);
          if (ttsEnabledRef.current && nextTurn) {
            autoSpokenTurnRef.current = nextTurn.turnIndex;
            playTurnSpeech(nextTurn.turnIndex, nextTurn.question, { forcePlay: true });
          }
        }
      });
    } catch {
      setErrorMessage(formatNetworkError('stream'));
    } finally {
      setIsStreaming(false);
    }
  };

  const handleSubmit = async (event?: React.FormEvent, overrideAnswer?: string) => {
    event?.preventDefault();
    if (isStreaming || isIntroPending) return;

    const submittedTurnIndex = session.currentTurn;
    const durationSec = clampDurationSec(turnDurationSec);
    const finalText = overrideAnswer ?? composedAnswer;
    lastSubmissionRef.current = { overrideAnswer };
    if (finalText.trim().length > 4_000) {
      setErrorMessage(`当前回答（含代码补丁）共 ${finalText.trim().length} 字，超出 4,000 字上限，请精简后再提交。`);
      return;
    }
    const parsed = SubmitAnswerRequestSchema.safeParse({ answer: finalText, durationSec });
    if (!parsed.success) {
      setErrorMessage(parsed.error.issues[0]?.message ?? '回答内容不合法。');
      return;
    }

    stopTts();
    if (isRecording) {
      stopVoiceRecognition(false);
    }

    setErrorMessage('');
    setIsStreaming(true);
    setActiveStage('evaluating_answer');
    setStageMessage(
      visibility.isRealistic
        ? isEn
          ? 'Interviewer is reviewing your answer…'
          : '面试官正在理解你的回答…'
        : '正在提交回答并启动评估管线…',
    );
    setStreamingText('');
    setStreamingTurnIndex(null);

    try {
      const response = await fetch(`${apiBaseUrl}/api/interviews/${session.id}/answer-stream`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getClientHeaders() },
        body: JSON.stringify(parsed.data),
      });

      if (!response.ok || !response.body) {
        const errBody = (await response.json().catch(() => null)) as ApiErrorPayload | null;
        setErrorMessage(formatApiError(errBody, response.status, '提交回答'));
        return;
      }

      await consumeInterviewSseStream(response.body, (evt) => {
        if (evt.type === 'turn_ready' || evt.type === 'report_ready') {
          clearTurnDraft(session.id, submittedTurnIndex);
          setAnswer('');
          setStructuredFields({ core: '', edge: '', tradeoff: '' });
          setCodePatch('');
          setShowPatchEditor(false);
          setStageMessage('');
          setActiveStage(null);
          setStreamingText('');
          setStreamingTurnIndex(null);
          if (evt.type === 'turn_ready') {
            setSelectedTurnIndex(evt.session.currentTurn);
          }
          onSessionUpdate(evt.session);
          if (evt.type === 'turn_ready' && ttsEnabledRef.current) {
            const nextTurn = evt.session.turns[evt.session.turns.length - 1];
            if (nextTurn) {
              autoSpokenTurnRef.current = nextTurn.turnIndex;
              playTurnSpeech(nextTurn.turnIndex, nextTurn.question, { forcePlay: true });
            }
          }
        }
      });
    } catch {
      setErrorMessage(formatNetworkError('stream'));
    } finally {
      setIsStreaming(false);
    }
  };

  const finishProgressLabel =
    elapsedSeconds < 12
      ? isEn
        ? 'Aggregating completed turns and computing 5D scores…'
        : '正在汇总已答轮次并计算五维评分…'
      : elapsedSeconds < 30
        ? isEn
          ? 'Verifying blind-spot file paths and line ranges…'
          : '正在校验盲区代码证据与行号范围…'
        : elapsedSeconds < 60
          ? isEn
            ? 'Generating bilingual STAR resume bullets (deep model running, ~30–90s remaining)…'
            : '正在并行生成深度评估与 STAR 简历改写（强模型深度推理中，约需 30–90s）…'
          : isEn
            ? 'Finalizing verification and report markdown (almost done, please keep this tab open)…'
            : '正在收尾证据强校验与报告排版（即将完成，请勿关闭页面）…';

  const handleFinishEarly = async () => {
    if (isStreaming || isFinishing || answeredCount < 1) return;
    stopTts();
    if (isRecording) {
      stopVoiceRecognition(false);
    }

    setErrorMessage('');
    setIsFinishing(true);
    setStageMessage('正在提前汇总已完成轮次并生成诊断报告…');
    try {
      const response = await fetch(`${apiBaseUrl}/api/interviews/${session.id}/finish`, {
        method: 'POST',
        headers: getClientHeaders(),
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
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="surface-card flex min-h-12 shrink-0 flex-wrap items-center justify-between gap-2 rounded-xl px-3.5 py-2 sm:px-4">
        <div className="flex min-w-0 flex-wrap items-center gap-2 font-mono text-xs">
          <Link
            href="/history"
            title="返回历史记录"
            aria-label="返回历史记录"
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-white/[0.08] bg-white/[0.03] text-zinc-400 transition-colors duration-150 hover:border-white/[0.16] hover:text-zinc-100"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
          </Link>
          <span className="truncate font-medium text-zinc-100">
            {session.owner}/{session.repo}
            <span className="text-zinc-500">@{session.commitSha.slice(0, 7)}</span>
          </span>
          <span className="tabular-nums-text shrink-0 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] text-emerald-300">
            {isIntroPending
              ? isEn
                ? 'Round 0 · Intro'
                : '开场自述 · 第 0 轮'
              : `第 ${session.currentTurn} / ${session.maxTurns} 轮`}
          </span>
          {!isIntroPending && activeBlueprint && (
            <span
              className={`hidden truncate rounded-md border px-2 py-0.5 font-sans text-[11px] md:inline-flex ${
                activeBlueprint.roundKind === 'stress_test'
                  ? 'border-amber-500/35 bg-amber-500/10 text-amber-200'
                  : activeBlueprint.roundKind === 'retrospective'
                    ? 'border-sky-500/35 bg-sky-500/10 text-sky-200'
                    : 'border-white/[0.08] bg-white/[0.04] text-zinc-300'
              }`}
            >
              {activeBlueprint.label}
            </span>
          )}
          {visibility.isRealistic && (
            <span className="hidden shrink-0 rounded-md border border-zinc-500/40 bg-zinc-500/10 px-2 py-0.5 font-sans text-[11px] text-zinc-200 sm:inline-flex">
              {INTERVIEW_MODE_LABELS.realistic}
            </span>
          )}
          {session.companyStyle && session.companyStyle !== 'general' && (
            <span className="hidden shrink-0 rounded-md border border-blue-400/30 bg-blue-500/10 px-2 py-0.5 font-sans text-[11px] text-blue-200 lg:inline-flex">
              {COMPANY_STYLE_LABELS[session.companyStyle]}
            </span>
          )}
          {session.seniority && (
            <span className="hidden shrink-0 rounded-md border border-white/[0.08] bg-white/[0.03] px-2 py-0.5 font-sans text-[11px] text-zinc-300 xl:inline-flex">
              {SENIORITY_LABELS[session.seniority]}
            </span>
          )}
          {!isIntroPending && visibility.showTopAvgScore && (
            <span className="tabular-nums-text hidden shrink-0 items-center gap-1 rounded-md border border-white/[0.08] bg-white/[0.03] px-2 py-0.5 text-[11px] text-zinc-300 sm:inline-flex">
              均分{' '}
              <strong className="text-zinc-100">
                {avgRubricScore !== null ? `${avgRubricScore}` : '--'}
              </strong>
            </span>
          )}
          {session.llmMode === 'mock' && (
            <span className="shrink-0 rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 font-sans text-[11px] text-amber-300">
              {LLM_MODE_LABELS.mock}
            </span>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {!isIntroPending && (
            <span
              title={
                isEn
                  ? 'Soft reference timer (gentle wrap-up hint after 03:00, never forces submit)'
                  : '单轮参考计时器（满 3 分钟仅柔和提示收束，绝不强制交卷）'
              }
              className={`tabular-nums-text inline-flex items-center gap-1 rounded-md border px-2 py-1 font-mono text-[11px] transition-colors duration-200 ${
                isTurnOverSoftLimit(turnDurationSec)
                  ? 'border-amber-500/40 bg-amber-500/10 text-amber-200'
                  : 'border-white/[0.08] bg-white/[0.03] text-zinc-300'
              }`}
            >
              <Clock className="h-3 w-3 shrink-0" />
              <span>{formatTurnDuration(turnDurationSec)}</span>
              {isTurnOverSoftLimit(turnDurationSec) && (
                <span className="hidden font-sans text-[10px] sm:inline">
                  {isEn ? '· Wrap up' : '· 建议收束'}
                </span>
              )}
            </span>
          )}
          {ttsSupported && (
            <button
              type="button"
              onClick={handleToggleTts}
              aria-pressed={ttsEnabled}
              title={
                ttsEnabled
                  ? isEn
                    ? 'Mute interviewer voice playback'
                    : '静音面试官语音播报'
                  : isEn
                    ? 'Enable interviewer voice playback'
                    : '开启面试官语音播报'
              }
              className={`inline-flex items-center gap-1 whitespace-nowrap rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors duration-150 active:scale-[0.98] ${
                ttsEnabled
                  ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/20'
                  : 'border-white/[0.1] bg-white/[0.03] text-zinc-400 hover:bg-white/[0.07] hover:text-zinc-200'
              }`}
            >
              {ttsEnabled ? (
                <Volume2 className="h-3.5 w-3.5" />
              ) : (
                <VolumeX className="h-3.5 w-3.5" />
              )}
              <span className="hidden sm:inline">
                {ttsEnabled
                  ? isEn
                    ? 'Voice On'
                    : '播报开'
                  : isEn
                    ? 'Voice Off'
                    : '播报关'}
              </span>
            </button>
          )}
          {answeredCount >= 1 && (
            <button
              type="button"
              disabled={isStreaming || isFinishing}
              onClick={() => {
                setConfirmReset(false);
                setConfirmFinish((prev) => !prev);
              }}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-white/[0.1] bg-white/[0.03] px-2.5 py-1.5 text-xs font-medium text-zinc-200 transition-colors duration-150 hover:bg-white/[0.07] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isFinishing ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Flag className="h-3.5 w-3.5" />
              )}
              {isFinishing ? `生成中 ${elapsedSeconds}s` : '提前交卷'}
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setConfirmFinish(false);
              setConfirmReset((prev) => !prev);
            }}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-white/[0.1] bg-white/[0.03] px-2.5 py-1.5 font-mono text-xs text-zinc-300 transition-colors duration-150 hover:bg-white/[0.07] hover:text-zinc-100 active:scale-[0.98]"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            重新开始
          </button>
        </div>
      </div>

      {confirmFinish && (
        <div
          role="alertdialog"
          aria-label="确认提前交卷"
          className="flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/35 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-100"
        >
          <span>
            确认提前交卷？将基于当前已作答的 {answeredCount} 轮内容生成诊断报告，未问轮次不会重复扣分。
          </span>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setConfirmFinish(false);
                void handleFinishEarly();
              }}
              className="rounded-md bg-amber-400 px-3 py-1 text-[11px] font-medium text-zinc-950 transition-colors duration-150 hover:bg-amber-300"
            >
              确认交卷
            </button>
            <button
              type="button"
              onClick={() => setConfirmFinish(false)}
              className="rounded-md border border-white/[0.15] px-2.5 py-1 text-[11px] text-zinc-200 transition-colors duration-150 hover:bg-white/[0.08]"
            >
              取消
            </button>
          </div>
        </div>
      )}

      {confirmReset && (
        <div
          role="alertdialog"
          aria-label="确认返回首页"
          className="flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-xl border border-white/[0.14] bg-[var(--bg-elevated)] px-4 py-2.5 text-xs text-zinc-200"
        >
          <span>
            确认离开当前面试返回首页？（已输入草稿会自动保存在本机，可随时从历史记录继续）
          </span>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setConfirmReset(false);
                stopTts();
                onReset();
              }}
              className="rounded-md bg-zinc-100 px-3 py-1 text-[11px] font-medium text-zinc-950 transition-colors duration-150 hover:bg-white"
            >
              确认返回
            </button>
            <button
              type="button"
              onClick={() => setConfirmReset(false)}
              className="rounded-md border border-white/[0.12] px-2.5 py-1 text-[11px] text-zinc-300 transition-colors duration-150 hover:bg-white/[0.08]"
            >
              取消
            </button>
          </div>
        </div>
      )}

      {visibility.showScoreToast && scoreToast && (
        <div
          role="status"
          className="flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-500/25 bg-emerald-500/[0.08] px-3.5 py-2 font-mono text-xs text-emerald-100"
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

      <div className="surface-card sticky top-14 z-20 flex shrink-0 rounded-xl p-1 font-mono text-[11px] lg:hidden">
        <button
          type="button"
          onClick={() => setMobileTab('chat')}
          className={`flex-1 rounded-lg py-2 font-medium transition-colors duration-150 ${
            mobileTab === 'chat' ? 'bg-zinc-100 text-zinc-950' : 'text-zinc-400'
          }`}
        >
          {isIntroPending
            ? isEn
              ? 'Intro Pitch'
              : '开场自述'
            : `对话 (${session.currentTurn}/${session.maxTurns})`}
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
          {isIntroPending ? (isEn ? 'Repo Overview' : '仓库概览') : '代码证据'}
        </button>
        {!isIntroPending && (
          <button
            type="button"
            onClick={() => {
              setMobileTab('challenge');
              setRightTab('challenge');
            }}
            className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg py-2 font-medium transition-colors duration-150 ${
              mobileTab === 'challenge' ? 'bg-zinc-100 text-zinc-950' : 'text-zinc-400'
            }`}
          >
            代码实战
            {inspectedTurn && solvedTurns[inspectedTurn.turnIndex] && (
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
            )}
          </button>
        )}
      </div>

      <div className="grid min-h-0 flex-1 gap-4 lg:grid-cols-12">
        <div
          className={`surface-card flex-col overflow-hidden rounded-xl lg:col-span-7 lg:flex lg:min-h-0 ${
            mobileTab === 'chat' ? 'flex' : 'hidden'
          }`}
        >
          {isIntroPending ? (
            <div className="flex min-h-0 flex-1 flex-col justify-between gap-4 overflow-y-auto p-5 sm:p-6">
              <div className="space-y-4">
                <div>
                  <span className="inline-flex items-center gap-1.5 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 font-mono text-[11px] text-emerald-300">
                    {isEn ? 'Round 0 · Optional Warm-up' : '第 0 轮 · 选填开场'}
                  </span>
                  <h2 className="mt-3 text-lg font-semibold tracking-tight text-zinc-50">
                    {isEn
                      ? '30–60s Project Intro Pitch'
                      : '30–60 秒项目开场自述'}
                  </h2>
                  <p className="mt-1.5 text-sm leading-relaxed text-zinc-400">
                    {isEn
                      ? 'Briefly share what problem this project solves and which module you owned. The interviewer will anchor Round 1 directly to your code—or skip straight in.'
                      : '用一两句话说说项目解决的核心痛点，以及你亲自负责的模块。面试官会顺着你的自述切入真实源码，也可以直接跳过开始第 1 问。'}
                  </p>
                </div>

                <ul className="grid gap-2 text-xs text-zinc-300 sm:grid-cols-2">
                  <li className="rounded-lg border border-white/[0.08] bg-[var(--bg-elevated)] px-3 py-2.5">
                    <span className="font-mono text-[10px] text-zinc-500">01</span>
                    <p className="mt-1 leading-relaxed">
                      {isEn
                        ? 'Problem & context: What bottleneck or user pain point drove this design?'
                        : '业务/技术痛点：这个项目解决了什么实际问题？'}
                    </p>
                  </li>
                  <li className="rounded-lg border border-white/[0.08] bg-[var(--bg-elevated)] px-3 py-2.5">
                    <span className="font-mono text-[10px] text-zinc-500">02</span>
                    <p className="mt-1 leading-relaxed">
                      {isEn ? (
                        <>
                          Your ownership:{' '}
                          <span className="hidden lg:inline">
                            Click a module on the right or name the key file/function you built.
                          </span>
                          <button
                            type="button"
                            onClick={() => setMobileTab('code')}
                            className="underline decoration-white/30 underline-offset-2 lg:hidden"
                          >
                            Switch to Repo Overview to pick a core file.
                          </button>
                        </>
                      ) : (
                        <>
                          个人负责模块：
                          <span className="hidden lg:inline">
                            可直接点击右侧核心文件名，点明你最想被深挖的部分。
                          </span>
                          <button
                            type="button"
                            onClick={() => setMobileTab('code')}
                            className="underline decoration-white/30 underline-offset-2 lg:hidden"
                          >
                            点击切换到「仓库概览」选择核心文件。
                          </button>
                        </>
                      )}
                    </p>
                  </li>
                </ul>

                {(isRecording || interimTranscript) && (
                  <div
                    role="status"
                    className="flex items-center gap-2 rounded-lg border border-emerald-500/25 bg-emerald-500/[0.06] px-3 py-2 text-xs text-zinc-300"
                  >
                    <span className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-emerald-400" />
                    <span className="min-w-0 truncate italic text-zinc-400">
                      {interimTranscript ||
                        (isEn
                          ? 'Listening… speak briefly about your project and owned modules.'
                          : '正在聆听，请简述项目痛点与负责模块…')}
                    </span>
                  </div>
                )}

                {speechNotice && (
                  <div
                    role="status"
                    className="flex items-start justify-between gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs leading-relaxed text-amber-100"
                  >
                    <div className="flex items-start gap-2">
                      <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                      <span>{speechNotice}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSpeechNotice('')}
                      aria-label={isEn ? 'Dismiss voice notice' : '关闭语音提示'}
                      className="shrink-0 text-amber-300/80 hover:text-amber-100"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}

                <div>
                  <textarea
                    rows={5}
                    maxLength={1_000}
                    value={introPitch}
                    disabled={isStreaming}
                    onChange={(e) => setIntroPitch(e.target.value)}
                    onKeyDown={(e) => {
                      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                        void handleSubmitIntro(false);
                      }
                    }}
                    placeholder={
                      isEn
                        ? 'Example: This service handles high-concurrency API caching. I owned cache deduplication and timeout fallbacks inside src/cache.ts...'
                        : '示例：这个项目解决了高并发请求重复回源的问题，我主要负责缓存去重与超时降级模块，核心逻辑在……'
                    }
                    className="w-full resize-none rounded-xl border border-white/[0.08] bg-[var(--bg-elevated)] px-3.5 py-3 text-sm leading-relaxed text-zinc-100 placeholder:text-zinc-500 transition-colors duration-150 focus:border-blue-400/60 focus:outline-none focus:ring-2 focus:ring-blue-400/20 disabled:opacity-60"
                  />
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] text-zinc-500">
                    <button
                      type="button"
                      disabled={isStreaming}
                      onClick={toggleVoiceInput}
                      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-sans text-[11px] transition active:scale-[0.98] disabled:opacity-50 ${
                        isRecording
                          ? 'border-emerald-400/60 bg-emerald-500/20 text-emerald-200'
                          : !speechSupported
                            ? 'border-white/[0.08] bg-white/[0.02] text-zinc-500 hover:text-zinc-300'
                            : 'border-white/[0.1] bg-white/[0.03] text-zinc-300 hover:bg-white/[0.08]'
                      }`}
                    >
                      {isRecording ? (
                        <>
                          <MicOff className="h-3 w-3" />
                          {isEn ? 'Stop Recording' : '停止录音'}
                        </>
                      ) : (
                        <>
                          <Mic className="h-3 w-3" />
                          {speechSupported
                            ? isEn
                              ? 'Voice Pitch'
                              : '语音口述'
                            : isEn
                              ? 'Voice Guide'
                              : '语音说明'}
                        </>
                      )}
                    </button>
                    <span className="tabular-nums-text">{introPitch.length} / 1000</span>
                  </div>
                </div>

                {streamingText && (
                  <div className="rounded-lg border border-white/[0.12] bg-[var(--bg-elevated)] p-4">
                    <p className="mb-2 font-mono text-[11px] text-emerald-400">
                      {isEn
                        ? 'Interviewer · Round 1 (streaming…)'
                        : '面试官 · 第 1 轮（流式提问中…）'}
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

                {errorMessage && (
                  <div
                    role="alert"
                    className="flex items-center gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200"
                  >
                    <AlertCircle className="h-3.5 w-3.5 shrink-0 text-rose-400" />
                    <span>{errorMessage}</span>
                  </div>
                )}
              </div>

              <div className="flex flex-col gap-2.5 border-t border-[var(--border-subtle)] pt-4 sm:flex-row">
                <button
                  type="button"
                  disabled={isStreaming}
                  onClick={() => void handleSubmitIntro(false)}
                  className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg bg-zinc-100 px-4 py-2.5 text-sm font-medium text-zinc-950 transition-colors duration-150 hover:bg-white active:scale-[0.985] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {isStreaming ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      {stageMessage || (isEn ? 'Starting Round 1…' : '正在生成第 1 问…')}
                    </>
                  ) : (
                    <>
                      <Send className="h-4 w-4" />
                      {isEn ? 'Submit Intro & Start Round 1' : '提交自述，进入第 1 问'}
                    </>
                  )}
                </button>
                <button
                  type="button"
                  disabled={isStreaming}
                  onClick={() => void handleSubmitIntro(true)}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-white/[0.12] bg-white/[0.03] px-4 py-2.5 text-sm font-medium text-zinc-200 transition-colors duration-150 hover:bg-white/[0.08] active:scale-[0.985] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <SkipForward className="h-4 w-4" />
                  {isEn ? 'Skip & Start Round 1' : '跳过，直接开问'}
                </button>
              </div>
            </div>
          ) : (
          <>
          <div
            ref={chatScrollRef}
            className="min-h-0 max-h-[52dvh] flex-1 space-y-4 overflow-y-auto p-4 sm:max-h-[58dvh] sm:p-5 lg:max-h-none"
          >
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
                      <div className="flex items-center gap-2">
                        {ttsSupported && (
                          <button
                            type="button"
                            onClick={() => playTurnSpeech(turn.turnIndex, turn.question)}
                            title={
                              speakingTurnIndex === turn.turnIndex
                                ? isEn
                                  ? 'Stop playback'
                                  : '停止朗读'
                                : isEn
                                  ? 'Replay this question'
                                  : '朗读 / 重播本题'
                            }
                            aria-label={
                              speakingTurnIndex === turn.turnIndex
                                ? isEn
                                  ? 'Stop playback'
                                  : '停止朗读'
                                : isEn
                                  ? 'Replay this question'
                                  : '朗读本题'
                            }
                            className={`inline-flex h-6 w-6 items-center justify-center rounded border transition-colors duration-150 ${
                              speakingTurnIndex === turn.turnIndex
                                ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-300'
                                : 'border-white/[0.08] bg-white/[0.03] text-zinc-400 hover:border-white/[0.18] hover:text-zinc-100'
                            }`}
                          >
                            {speakingTurnIndex === turn.turnIndex ? (
                              <VolumeX className="h-3 w-3" />
                            ) : (
                              <Volume2 className="h-3 w-3" />
                            )}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedTurnIndex(turn.turnIndex);
                            setRightTab('evidence');
                            setMobileTab('code');
                          }}
                          className="break-all rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-left text-sky-300 hover:border-sky-500/60"
                        >
                          {turn.evidence.filePath}:L{turn.evidence.startLine}-L{turn.evidence.endLine}
                        </button>
                      </div>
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

                      {visibility.showTurnEvaluationCard && evaluation && (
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
                    <span>
                      {elapsedSeconds >= 60 && !streamingText
                        ? isEn
                          ? `${stageMessage} (deep model reasoning—almost ready, thanks for waiting)`
                          : `${stageMessage}（强模型仍在深度推理中，请再稍候片刻）`
                        : elapsedSeconds >= 30 && !streamingText
                          ? isEn
                            ? `${stageMessage} (still running smoothly)`
                            : `${stageMessage}（仍在正常处理中）`
                          : stageMessage}
                    </span>
                  </div>
                  <span className="tabular-nums-text shrink-0 text-[11px] text-emerald-300/90">
                    {elapsedSeconds}s
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-1.5 text-[10px]">
                  {(visibility.isRealistic
                    ? [
                        {
                          key: 'eval',
                          label: isEn ? '① Listening' : '① 理解回答',
                          done: activeStage !== 'evaluating_answer' && activeStage !== null,
                          active: activeStage === 'evaluating_answer',
                        },
                        {
                          key: 'verify',
                          label: isEn ? '② Inspecting' : '② 定位源码',
                          done:
                            activeStage === 'generating_question' ||
                            activeStage === 'generating_report',
                          active:
                            activeStage === 'selecting_evidence' ||
                            activeStage === 'verifying_evidence',
                        },
                        {
                          key: 'gen',
                          label: isEn ? '③ Asking' : '③ 组织追问',
                          done: false,
                          active:
                            activeStage === 'generating_question' ||
                            activeStage === 'generating_report',
                        },
                      ]
                    : [
                        {
                          key: 'eval',
                          label: '① 评估回答',
                          done: activeStage !== 'evaluating_answer' && activeStage !== null,
                          active: activeStage === 'evaluating_answer',
                        },
                        {
                          key: 'verify',
                          label: '② 校验证据',
                          done:
                            activeStage === 'generating_question' ||
                            activeStage === 'generating_report',
                          active:
                            activeStage === 'selecting_evidence' ||
                            activeStage === 'verifying_evidence',
                        },
                        {
                          key: 'gen',
                          label: '③ 生成追问',
                          done: false,
                          active:
                            activeStage === 'generating_question' ||
                            activeStage === 'generating_report',
                        },
                      ]
                  ).map((step) => (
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

          <form
            onSubmit={handleSubmit}
            className="flex shrink-0 flex-col border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] lg:max-h-[58%]"
          >
            <div className="min-h-0 flex-1 overflow-y-auto p-3.5 pb-2 sm:p-4 sm:pb-2">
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

            {visibility.showProgressiveHints && hintLevel >= 1 && activeHints && (
              <div className="mb-3 space-y-2.5 rounded-xl border border-amber-500/25 bg-amber-500/[0.06] px-3.5 py-3 text-xs leading-relaxed text-zinc-200">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px]">
                    {[
                      { lvl: 1 as const, label: '1 思路方向' },
                      { lvl: 2 as const, label: '2 关键线索' },
                      { lvl: 3 as const, label: '3 答题骨架' },
                    ].map((step) => (
                      <span
                        key={step.lvl}
                        className={`rounded-md border px-2 py-0.5 ${
                          hintLevel >= step.lvl
                            ? 'border-amber-400/40 bg-amber-500/15 text-amber-200'
                            : 'border-white/[0.08] bg-white/[0.03] text-zinc-500'
                        }`}
                      >
                        {step.label}
                      </span>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => setHintLevel(0)}
                    className="font-mono text-[10px] text-zinc-400 transition-colors duration-150 hover:text-zinc-100"
                  >
                    收起提示
                  </button>
                </div>

                <div className="space-y-2 text-[11px] leading-relaxed">
                  <p className="text-zinc-200">
                    <span className="font-mono text-amber-300">L1 思路方向：</span>
                    {activeHints.level1}
                  </p>
                  {hintLevel >= 2 && (
                    <p className="border-t border-amber-500/15 pt-2 text-zinc-200">
                      <span className="font-mono text-amber-300">L2 关键线索：</span>
                      {activeHints.level2}
                    </p>
                  )}
                  {hintLevel >= 3 && (
                    <p className="border-t border-amber-500/15 pt-2 text-zinc-200">
                      <span className="font-mono text-emerald-300">L3 答题骨架：</span>
                      {activeHints.level3}
                    </p>
                  )}
                </div>

                {hintLevel < 3 && (
                  <div className="flex items-center justify-end pt-0.5">
                    <button
                      type="button"
                      onClick={() => setHintLevel((prev) => (prev === 1 ? 2 : 3))}
                      className="rounded-md border border-amber-400/35 bg-amber-500/10 px-2.5 py-1 text-[11px] font-medium text-amber-200 transition-colors duration-150 hover:bg-amber-500/20"
                    >
                      {hintLevel === 1
                        ? '展开第 2 级：关键代码线索'
                        : '展开第 3 级：高分答题骨架'}
                    </button>
                  </div>
                )}
              </div>
            )}

            {(isRecording || interimTranscript) && (
              <div
                role="status"
                className="mb-2.5 flex items-center gap-2 rounded-lg border border-emerald-500/25 bg-emerald-500/[0.06] px-3 py-2 text-xs text-zinc-300"
              >
                <span className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-emerald-400" />
                <span className="min-w-0 truncate italic text-zinc-400">
                  {interimTranscript || '正在聆听，请直接口述你的实现思路…'}
                </span>
              </div>
            )}

            {speechNotice && (
              <div
                role="status"
                className="mb-2.5 flex items-start justify-between gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs leading-relaxed text-amber-100"
              >
                <div className="flex items-start gap-2">
                  <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                  <span>{speechNotice}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setSpeechNotice('')}
                  aria-label="关闭语音提示"
                  className="shrink-0 text-amber-300/80 transition-colors duration-150 hover:text-amber-100"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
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

              {visibility.showAnswerSignalChips && (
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
              )}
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
                <textarea
                  rows={2}
                  value={structuredFields.core}
                  onChange={(e) =>
                    setStructuredFields((prev) => ({ ...prev, core: e.target.value }))
                  }
                  onKeyDown={(e) => {
                    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                      e.preventDefault();
                      void handleSubmit();
                    }
                  }}
                  placeholder="① 核心实现：关键函数/状态流转（可点右侧行号引用）"
                  className="w-full resize-none rounded-xl border border-white/[0.08] bg-[var(--bg-elevated)]/90 px-3.5 py-2 text-xs leading-relaxed text-slate-100 placeholder:text-slate-600 focus:border-emerald-500/60 focus:outline-none"
                />
                <textarea
                  rows={2}
                  value={structuredFields.edge}
                  onChange={(e) =>
                    setStructuredFields((prev) => ({ ...prev, edge: e.target.value }))
                  }
                  onKeyDown={(e) => {
                    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                      e.preventDefault();
                      void handleSubmit();
                    }
                  }}
                  placeholder="② 边界与并发：超时、重试、锁、空值兜底"
                  className="w-full resize-none rounded-xl border border-white/[0.08] bg-[var(--bg-elevated)]/90 px-3.5 py-2 text-xs leading-relaxed text-slate-100 placeholder:text-slate-600 focus:border-emerald-500/60 focus:outline-none"
                />
                <textarea
                  rows={2}
                  value={structuredFields.tradeoff}
                  onChange={(e) =>
                    setStructuredFields((prev) => ({ ...prev, tradeoff: e.target.value }))
                  }
                  onKeyDown={(e) => {
                    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                      e.preventDefault();
                      void handleSubmit();
                    }
                  }}
                  placeholder="③ 取舍与量化：备选方案对比、复杂度/命中率/P95"
                  className="w-full resize-none rounded-xl border border-white/[0.08] bg-[var(--bg-elevated)]/90 px-3.5 py-2 text-xs leading-relaxed text-slate-100 placeholder:text-slate-600 focus:border-emerald-500/60 focus:outline-none"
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
                  minHeight="110px"
                  maxHeight="180px"
                  ariaLabel="改写代码补丁编辑器"
                />
              </div>
            )}
            </div>

            <div className="shrink-0 border-t border-white/[0.06] px-3.5 pb-3.5 pt-2.5 sm:px-4 sm:pb-4">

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
                {visibility.showProgressiveHints && (
                  <button
                    type="button"
                    disabled={hintLoading || !activeTurn}
                    onClick={() => void handleToggleHint()}
                    className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-sans text-[11px] transition active:scale-[0.98] disabled:opacity-50 ${
                      hintLevel > 0
                        ? 'border-amber-400/50 bg-amber-500/15 text-amber-200'
                        : 'border-white/[0.1] bg-white/[0.03] text-slate-300 hover:bg-white/[0.08]'
                    }`}
                  >
                    {hintLoading ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <Lightbulb className="h-3 w-3" />
                    )}
                    {hintLoading ? '生成提示中…' : hintLevel > 0 ? '收起提示' : '需要提示'}
                  </button>
                )}
                <button
                  type="button"
                  disabled={isStreaming || isFinishing || !activeTurn}
                  onClick={() => {
                    if (!activeTurn) return;
                    void handleSubmit(
                      undefined,
                      isEn
                        ? `[SKIP] I am not familiar with ${activeTurn.evidence.symbolName} right now; please move on to the next topic.`
                        : `[跳过本题] 当前对 ${activeTurn.evidence.symbolName} 暂不熟悉，请给出参考思路并进入下一题。`,
                    );
                  }}
                  className="inline-flex items-center gap-1 rounded-full border border-white/[0.1] bg-white/[0.03] px-2.5 py-0.5 font-sans text-[11px] text-slate-300 transition hover:bg-white/[0.08] active:scale-[0.98] disabled:opacity-50"
                >
                  <SkipForward className="h-3 w-3" />
                  {isEn ? 'Skip Turn' : '跳过本题'}
                </button>
                <button
                  type="button"
                  disabled={isStreaming}
                  onClick={toggleVoiceInput}
                  title={
                    speechSupported
                      ? isRecording
                        ? '点击停止语音识别'
                        : '点击开启浏览器语音口述'
                      : '查看语音口述与系统听写替代方案'
                  }
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-sans text-[11px] transition active:scale-[0.98] disabled:opacity-50 ${
                    isRecording
                      ? 'border-emerald-400/60 bg-emerald-500/20 text-emerald-200'
                      : !speechSupported
                        ? 'border-white/[0.08] bg-white/[0.02] text-zinc-500 hover:text-zinc-300'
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
                      {speechSupported ? '语音口述' : '语音说明'}
                    </>
                  )}
                </button>
              </div>
              <span
                className={`tabular-nums-text ${
                  isOverAnswerLimit
                    ? 'font-medium text-rose-400'
                    : composedAnswer.length > 3800
                      ? 'text-amber-300'
                      : ''
                }`}
              >
                {composedAnswer.length} / 4000
                {isOverAnswerLimit ? `（超出 ${composedAnswer.length - 4000} 字）` : ''}
              </span>
            </div>

            {isOverAnswerLimit && (
              <p role="alert" className="mb-2.5 text-[11px] text-rose-300">
                当前回答（含代码补丁）超出 4,000 字上限，请精简 {composedAnswer.length - 4000} 字后再提交（不会静默截断你的内容）。
              </p>
            )}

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
                  onClick={() =>
                    void handleSubmit(undefined, lastSubmissionRef.current?.overrideAnswer)
                  }
                  disabled={isStreaming}
                  className="shrink-0 rounded-lg border border-rose-400/50 px-2.5 py-1 font-mono text-[11px] text-rose-100 transition hover:bg-rose-500/20 disabled:opacity-50"
                >
                  重试本轮
                </button>
              </div>
            )}

            <button
              type="submit"
              disabled={isStreaming || isOverAnswerLimit}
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
            </div>
          </form>
          </>
          )}
        </div>

        <aside
          className={`min-h-0 flex-col gap-3 lg:col-span-5 lg:flex lg:overflow-hidden ${
            mobileTab === 'code' || mobileTab === 'challenge' ? 'flex' : 'hidden'
          }`}
        >
          <button
            type="button"
            onClick={() => setMobileTab('chat')}
            className="inline-flex w-fit shrink-0 items-center gap-1.5 rounded-lg border border-white/[0.1] bg-white/[0.03] px-2.5 py-1.5 font-mono text-[11px] text-zinc-300 transition-colors duration-150 hover:bg-white/[0.07] hover:text-zinc-100 lg:hidden"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            {isIntroPending ? (isEn ? 'Back to Intro' : '返回自述') : '返回作答'}
          </button>

          {isIntroPending ? (
            <div className="surface-card flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto rounded-xl p-5">
              <div>
                <h3 className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
                  <Code2 className="h-4 w-4 text-zinc-400" />
                  {isEn ? 'Core Modules Snapshot' : '仓库核心模块速览'}
                </h3>
                <p className="mt-1 text-xs text-zinc-400">
                  {isEn
                    ? 'Click any module below to mention it in your intro pitch.'
                    : '点击下方核心文件，可快速插入到左侧自述中。'}
                </p>
              </div>

              {session.repoAnalysis.techStackFingerprints &&
                session.repoAnalysis.techStackFingerprints.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {session.repoAnalysis.techStackFingerprints.slice(0, 8).map((fp) => (
                      <span
                        key={fp.id}
                        className="rounded-md border border-white/[0.08] bg-[var(--bg-elevated)] px-2 py-0.5 font-mono text-[11px] text-zinc-300"
                      >
                        {fp.name}
                      </span>
                    ))}
                  </div>
                )}

              <div className="space-y-2">
                {session.repoAnalysis.indexedFiles.slice(0, 6).map((file) => (
                  <button
                    key={file.path}
                    type="button"
                    onClick={() => {
                      setIntroPitch((prev) => {
                        if (prev.includes(file.path)) return prev;
                        const next = prev.trim() ? `${prev.trim()} ${file.path}` : file.path;
                        return next.slice(0, 1_000);
                      });
                      setMobileTab('chat');
                    }}
                    className="flex w-full items-center justify-between gap-2 rounded-lg border border-white/[0.08] bg-[var(--bg-elevated)] px-3 py-2 text-left transition-colors duration-150 hover:border-blue-400/40 hover:bg-white/[0.05]"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-mono text-xs text-zinc-200">{file.path}</p>
                      {file.symbols.length > 0 && (
                        <p className="mt-0.5 truncate font-mono text-[10px] text-zinc-500">
                          {file.symbols
                            .slice(0, 3)
                            .map((s) => s.name)
                            .join(' · ')}
                        </p>
                      )}
                    </div>
                    <span className="shrink-0 font-mono text-[10px] text-zinc-500">
                      {file.language}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <>
              <div className="surface-card hidden shrink-0 rounded-xl p-1 font-mono text-[11px] lg:flex">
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
              {isJsChallengeTurn ? '代码实战 (沙箱)' : '代码实战 (AI Review)'}
              {inspectedTurn && solvedTurns[inspectedTurn.turnIndex] && (
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
              )}
            </button>
          </div>

          <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
            {inspectedTurn && (
              <>
                <div
                  className={
                    rightTab === 'evidence'
                      ? 'flex min-h-0 flex-1 flex-col overflow-hidden'
                      : 'hidden'
                  }
                >
                  <CodeEvidencePanel
                    fillHeight
                    turn={inspectedTurn}
                    indexedFile={inspectedFile}
                    importHub={session.repoAnalysis.importHubs?.find(
                      (h) => h.path === inspectedTurn.evidence.filePath,
                    )}
                    onCiteLine={handleCiteLine}
                    onOpenPatchEditor={handleOpenPatchEditor}
                  />
                </div>
                <div
                  className={
                    rightTab === 'challenge'
                      ? 'min-h-0 flex-1 overflow-y-auto'
                      : 'hidden'
                  }
                >
                  <CodeChallengePanel
                    apiBaseUrl={apiBaseUrl}
                    sessionId={session.id}
                    turn={inspectedTurn}
                    fileLanguage={inspectedFile?.language}
                    cachedChallenge={challengesByTurn[inspectedTurn.turnIndex]}
                    isEn={isEn}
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
                </div>
              </>
            )}
          </div>
            </>
          )}
        </aside>
      </div>
    </div>
  );
}

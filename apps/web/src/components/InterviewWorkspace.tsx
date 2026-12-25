'use client';

import { useState } from 'react';
import {
  SubmitAnswerRequestSchema,
  type InterviewSessionState,
  type SseInterviewEvent,
} from '@codegrill/shared';
import {
  AlertCircle,
  Code2,
  Loader2,
  RotateCcw,
  Send,
  ShieldCheck,
  Terminal,
} from 'lucide-react';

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
  const [streamingText, setStreamingText] = useState('');
  const [streamingTurnIndex, setStreamingTurnIndex] = useState<number | null>(null);
  const [errorMessage, setErrorMessage] = useState('');
  const [selectedTurnIndex, setSelectedTurnIndex] = useState<number>(session.currentTurn);

  const inspectedTurn =
    session.turns.find((t) => t.turnIndex === selectedTurnIndex) ??
    session.turns[session.turns.length - 1];

  const handleSubmit = async (event?: React.FormEvent) => {
    event?.preventDefault();
    if (isStreaming) return;

    const parsed = SubmitAnswerRequestSchema.safeParse({ answer });
    if (!parsed.success) {
      setErrorMessage(parsed.error.issues[0]?.message ?? '回答内容不合法。');
      return;
    }

    setErrorMessage('');
    setIsStreaming(true);
    setStreamingText('');
    setStreamingTurnIndex(null);

    try {
      const response = await fetch(`${apiBaseUrl}/api/interviews/${session.id}/answer-stream`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(parsed.data),
      });

      if (!response.ok || !response.body) {
        setErrorMessage(`提交回答失败（HTTP ${response.status}），请稍后重试。`);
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
          if (evt.type === 'turn_chunk') {
            setStreamingTurnIndex(evt.turnIndex);
            setStreamingText((prev) => prev + evt.delta);
          } else if (evt.type === 'turn_ready') {
            setAnswer('');
            setStreamingText('');
            setStreamingTurnIndex(null);
            setSelectedTurnIndex(evt.session.currentTurn);
            onSessionUpdate(evt.session);
          } else if (evt.type === 'report_ready') {
            setAnswer('');
            setStreamingText('');
            setStreamingTurnIndex(null);
            onSessionUpdate(evt.session);
          } else if (evt.type === 'error') {
            setErrorMessage(evt.message);
          }
        }
      }
    } catch {
      setErrorMessage('流式连接中断，请确认后端服务正在运行后重试。');
    } finally {
      setIsStreaming(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-800 bg-[#11161f] px-5 py-3.5">
        <div className="flex flex-wrap items-center gap-3 font-mono text-xs">
          <span className="inline-flex items-center gap-1.5 text-slate-100">
            <Terminal className="h-4 w-4 text-emerald-400" />
            {session.owner}/{session.repo}@{session.commitSha.slice(0, 7)}
          </span>
          <span className="rounded border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 text-emerald-300">
            Turn {session.currentTurn} / {session.maxTurns}
          </span>
          <span className="rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-slate-300">
            {session.targetRole}
          </span>
          <span
            className={`rounded border px-2 py-0.5 ${
              session.llmMode === 'live'
                ? 'border-sky-500/40 bg-sky-500/10 text-sky-300'
                : 'border-amber-500/40 bg-amber-500/10 text-amber-300'
            }`}
          >
            LLM: {session.llmMode}
          </span>
        </div>
        <button
          type="button"
          onClick={onReset}
          className="inline-flex items-center gap-1.5 rounded border border-slate-700 px-2.5 py-1 font-mono text-xs text-slate-300 transition hover:border-slate-500 hover:text-white"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          重新开始
        </button>
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        <div className="flex flex-col rounded-lg border border-slate-800 bg-[#11161f] lg:col-span-7">
          <div className="max-h-[540px] flex-1 space-y-5 overflow-y-auto p-5">
            {session.turns.map((turn) => (
              <div key={turn.turnIndex} className="space-y-3">
                <div
                  className={`rounded-lg border p-4 transition ${
                    inspectedTurn?.turnIndex === turn.turnIndex
                      ? 'border-emerald-500/40 bg-[#0b0e14]'
                      : 'border-slate-800 bg-[#0b0e14]/70'
                  }`}
                >
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2 font-mono text-[11px]">
                    <span className="text-emerald-400">
                      面试官 · 第 {turn.turnIndex} / {session.maxTurns} 轮
                    </span>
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
                  <div className="ml-6 rounded-lg border border-slate-700/80 bg-slate-900/60 p-3.5">
                    <p className="mb-1 font-mono text-[11px] text-slate-400">你的回答</p>
                    <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-200">
                      {turn.userAnswer}
                    </p>
                  </div>
                )}
              </div>
            ))}

            {streamingText && (
              <div className="rounded-lg border border-emerald-500/40 bg-[#0b0e14] p-4">
                <p className="mb-2 font-mono text-[11px] text-emerald-400">
                  面试官 · 第 {streamingTurnIndex ?? session.currentTurn + 1} 轮（流式追问中…）
                </p>
                <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-100">
                  {streamingText}
                </p>
              </div>
            )}
          </div>

          <form onSubmit={handleSubmit} className="border-t border-slate-800 p-4">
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
                  ? '最后一轮回答：提交后将自动生成《面试盲区诊断 + STAR 简历改写报告》…（Ctrl+Enter 提交）'
                  : '输入你的技术思路、权衡考量或边界处理…（Ctrl+Enter 提交）'
              }
              className="mb-3 w-full resize-none rounded border border-slate-700 bg-[#0b0e14] px-3 py-2 text-sm text-slate-100 placeholder:text-slate-600 focus:border-emerald-500 focus:outline-none"
            />

            {errorMessage && (
              <div
                role="alert"
                className="mb-3 flex items-start gap-2 rounded border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200"
              >
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-400" />
                <span>{errorMessage}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={isStreaming}
              className="inline-flex w-full items-center justify-center gap-2 rounded bg-emerald-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isStreaming ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  {session.currentTurn >= session.maxTurns
                    ? '正在生成盲区诊断与 STAR 报告…'
                    : '正在核验代码证据并流式生成下一轮追问…'}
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

        <aside className="flex flex-col gap-4 lg:col-span-5">
          {inspectedTurn && (
            <div className="rounded-lg border border-slate-800 bg-[#11161f] p-5">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="flex items-center gap-2 text-sm font-medium text-slate-100">
                  <Code2 className="h-4 w-4 text-sky-400" />
                  当前拷打代码证据
                </h3>
                <span className="inline-flex items-center gap-1 font-mono text-[11px] text-emerald-400">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  已校验
                </span>
              </div>

              <div className="mb-3 space-y-1.5 rounded border border-slate-800 bg-[#0b0e14] p-3 font-mono text-xs">
                <p className="break-all text-emerald-300">{inspectedTurn.evidence.filePath}</p>
                <p className="text-slate-300">
                  symbol: <span className="text-sky-300">{inspectedTurn.evidence.symbolName}</span>{' '}
                  <span className="text-slate-500">
                    [L{inspectedTurn.evidence.startLine}-L{inspectedTurn.evidence.endLine}]
                  </span>
                </p>
                <p className="font-sans text-[11px] text-slate-400">
                  考察意图：{inspectedTurn.intent}
                </p>
              </div>

              <pre className="max-h-[380px] overflow-auto rounded border border-slate-800 bg-[#0b0e14] p-3 font-mono text-[11px] leading-relaxed text-slate-300">
                {inspectedTurn.codeSnippet}
              </pre>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}

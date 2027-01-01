'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type { ImportHub, IndexedFile, InterviewTurnRecord } from '@codegrill/shared';
import {
  Check,
  Code2,
  ExternalLink,
  Eye,
  EyeOff,
  Maximize2,
  Minimize2,
  Network,
  PencilLine,
  ShieldCheck,
} from 'lucide-react';
import {
  buildHighlightCacheKey,
  resolveShikiLanguage,
  tokenizeCodeLines,
  type HighlightToken,
} from '../lib/shiki-highlighter';

interface CodeEvidencePanelProps {
  turn: InterviewTurnRecord;
  indexedFile?: IndexedFile;
  importHub?: ImportHub;
  onCiteLine?: (lineNumber: number, content: string) => void;
  onOpenPatchEditor?: (initialCode: string) => void;
  fillHeight?: boolean;
}

const CLOZE_SIGNAL_REGEX = /\b(if|return|await|catch|throw|try|match)\b|=>|(?<![=!<>])=(?![=>])/;

export function CodeEvidencePanel({
  turn,
  indexedFile,
  importHub,
  onCiteLine,
  onOpenPatchEditor,
  fillHeight = false,
}: CodeEvidencePanelProps) {
  const [expanded, setExpanded] = useState(false);
  const [clozeMode, setClozeMode] = useState(false);
  const [citedLine, setCitedLine] = useState<number | null>(null);
  const codeScrollRef = useRef<HTMLDivElement | null>(null);
  const [tokenState, setTokenState] = useState<{
    key: string;
    lines: HighlightToken[][];
  } | null>(null);

  useEffect(() => {
    setExpanded(false);
    setClozeMode(false);
    setCitedLine(null);
  }, [turn.turnIndex]);

  const slice = turn.codeSlice;
  const fullLines = indexedFile?.fullContent ? indexedFile.fullContent.split(/\r?\n/) : null;
  const highlightStart = slice?.highlightStart ?? turn.evidence.startLine;
  const highlightEnd = slice?.highlightEnd ?? turn.evidence.endLine;

  useEffect(() => {
    if (!expanded) return;
    const container = codeScrollRef.current;
    if (!container) return;
    const raf = window.requestAnimationFrame(() => {
      const target = container.querySelector<HTMLElement>(`[data-line="${highlightStart}"]`);
      if (target && typeof target.scrollIntoView === 'function') {
        target.scrollIntoView({ block: 'center' });
      } else if (target) {
        container.scrollTop = Math.max(0, target.offsetTop - container.clientHeight / 2);
      }
    });
    return () => window.cancelAnimationFrame(raf);
  }, [expanded, highlightStart, turn.turnIndex]);

  const displayLines = useMemo(
    () =>
      expanded && fullLines
        ? fullLines.map((content, idx) => ({ lineNumber: idx + 1, content }))
        : slice
          ? slice.lines
          : turn.codeSnippet
              .split(/\r?\n/)
              .map((content, idx) => ({ lineNumber: idx + 1, content })),
    [expanded, fullLines, slice, turn.codeSnippet],
  );

  const resolvedLang = useMemo(
    () => resolveShikiLanguage(indexedFile?.language, turn.evidence.filePath),
    [indexedFile?.language, turn.evidence.filePath],
  );

  const codeText = useMemo(
    () => displayLines.map((row) => row.content).join('\n'),
    [displayLines],
  );

  const highlightKey = useMemo(
    () => buildHighlightCacheKey(codeText, resolvedLang),
    [codeText, resolvedLang],
  );

  useEffect(() => {
    if (!resolvedLang) {
      return;
    }

    let cancelled = false;
    void tokenizeCodeLines(codeText, resolvedLang).then((lines) => {
      if (cancelled || !lines) return;
      setTokenState({ key: highlightKey, lines });
    });

    return () => {
      cancelled = true;
    };
  }, [codeText, resolvedLang, highlightKey]);

  const activeTokenLines =
    tokenState && tokenState.key === highlightKey && tokenState.lines.length === displayLines.length
      ? tokenState.lines
      : null;

  const clozeLineSet = useMemo(() => {
    const picked = new Set<number>();
    const candidates = displayLines.filter((row) => {
      if (row.lineNumber < highlightStart || row.lineNumber > highlightEnd) return false;
      const t = row.content.trim();
      if (t.length < 6) return false;
      if (t.startsWith('//') || t.startsWith('#') || t.startsWith('/*') || t.startsWith('*')) {
        return false;
      }
      if (/^[{}[\]();,]+$/.test(t)) return false;
      return CLOZE_SIGNAL_REGEX.test(t);
    });
    for (const row of candidates.slice(0, 3)) {
      picked.add(row.lineNumber);
    }
    return picked;
  }, [displayLines, highlightStart, highlightEnd]);

  const handleCite = (lineNumber: number, content: string) => {
    if (!onCiteLine) return;
    onCiteLine(lineNumber, content);
    setCitedLine(lineNumber);
    window.setTimeout(() => {
      setCitedLine((prev) => (prev === lineNumber ? null : prev));
    }, 1500);
  };

  const handleOpenPatch = () => {
    if (!onOpenPatchEditor) return;
    const highlighted = displayLines
      .filter((row) => row.lineNumber >= highlightStart && row.lineNumber <= highlightEnd)
      .slice(0, 40)
      .map((row) => row.content)
      .join('\n');
    onOpenPatchEditor(highlighted);
  };

  return (
    <div
      className={`surface-card rounded-xl p-4 sm:p-5 ${
        fillHeight ? 'flex min-h-0 flex-1 flex-col overflow-hidden' : ''
      }`}
    >
      <div className="mb-3 flex shrink-0 items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-medium text-zinc-100">
          <Code2 className="h-4 w-4 text-zinc-400" />
          精准代码证据定位
        </h3>
        <span className="inline-flex items-center gap-1 font-mono text-[11px] text-emerald-400">
          <ShieldCheck className="h-3.5 w-3.5" />
          已校验
        </span>
      </div>

      <div className="mb-3 shrink-0 space-y-1.5 rounded-lg border border-white/[0.08] bg-[var(--bg-elevated)] p-3 font-mono text-xs">
        <div className="flex items-start justify-between gap-2">
          <span className="break-all text-zinc-100">{turn.evidence.filePath}</span>
          {slice?.githubUrl && (
            <a
              href={slice.githubUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex shrink-0 items-center gap-1 rounded-md border border-white/[0.1] bg-white/[0.03] px-1.5 py-0.5 text-[10px] text-zinc-300 transition-colors duration-150 hover:border-white/[0.2] hover:text-zinc-50"
            >
              GitHub
              <ExternalLink className="h-2.5 w-2.5" />
            </a>
          )}
        </div>
        <p className="text-zinc-300">
          定位符号：<span className="text-blue-400">{turn.evidence.symbolName}</span>{' '}
          <span className="tabular-nums-text text-zinc-500">
            [L{highlightStart}-L{highlightEnd}]
          </span>
        </p>
        <p className="min-w-0 break-words font-sans text-[11px] text-zinc-400">
          考察意图：{turn.intent}
        </p>
        {importHub && (importHub.inDegree > 0 || importHub.outDegree > 0) && (
          <p className="inline-flex items-center gap-1.5 rounded-md border border-white/[0.1] bg-white/[0.04] px-2 py-0.5 font-sans text-[10px] text-zinc-300">
            <Network className="h-3 w-3 text-zinc-400" />
            核心枢纽 · 被引用 {importHub.inDegree} 次 · 引用 {importHub.outDegree} 个模块
          </p>
        )}
      </div>

      <div
        className={`overflow-hidden rounded-lg border border-white/[0.08] bg-[var(--bg-elevated)] ${
          fillHeight ? 'flex min-h-0 flex-1 flex-col' : ''
        }`}
      >
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-3 py-2 font-mono text-[10px] text-zinc-500">
          <span className="tabular-nums-text">
            {expanded
              ? `完整文件 · ${displayLines.length} 行`
              : `高亮 L${highlightStart}-L${highlightEnd}`}
            {onCiteLine ? ' · 点行号引用' : ''}
          </span>
          <div className="flex items-center gap-2">
            {clozeLineSet.size > 0 && (
              <button
                type="button"
                onClick={() => setClozeMode((prev) => !prev)}
                className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 transition-colors duration-150 ${
                  clozeMode
                    ? 'bg-amber-500/15 text-amber-300'
                    : 'text-zinc-300 hover:bg-white/[0.05] hover:text-amber-300'
                }`}
              >
                {clozeMode ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />}
                {clozeMode ? '显示原码' : '挖空自测'}
              </button>
            )}
            {onOpenPatchEditor && (
              <button
                type="button"
                onClick={handleOpenPatch}
                className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-zinc-300 transition-colors duration-150 hover:bg-white/[0.05] hover:text-zinc-50"
              >
                <PencilLine className="h-3 w-3" />
                改写补丁
              </button>
            )}
            {fullLines && (
              <button
                type="button"
                onClick={() => setExpanded((prev) => !prev)}
                className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-zinc-300 transition-colors duration-150 hover:bg-white/[0.05] hover:text-zinc-50"
              >
                {expanded ? (
                  <>
                    <Minimize2 className="h-3 w-3" />
                    收起切片
                  </>
                ) : (
                  <>
                    <Maximize2 className="h-3 w-3" />
                    展开全文件
                  </>
                )}
              </button>
            )}
          </div>
        </div>

        <div
          ref={codeScrollRef}
          className={`overflow-auto py-2 font-mono text-[12px] leading-[1.6] ${
            fillHeight ? 'max-h-[60dvh] lg:min-h-0 lg:max-h-none lg:flex-1' : 'max-h-[420px]'
          }`}
        >
          {displayLines.map((row, lineIdx) => {
            const isHighlighted =
              row.lineNumber >= highlightStart && row.lineNumber <= highlightEnd;
            const isMasked = clozeMode && clozeLineSet.has(row.lineNumber);
            const isCited = citedLine === row.lineNumber;
            const lineTokens = activeTokenLines?.[lineIdx];
            return (
              <div
                key={row.lineNumber}
                data-line={row.lineNumber}
                className={`flex px-2 ${
                  isMasked
                    ? 'border-l-2 border-amber-400 bg-amber-500/10 text-amber-200'
                    : isHighlighted
                      ? 'border-l-2 border-emerald-400/80 bg-emerald-500/[0.08]'
                      : 'border-l-2 border-transparent'
                }`}
              >
                {onCiteLine ? (
                  <button
                    type="button"
                    onClick={() => handleCite(row.lineNumber, row.content)}
                    title="点击引用该行到回答"
                    className={`tabular-nums-text mr-3 inline-flex w-9 shrink-0 select-none items-center justify-end text-right transition-colors duration-150 ${
                      isCited
                        ? 'text-emerald-400'
                        : isHighlighted
                          ? 'text-emerald-300/90 hover:text-zinc-50'
                          : 'text-zinc-600 hover:text-blue-400'
                    }`}
                  >
                    {isCited ? <Check className="h-3 w-3" /> : row.lineNumber}
                  </button>
                ) : (
                  <span
                    className={`tabular-nums-text mr-3 w-9 shrink-0 select-none text-right ${
                      isHighlighted ? 'text-emerald-300/90' : 'text-zinc-600'
                    }`}
                  >
                    {row.lineNumber}
                  </span>
                )}
                {isMasked ? (
                  <span className="whitespace-pre italic text-amber-300/90">
                    {`/* ___ [L${row.lineNumber}] 请思考并补全此处关键逻辑 ___ */`}
                  </span>
                ) : lineTokens ? (
                  <span className="whitespace-pre">
                    {lineTokens.length > 0
                      ? lineTokens.map((tok, tokIdx) => (
                          <span
                            key={tokIdx}
                            style={
                              tok.color || tok.italic || tok.bold
                                ? {
                                    ...(tok.color ? { color: tok.color } : {}),
                                    ...(tok.italic ? { fontStyle: 'italic' } : {}),
                                    ...(tok.bold ? { fontWeight: 600 } : {}),
                                  }
                                : undefined
                            }
                          >
                            {tok.content}
                          </span>
                        ))
                      : ' '}
                  </span>
                ) : (
                  <span className="whitespace-pre text-zinc-200">
                    {row.content.length > 0 ? row.content : ' '}
                  </span>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

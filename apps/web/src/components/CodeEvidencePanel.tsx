'use client';

import { useEffect, useMemo, useState } from 'react';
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

interface CodeEvidencePanelProps {
  turn: InterviewTurnRecord;
  indexedFile?: IndexedFile;
  importHub?: ImportHub;
  onCiteLine?: (lineNumber: number, content: string) => void;
  onOpenPatchEditor?: (initialCode: string) => void;
}

const KEYWORD_SET = new Set([
  'import',
  'from',
  'export',
  'default',
  'const',
  'let',
  'var',
  'function',
  'async',
  'await',
  'return',
  'class',
  'interface',
  'type',
  'extends',
  'implements',
  'if',
  'else',
  'for',
  'while',
  'try',
  'catch',
  'throw',
  'new',
  'def',
  'func',
  'struct',
  'package',
  'public',
  'private',
  'protected',
  'static',
  'final',
  'true',
  'false',
  'null',
  'undefined',
  'nil',
  'None',
  'fn',
  'pub',
  'impl',
  'trait',
  'enum',
  'match',
  'use',
  'mod',
  'mut',
  'crate',
  'self',
  'Self',
  'where',
  'unsafe',
]);

const CLOZE_SIGNAL_REGEX = /\b(if|return|await|catch|throw|try|match)\b|=>|(?<![=!<>])=(?![=>])/;

function renderHighlightedLine(line: string): React.ReactNode {
  const trimmed = line.trimStart();
  if (trimmed.startsWith('//') || trimmed.startsWith('#') || trimmed.startsWith('*')) {
    return <span className="text-slate-500">{line}</span>;
  }

  const tokens = line.split(/(\s+|"[^"]*"|'[^']*'|`[^`]*`|[(){}[\].,;:]+)/);
  return tokens.map((token, idx) => {
    if (!token) return null;
    if (
      (token.startsWith('"') && token.endsWith('"')) ||
      (token.startsWith("'") && token.endsWith("'")) ||
      (token.startsWith('`') && token.endsWith('`'))
    ) {
      return (
        <span key={idx} className="text-amber-200/90">
          {token}
        </span>
      );
    }
    if (KEYWORD_SET.has(token)) {
      return (
        <span key={idx} className="text-violet-300">
          {token}
        </span>
      );
    }
    if (/^\d+$/.test(token)) {
      return (
        <span key={idx} className="text-sky-300">
          {token}
        </span>
      );
    }
    return <span key={idx}>{token}</span>;
  });
}

export function CodeEvidencePanel({
  turn,
  indexedFile,
  importHub,
  onCiteLine,
  onOpenPatchEditor,
}: CodeEvidencePanelProps) {
  const [expanded, setExpanded] = useState(false);
  const [clozeMode, setClozeMode] = useState(false);
  const [citedLine, setCitedLine] = useState<number | null>(null);

  useEffect(() => {
    setClozeMode(false);
    setCitedLine(null);
  }, [turn.turnIndex]);

  const slice = turn.codeSlice;
  const fullLines = indexedFile?.fullContent ? indexedFile.fullContent.split(/\r?\n/) : null;
  const highlightStart = slice?.highlightStart ?? turn.evidence.startLine;
  const highlightEnd = slice?.highlightEnd ?? turn.evidence.endLine;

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
    <div className="surface-card rounded-2xl p-5">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-medium text-slate-100">
          <Code2 className="h-4 w-4 text-emerald-400" />
          精准代码证据定位
        </h3>
        <span className="inline-flex items-center gap-1 font-mono text-[11px] text-emerald-400">
          <ShieldCheck className="h-3.5 w-3.5" />
          已校验
        </span>
      </div>

      <div className="mb-3 space-y-1.5 rounded-xl border border-white/[0.07] bg-[#090b0f]/90 p-3 font-mono text-xs">
        <div className="flex items-start justify-between gap-2">
          <span className="break-all text-emerald-300">{turn.evidence.filePath}</span>
          {slice?.githubUrl && (
            <a
              href={slice.githubUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex shrink-0 items-center gap-1 rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 text-[10px] text-slate-300 hover:border-sky-500/60 hover:text-sky-300"
            >
              GitHub
              <ExternalLink className="h-2.5 w-2.5" />
            </a>
          )}
        </div>
        <p className="text-slate-300">
          定位符号：<span className="text-sky-300">{turn.evidence.symbolName}</span>{' '}
          <span className="text-slate-500">
            [L{highlightStart}-L{highlightEnd}]
          </span>
        </p>
        <p className="font-sans text-[11px] text-slate-400">考察意图：{turn.intent}</p>
        {importHub && (importHub.inDegree > 0 || importHub.outDegree > 0) && (
          <p className="inline-flex items-center gap-1.5 rounded-md border border-emerald-500/25 bg-emerald-500/10 px-2 py-0.5 font-sans text-[10px] text-emerald-300">
            <Network className="h-3 w-3" />
            架构枢纽 · 被引用 {importHub.inDegree} 次 · 引用 {importHub.outDegree} 个模块
          </p>
        )}
      </div>

      <div className="overflow-hidden rounded-xl border border-white/[0.07] bg-[#090b0f]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] px-3 py-2 font-mono text-[10px] text-slate-500">
          <span>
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
                className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 transition ${
                  clozeMode
                    ? 'bg-amber-500/15 text-amber-300'
                    : 'text-slate-300 hover:text-amber-300'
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
                className="inline-flex items-center gap-1 text-slate-300 transition hover:text-emerald-300"
              >
                <PencilLine className="h-3 w-3" />
                改写补丁
              </button>
            )}
            {fullLines && (
              <button
                type="button"
                onClick={() => setExpanded((prev) => !prev)}
                className="inline-flex items-center gap-1 text-slate-300 hover:text-emerald-300"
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

        <div className="max-h-[420px] overflow-auto py-2 font-mono text-[11px] leading-5">
          {displayLines.map((row) => {
            const isHighlighted =
              row.lineNumber >= highlightStart && row.lineNumber <= highlightEnd;
            const isMasked = clozeMode && clozeLineSet.has(row.lineNumber);
            const isCited = citedLine === row.lineNumber;
            return (
              <div
                key={row.lineNumber}
                className={`flex px-2 ${
                  isMasked
                    ? 'border-l-2 border-amber-400 bg-amber-500/10 text-amber-200'
                    : isHighlighted
                      ? 'border-l-2 border-emerald-400 bg-emerald-500/10 text-slate-100'
                      : 'border-l-2 border-transparent text-slate-400'
                }`}
              >
                {onCiteLine ? (
                  <button
                    type="button"
                    onClick={() => handleCite(row.lineNumber, row.content)}
                    title="点击引用该行到回答"
                    className={`mr-3 inline-flex w-9 shrink-0 select-none items-center justify-end text-right transition ${
                      isCited
                        ? 'text-emerald-300'
                        : isHighlighted
                          ? 'text-emerald-300 hover:text-white'
                          : 'text-slate-600 hover:text-emerald-300'
                    }`}
                  >
                    {isCited ? <Check className="h-3 w-3" /> : row.lineNumber}
                  </button>
                ) : (
                  <span
                    className={`mr-3 w-9 shrink-0 select-none text-right ${
                      isHighlighted ? 'text-emerald-300' : 'text-slate-600'
                    }`}
                  >
                    {row.lineNumber}
                  </span>
                )}
                {isMasked ? (
                  <span className="whitespace-pre italic text-amber-300/90">
                    {`/* ___ [L${row.lineNumber}] 请思考并补全此处关键逻辑 ___ */`}
                  </span>
                ) : (
                  <span className="whitespace-pre">{renderHighlightedLine(row.content)}</span>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

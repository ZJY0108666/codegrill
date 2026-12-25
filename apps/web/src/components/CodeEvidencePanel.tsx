'use client';

import { useState } from 'react';
import type { IndexedFile, InterviewTurnRecord } from '@codegrill/shared';
import { Code2, ExternalLink, Maximize2, Minimize2, ShieldCheck } from 'lucide-react';

interface CodeEvidencePanelProps {
  turn: InterviewTurnRecord;
  indexedFile?: IndexedFile;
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

export function CodeEvidencePanel({ turn, indexedFile }: CodeEvidencePanelProps) {
  const [expanded, setExpanded] = useState(false);

  const slice = turn.codeSlice;
  const fullLines = indexedFile?.fullContent ? indexedFile.fullContent.split(/\r?\n/) : null;
  const highlightStart = slice?.highlightStart ?? turn.evidence.startLine;
  const highlightEnd = slice?.highlightEnd ?? turn.evidence.endLine;

  const displayLines =
    expanded && fullLines
      ? fullLines.map((content, idx) => ({ lineNumber: idx + 1, content }))
      : slice
        ? slice.lines
        : turn.codeSnippet.split(/\r?\n/).map((content, idx) => ({ lineNumber: idx + 1, content }));

  return (
    <div className="rounded-lg border border-slate-800 bg-[#11161f] p-5">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-medium text-slate-100">
          <Code2 className="h-4 w-4 text-sky-400" />
          精准代码证据定位
        </h3>
        <span className="inline-flex items-center gap-1 font-mono text-[11px] text-emerald-400">
          <ShieldCheck className="h-3.5 w-3.5" />
          已校验
        </span>
      </div>

      <div className="mb-3 space-y-1.5 rounded border border-slate-800 bg-[#0b0e14] p-3 font-mono text-xs">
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
      </div>

      <div className="overflow-hidden rounded border border-slate-800 bg-[#0b0e14]">
        <div className="flex items-center justify-between border-b border-slate-800/90 px-3 py-1.5 font-mono text-[10px] text-slate-500">
          <span>
            {expanded
              ? `完整文件 · ${displayLines.length} 行`
              : `精准切片（含上下 5 行语境）· 高亮 L${highlightStart}-L${highlightEnd}`}
          </span>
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

        <div className="max-h-[420px] overflow-auto py-2 font-mono text-[11px] leading-5">
          {displayLines.map((row) => {
            const isHighlighted =
              row.lineNumber >= highlightStart && row.lineNumber <= highlightEnd;
            return (
              <div
                key={row.lineNumber}
                className={`flex px-2 ${
                  isHighlighted
                    ? 'border-l-2 border-emerald-400 bg-emerald-500/10 text-slate-100'
                    : 'border-l-2 border-transparent text-slate-400'
                }`}
              >
                <span
                  className={`mr-3 w-9 shrink-0 select-none text-right ${
                    isHighlighted ? 'text-emerald-300' : 'text-slate-600'
                  }`}
                >
                  {row.lineNumber}
                </span>
                <span className="whitespace-pre">{renderHighlightedLine(row.content)}</span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

import type {
  CodeSymbol,
  IndexedFile,
  InterviewBlueprintItem,
  InterviewSessionState,
  InterviewTurnRecord,
} from '@codegrill/shared';
import { extractJdKeywords } from '../repo-analyzer/file-scorer';

export interface RetrievedCodeChunk {
  filePath: string;
  symbolName: string;
  startLine: number;
  endLine: number;
  complexity?: number;
  riskTags?: string[];
  numberedSource: string;
}

const MAX_CHUNK_LINES = 60;
const MAX_CHUNK_CHARS = 2_800;

function formatNumberedSlice(
  lines: string[],
  startLine: number,
  endLine: number,
): { text: string; actualEnd: number } {
  const safeStart = Math.max(1, Math.min(startLine, lines.length));
  const safeEnd = Math.min(
    lines.length,
    Math.max(safeStart, Math.min(endLine, safeStart + MAX_CHUNK_LINES - 1)),
  );
  const formatted = lines
    .slice(safeStart - 1, safeEnd)
    .map((line, idx) => `${safeStart + idx}: ${line}`)
    .join('\n');
  return {
    text: formatted.length > MAX_CHUNK_CHARS ? `${formatted.slice(0, MAX_CHUNK_CHARS)}\n...` : formatted,
    actualEnd: safeEnd,
  };
}

function scoreSymbolForTurn(
  file: IndexedFile,
  sym: CodeSymbol,
  keywords: string[],
  visitedFiles: Set<string>,
  visitedSymbols: Set<string>,
  blueprintItem?: InterviewBlueprintItem,
): number {
  let score = file.score * 0.5;
  const key = `${file.path}::${sym.name}`;

  if (visitedSymbols.has(key)) {
    score -= 40;
  } else if (visitedFiles.has(file.path)) {
    score -= 12;
  } else {
    score += 8;
  }

  if (blueprintItem?.targetFilePath && file.path === blueprintItem.targetFilePath) {
    score += 14;
  }
  if (blueprintItem?.targetSymbolName && sym.name === blueprintItem.targetSymbolName) {
    score += 18;
  }

  score += Math.min(12, (sym.riskScore ?? 0) * 1.1);
  score += Math.min(6, (sym.complexity ?? 1) * 0.45);
  if (sym.exported) score += 2;
  if (sym.kind === 'function' || sym.kind === 'method') score += 3;

  const lines = (file.fullContent ?? file.previewSnippet).split(/\r?\n/);
  const body = lines
    .slice(Math.max(0, sym.startLine - 1), Math.min(lines.length, sym.endLine))
    .join('\n')
    .toLowerCase();
  const hay = `${sym.name} ${sym.signature} ${body}`.toLowerCase();

  let kwHits = 0;
  for (const kw of keywords) {
    if (kw.length < 3) continue;
    if (hay.includes(kw)) {
      kwHits += 1;
      if (kwHits <= 5) score += 3.5;
    }
  }

  if (blueprintItem?.dimension === 'concurrency_perf' && sym.riskTags?.includes('async/concurrency')) {
    score += 6;
  }
  if (blueprintItem?.dimension === 'edge_and_fault' && sym.riskTags?.includes('error-handling')) {
    score += 6;
  }
  if (blueprintItem?.dimension === 'concurrency_perf' && sym.riskTags?.includes('locking')) {
    score += 8;
  }

  return score;
}

export function selectPromptCodeChunks(
  session: InterviewSessionState,
  options: {
    mode: 'follow_up' | 'next_topic';
    previousTurn?: InterviewTurnRecord;
    blueprintItem?: InterviewBlueprintItem;
  },
): RetrievedCodeChunk[] {
  const indexedFiles = session.repoAnalysis.indexedFiles;
  if (indexedFiles.length === 0) return [];

  if (options.mode === 'follow_up' && options.previousTurn) {
    const prev = options.previousTurn;
    const file = indexedFiles.find((f) => f.path === prev.evidence.filePath);
    if (file) {
      const lines = (file.fullContent ?? file.previewSnippet).split(/\r?\n/);
      const sliceStart = Math.max(1, prev.evidence.startLine - 4);
      const sliceEnd = Math.min(lines.length, prev.evidence.endLine + 4);
      const { text, actualEnd } = formatNumberedSlice(lines, sliceStart, sliceEnd);
      return [
        {
          filePath: file.path,
          symbolName: prev.evidence.symbolName,
          startLine: sliceStart,
          endLine: actualEnd,
          numberedSource: text,
        },
      ];
    }
  }

  const visitedFiles = new Set(session.turns.map((t) => t.evidence.filePath));
  const visitedSymbols = new Set(
    session.turns.map((t) => `${t.evidence.filePath}::${t.evidence.symbolName}`),
  );
  const queryText = `${session.jdText} ${session.focusNote} ${options.blueprintItem?.focusPrompt ?? ''}`;
  const keywords = extractJdKeywords(queryText);

  const candidates: Array<{ score: number; file: IndexedFile; sym: CodeSymbol | null }> = [];
  for (const file of indexedFiles) {
    if (file.symbols.length === 0) {
      candidates.push({ score: file.score - (visitedFiles.has(file.path) ? 15 : 0), file, sym: null });
      continue;
    }
    for (const sym of file.symbols) {
      candidates.push({
        score: scoreSymbolForTurn(file, sym, keywords, visitedFiles, visitedSymbols, options.blueprintItem),
        file,
        sym,
      });
    }
  }

  candidates.sort((a, b) => b.score - a.score);

  const picked: RetrievedCodeChunk[] = [];
  const usedFiles = new Set<string>();
  for (const cand of candidates) {
    if (picked.length >= 2) break;
    if (usedFiles.has(cand.file.path) && candidates.length > 2) continue;

    const lines = (cand.file.fullContent ?? cand.file.previewSnippet).split(/\r?\n/);
    const startLine = cand.sym ? Math.max(1, cand.sym.startLine) : 1;
    const endLine = cand.sym ? Math.min(lines.length, cand.sym.endLine) : Math.min(lines.length, MAX_CHUNK_LINES);
    const { text, actualEnd } = formatNumberedSlice(lines, startLine, endLine);

    picked.push({
      filePath: cand.file.path,
      symbolName: cand.sym?.name ?? '<module>',
      startLine,
      endLine: actualEnd,
      ...(cand.sym?.complexity ? { complexity: cand.sym.complexity } : {}),
      ...(cand.sym?.riskTags?.length ? { riskTags: cand.sym.riskTags } : {}),
      numberedSource: text,
    });
    usedFiles.add(cand.file.path);
  }

  return picked;
}

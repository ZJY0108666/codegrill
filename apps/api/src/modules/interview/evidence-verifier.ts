import type { CodeEvidence, CodeSlice, IndexedFile, InterviewTurnRecord } from '@codegrill/shared';

export interface EvidenceVerificationResult {
  valid: boolean;
  reason?: string;
  matchedFile?: IndexedFile;
}

const MAX_SLICE_LINES = 80;

export function evidenceKey(evidence: Pick<CodeEvidence, 'filePath' | 'symbolName'>): string {
  return `${evidence.filePath}::${evidence.symbolName}`;
}

export function buildGitHubLineUrl(
  owner: string,
  repo: string,
  commitSha: string,
  filePath: string,
  startLine: number,
  endLine: number,
): string {
  const encodedPath = filePath
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
  return `https://github.com/${owner}/${repo}/blob/${commitSha}/${encodedPath}#L${startLine}-L${endLine}`;
}

export function buildCodeSlice(params: {
  owner: string;
  repo: string;
  commitSha: string;
  file: IndexedFile;
  startLine: number;
  endLine: number;
  contextLines?: number;
}): CodeSlice {
  const contextLines = params.contextLines ?? 5;
  const rawSource = params.file.fullContent ?? params.file.previewSnippet;
  const allLines = rawSource.split(/\r?\n/);
  const totalLines = Math.max(1, allLines.length);

  const highlightStart = Math.max(1, Math.min(params.startLine, totalLines));
  const rawHighlightEnd = Math.max(highlightStart, Math.min(params.endLine, totalLines));

  const windowStart = Math.max(1, highlightStart - contextLines);
  let windowEnd = Math.min(totalLines, rawHighlightEnd + contextLines);
  if (windowEnd - windowStart + 1 > MAX_SLICE_LINES) {
    windowEnd = windowStart + MAX_SLICE_LINES - 1;
  }
  const highlightEnd = Math.max(highlightStart, Math.min(rawHighlightEnd, windowEnd));

  const lines = [];
  for (let ln = windowStart; ln <= windowEnd; ln += 1) {
    lines.push({
      lineNumber: ln,
      content: allLines[ln - 1] ?? '',
    });
  }

  return {
    startLine: windowStart,
    endLine: windowEnd,
    highlightStart,
    highlightEnd,
    totalLines,
    lines,
    githubUrl: buildGitHubLineUrl(
      params.owner,
      params.repo,
      params.commitSha,
      params.file.path,
      highlightStart,
      highlightEnd,
    ),
  };
}

export function countConsecutiveSameFileTurns(turns: InterviewTurnRecord[]): number {
  const last = turns[turns.length - 1];
  if (!last) return 0;
  const targetPath = last.evidence.filePath;
  let count = 0;
  for (let i = turns.length - 1; i >= 0; i -= 1) {
    if (turns[i]?.evidence.filePath === targetPath) {
      count += 1;
    } else {
      break;
    }
  }
  return count;
}

export function verifyCodeEvidence(
  evidence: CodeEvidence,
  indexedFiles: IndexedFile[],
): EvidenceVerificationResult {
  const matchedFile = indexedFiles.find((file) => file.path === evidence.filePath);
  if (!matchedFile) {
    return {
      valid: false,
      reason: `文件 "${evidence.filePath}" 不在已解析的核心文件索引中。`,
    };
  }

  const maxLine = Math.max(1, matchedFile.lineCount);
  if (evidence.startLine < 1 || evidence.endLine < evidence.startLine || evidence.endLine > maxLine) {
    return {
      valid: false,
      reason: `行号范围 L${evidence.startLine}-L${evidence.endLine} 超出 "${matchedFile.path}" 实际行数（1-${maxLine}）。`,
      matchedFile,
    };
  }

  if (matchedFile.symbols.length === 0) {
    if (evidence.symbolName === '<module>' || evidence.symbolName === '<file>') {
      return { valid: true, matchedFile };
    }
    return {
      valid: false,
      reason: `文件 "${matchedFile.path}" 未提取到符号 "${evidence.symbolName}"（可用 "<module>"）。`,
      matchedFile,
    };
  }

  const target = evidence.symbolName.trim();
  const matchedSymbol = matchedFile.symbols.find((sym) => {
    if (sym.name === target) return true;
    const dotIndex = sym.name.lastIndexOf('.');
    if (dotIndex !== -1 && sym.name.slice(dotIndex + 1) === target) {
      return true;
    }
    return false;
  });

  if (!matchedSymbol) {
    const allowed = matchedFile.symbols
      .slice(0, 8)
      .map((s) => s.name)
      .join(', ');
    return {
      valid: false,
      reason: `符号 "${target}" 不存在于 "${matchedFile.path}" 中（已知符号示例: ${allowed}）。`,
      matchedFile,
    };
  }

  return { valid: true, matchedFile };
}

const GENERIC_CODE_TOKENS = new Set([
  'http',
  'https',
  'json',
  'true',
  'false',
  'null',
  'none',
  'nil',
  'void',
  'async',
  'await',
  'error',
  'return',
  'const',
  'function',
  'class',
  'struct',
  'interface',
  'string',
  'number',
  'boolean',
  'todo',
  'fixme',
]);

function extractCitedIdentifiers(question: string): string[] {
  const matches = question.match(/`([^`]{2,48})`/g) ?? [];
  const ids = new Set<string>();
  for (const raw of matches) {
    const token = raw.slice(1, -1).trim();
    if (!token) continue;
    if (token.includes('/') || token.includes('\\')) continue;
    if (/^L\d+(?:-L\d+)?$/i.test(token)) continue;
    if (!/^[A-Za-z_][A-Za-z0-9_.]*$/.test(token)) continue;
    const leaf = token.split('.').pop() ?? token;
    if (leaf.length < 3 || GENERIC_CODE_TOKENS.has(leaf.toLowerCase())) continue;
    ids.add(leaf);
  }
  return Array.from(ids);
}

export function narrowEvidenceWindow(
  evidence: CodeEvidence,
  file: IndexedFile | undefined,
  questionText: string,
  maxSpan = 60,
): CodeEvidence {
  const currentSpan = evidence.endLine - evidence.startLine + 1;
  if (!file || currentSpan <= maxSpan) {
    return evidence;
  }

  const lines = (file.fullContent ?? file.previewSnippet).split(/\r?\n/);
  const cited = extractCitedIdentifiers(questionText);
  let anchorLine = evidence.startLine;

  if (cited.length > 0) {
    let bestHits = 0;
    for (let ln = evidence.startLine; ln <= Math.min(evidence.endLine, lines.length); ln += 1) {
      const content = lines[ln - 1] ?? '';
      let hits = 0;
      for (const id of cited) {
        if (content.includes(id)) hits += 1;
      }
      if (hits > bestHits) {
        bestHits = hits;
        anchorLine = ln;
      }
    }
  }

  const half = Math.floor(maxSpan / 2);
  let nextStart = Math.max(evidence.startLine, anchorLine - half);
  let nextEnd = nextStart + maxSpan - 1;
  if (nextEnd > evidence.endLine) {
    nextEnd = evidence.endLine;
    nextStart = Math.max(evidence.startLine, nextEnd - maxSpan + 1);
  }

  return {
    ...evidence,
    startLine: nextStart,
    endLine: nextEnd,
  };
}

export function verifyQuestionGroundTruth(
  question: string,
  evidence: CodeEvidence,
  file: IndexedFile | undefined,
): EvidenceVerificationResult {
  if (!file || !file.fullContent) {
    return { valid: true, matchedFile: file };
  }

  const symbolLeaf = (evidence.symbolName.split('.').pop() ?? evidence.symbolName).toLowerCase();
  const cited = extractCitedIdentifiers(question).filter(
    (id) => id.toLowerCase() !== symbolLeaf,
  );
  if (cited.length < 2) {
    return { valid: true, matchedFile: file };
  }

  const fileText = file.fullContent;
  const hitCount = cited.filter((id) => fileText.includes(id)).length;
  if (hitCount === 0) {
    return {
      valid: false,
      reason: `问题中引用的内部标识符（${cited.slice(0, 4).join(', ')}）均未出现在 "${file.path}" 源码中，请严格基于实际代码重新提问。`,
      matchedFile: file,
    };
  }

  return { valid: true, matchedFile: file };
}

export function pickFallbackEvidence(
  indexedFiles: IndexedFile[],
  usedKeys: Set<string>,
): { evidence: CodeEvidence; codeSnippet: string; file?: IndexedFile } {
  const candidates: Array<{ evidence: CodeEvidence; codeSnippet: string; file: IndexedFile }> = [];

  for (const file of indexedFiles) {
    if (file.symbols.length > 0) {
      for (const sym of file.symbols) {
        candidates.push({
          evidence: {
            filePath: file.path,
            symbolName: sym.name,
            startLine: Math.max(1, sym.startLine),
            endLine: Math.max(sym.startLine, Math.min(sym.endLine, Math.max(1, file.lineCount))),
          },
          codeSnippet:
            file.previewSnippet || `// ${file.path} [L${sym.startLine}-L${sym.endLine}]\n${sym.signature}`,
          file,
        });
      }
    } else {
      candidates.push({
        evidence: {
          filePath: file.path,
          symbolName: '<module>',
          startLine: 1,
          endLine: Math.max(1, Math.min(24, file.lineCount)),
        },
        codeSnippet: file.previewSnippet || `// ${file.path}`,
        file,
      });
    }
  }

  const unused = candidates.find((item) => !usedKeys.has(evidenceKey(item.evidence)));
  if (unused) return unused;

  const first = candidates[0];
  if (first) return first;

  return {
    evidence: {
      filePath: 'README.md',
      symbolName: '<module>',
      startLine: 1,
      endLine: 1,
    },
    codeSnippet: '// No source files available in index',
  };
}

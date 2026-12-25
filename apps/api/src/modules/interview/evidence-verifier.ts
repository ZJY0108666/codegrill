import type { CodeEvidence, IndexedFile } from '@codegrill/shared';

export interface EvidenceVerificationResult {
  valid: boolean;
  reason?: string;
  matchedFile?: IndexedFile;
}

export function evidenceKey(evidence: Pick<CodeEvidence, 'filePath' | 'symbolName'>): string {
  return `${evidence.filePath}::${evidence.symbolName}`;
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

export function pickFallbackEvidence(
  indexedFiles: IndexedFile[],
  usedKeys: Set<string>,
): { evidence: CodeEvidence; codeSnippet: string } {
  const candidates: Array<{ evidence: CodeEvidence; codeSnippet: string }> = [];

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
          codeSnippet: file.previewSnippet || `// ${file.path} [L${sym.startLine}-L${sym.endLine}]\n${sym.signature}`,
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

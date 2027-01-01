import * as ts from 'typescript';
import {
  REPO_LIMITS,
  type CodeSymbol,
  type IndexedFile,
  type ManifestSummary,
  type SupportedLanguage,
} from '@codegrill/shared';

const MAX_SYMBOLS_PER_FILE = 40;
const MAX_SIGNATURE_LEN = 140;

export function estimateTokens(text: string): number {
  if (!text) return 0;
  return Math.ceil(text.length / 3.5);
}

function compactSignature(raw: string): string {
  const oneLine = raw.replace(/\s+/g, ' ').trim();
  if (oneLine.length <= MAX_SIGNATURE_LEN) return oneLine;
  return `${oneLine.slice(0, MAX_SIGNATURE_LEN - 3)}...`;
}

function hasExportModifier(node: ts.Node): boolean {
  if (!ts.canHaveModifiers(node)) return false;
  const modifiers = ts.getModifiers(node);
  if (!modifiers) return false;
  return modifiers.some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
}

function getLineSpan(sourceFile: ts.SourceFile, node: ts.Node): { startLine: number; endLine: number } {
  const start = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1;
  const end = sourceFile.getLineAndCharacterOfPosition(node.getEnd()).line + 1;
  return { startLine: start, endLine: Math.max(start, end) };
}

function getHeaderLine(content: string, lineIndex: number): string {
  const lines = content.split(/\r?\n/);
  return (lines[lineIndex] ?? '').trim();
}

function extractTypeScriptOrJsSymbols(
  filePath: string,
  content: string,
  isJs: boolean,
): CodeSymbol[] {
  const scriptKind = filePath.endsWith('x')
    ? isJs
      ? ts.ScriptKind.JSX
      : ts.ScriptKind.TSX
    : isJs
      ? ts.ScriptKind.JS
      : ts.ScriptKind.TS;

  const sourceFile = ts.createSourceFile(filePath, content, ts.ScriptTarget.Latest, true, scriptKind);
  const symbols: CodeSymbol[] = [];

  const pushSymbol = (symbol: CodeSymbol): void => {
    if (symbols.length < MAX_SYMBOLS_PER_FILE) {
      symbols.push(symbol);
    }
  };

  for (const statement of sourceFile.statements) {
    if (ts.isFunctionDeclaration(statement) && statement.name) {
      const span = getLineSpan(sourceFile, statement);
      const rawSig = getHeaderLine(content, span.startLine - 1).replace(/\{.*$/, '');
      pushSymbol({
        name: statement.name.text,
        kind: 'function',
        signature: compactSignature(rawSig || `function ${statement.name.text}()`),
        startLine: span.startLine,
        endLine: span.endLine,
        exported: hasExportModifier(statement),
      });
      continue;
    }

    if (ts.isClassDeclaration(statement) && statement.name) {
      const className = statement.name.text;
      const span = getLineSpan(sourceFile, statement);
      const classHeader = getHeaderLine(content, span.startLine - 1).replace(/\{.*$/, '');
      pushSymbol({
        name: className,
        kind: 'class',
        signature: compactSignature(classHeader || `class ${className}`),
        startLine: span.startLine,
        endLine: span.endLine,
        exported: hasExportModifier(statement),
      });

      for (const member of statement.members) {
        if (ts.isMethodDeclaration(member) && member.name) {
          const methodName = member.name.getText(sourceFile);
          const mSpan = getLineSpan(sourceFile, member);
          const mHeader = getHeaderLine(content, mSpan.startLine - 1).replace(/\{.*$/, '');
          pushSymbol({
            name: `${className}.${methodName}`,
            kind: 'method',
            signature: compactSignature(mHeader || `${methodName}()`),
            startLine: mSpan.startLine,
            endLine: mSpan.endLine,
            exported: hasExportModifier(statement),
          });
        }
      }
      continue;
    }

    if (ts.isInterfaceDeclaration(statement)) {
      const span = getLineSpan(sourceFile, statement);
      const header = getHeaderLine(content, span.startLine - 1).replace(/\{.*$/, '');
      pushSymbol({
        name: statement.name.text,
        kind: 'interface',
        signature: compactSignature(header || `interface ${statement.name.text}`),
        startLine: span.startLine,
        endLine: span.endLine,
        exported: hasExportModifier(statement),
      });
      continue;
    }

    if (ts.isTypeAliasDeclaration(statement)) {
      const span = getLineSpan(sourceFile, statement);
      const header = getHeaderLine(content, span.startLine - 1);
      pushSymbol({
        name: statement.name.text,
        kind: 'type',
        signature: compactSignature(header || `type ${statement.name.text}`),
        startLine: span.startLine,
        endLine: span.endLine,
        exported: hasExportModifier(statement),
      });
      continue;
    }

    if (ts.isExportDeclaration(statement) && statement.moduleSpecifier && !statement.isTypeOnly) {
      const span = getLineSpan(sourceFile, statement);
      const spec = ts.isStringLiteral(statement.moduleSpecifier)
        ? statement.moduleSpecifier.text
        : statement.moduleSpecifier.getText(sourceFile);
      const exportName =
        statement.exportClause && ts.isNamedExports(statement.exportClause)
          ? statement.exportClause.elements.map((el) => el.name.text).slice(0, 3).join(',')
          : `reexport:${spec.replace(/^\.\//, '')}`;
      pushSymbol({
        name: exportName,
        kind: 'const',
        signature: compactSignature(getHeaderLine(content, span.startLine - 1)),
        startLine: span.startLine,
        endLine: span.endLine,
        exported: true,
      });
      continue;
    }

    if (ts.isVariableStatement(statement)) {
      const exported = hasExportModifier(statement);
      for (const decl of statement.declarationList.declarations) {
        if (!ts.isIdentifier(decl.name) || !decl.initializer) continue;
        const isFnInit =
          ts.isArrowFunction(decl.initializer) || ts.isFunctionExpression(decl.initializer);
        if (!isFnInit && !exported) continue;
        const span = getLineSpan(sourceFile, statement);
        const header = getHeaderLine(content, span.startLine - 1).replace(/=>\s*\{.*$/, '=>');
        pushSymbol({
          name: decl.name.text,
          kind: isFnInit ? 'function' : 'const',
          signature: compactSignature(header),
          startLine: span.startLine,
          endLine: span.endLine,
          exported,
        });
      }
    }
  }

  return symbols;
}

function findBraceBlockEnd(lines: string[], startIndex: number): number {
  let depth = 0;
  let seenOpen = false;
  let inBlockComment = false;
  let activeQuote: '"' | "'" | '`' | null = null;

  for (let i = startIndex; i < lines.length; i += 1) {
    const line = lines[i] ?? '';
    for (let j = 0; j < line.length; j += 1) {
      const ch = line[j] ?? '';
      const next = line[j + 1] ?? '';

      if (inBlockComment) {
        if (ch === '*' && next === '/') {
          inBlockComment = false;
          j += 1;
        }
        continue;
      }

      if (activeQuote) {
        if (ch === '\\') {
          j += 1;
          continue;
        }
        if (ch === activeQuote) {
          activeQuote = null;
        }
        continue;
      }

      if (ch === '/' && next === '/') {
        break;
      }
      if (ch === '/' && next === '*') {
        inBlockComment = true;
        j += 1;
        continue;
      }
      if (ch === '"' || ch === "'" || ch === '`') {
        activeQuote = ch;
        continue;
      }

      if (ch === '{') {
        depth += 1;
        seenOpen = true;
      } else if (ch === '}') {
        depth -= 1;
        if (seenOpen && depth <= 0) {
          return i + 1;
        }
      }
    }
  }
  return startIndex + 1;
}

function collectHeaderText(
  lines: string[],
  startIndex: number,
  terminators: string[],
  maxLookahead = 4,
): { header: string; hasTerminator: boolean } {
  const parts: string[] = [];
  for (let offset = 0; offset <= maxLookahead && startIndex + offset < lines.length; offset += 1) {
    const raw = (lines[startIndex + offset] ?? '').trim();
    if (!raw || raw.startsWith('//') || raw.startsWith('#')) {
      if (offset === 0) break;
      continue;
    }
    parts.push(raw);
    if (terminators.some((term) => raw.includes(term))) {
      return { header: parts.join(' '), hasTerminator: true };
    }
  }
  return { header: parts.join(' '), hasTerminator: false };
}

export function computeSymbolHotspot(
  lines: string[],
  startLine: number,
  endLine: number,
): { complexity: number; riskScore: number; riskTags: string[] } {
  const start = Math.max(0, startLine - 1);
  const end = Math.min(lines.length, Math.max(startLine, endLine));
  const slice = lines.slice(start, end).join('\n');

  const branchMatches = slice.match(/\b(if|else\s+if|for|while|case|catch|match|elif|except)\b|&&|\|\|/g);
  const complexity = 1 + (branchMatches ? branchMatches.length : 0);

  let riskScore = Math.min(10, Math.max(0, (complexity - 1) * 0.6));
  const riskTags: string[] = [];

  if (/\b(async|await|Promise\.(?:all|race|allSettled)|chan|spawn)\b|\bgo\s+[A-Za-z_]/.test(slice)) {
    riskScore += 3;
    riskTags.push('async/concurrency');
  }
  if (/\b(mutex|lock|rwlock|semaphore|atomic|synchronized)\b/i.test(slice)) {
    riskScore += 4;
    riskTags.push('locking');
  }
  if (/\b(try|catch|except|throw|panic|unwrap|recover)\b/.test(slice)) {
    riskScore += 2;
    riskTags.push('error-handling');
  }
  if (/catch\s*(?:\([^)]*\))?\s*\{\s*\}/.test(slice)) {
    riskScore += 4;
    riskTags.push('empty-catch');
  }
  if (/\b(TODO|FIXME|HACK|XXX)\b/.test(slice)) {
    riskScore += 2;
    riskTags.push('todo');
  }
  if (end - start >= 60) {
    riskScore += 2;
    riskTags.push('large-fn');
  }

  return {
    complexity,
    riskScore: Number(riskScore.toFixed(1)),
    riskTags,
  };
}

function extractPythonSymbols(content: string): CodeSymbol[] {
  const lines = content.split(/\r?\n/);
  const symbols: CodeSymbol[] = [];
  let currentClass: string | null = null;
  let currentClassIndent = -1;

  for (let i = 0; i < lines.length && symbols.length < MAX_SYMBOLS_PER_FILE; i += 1) {
    const line = lines[i] ?? '';
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    const indent = line.search(/\S/);
    if (currentClass && indent <= currentClassIndent) {
      currentClass = null;
      currentClassIndent = -1;
    }

    const classMatch = /^class\s+([A-Za-z_][A-Za-z0-9_]*)/.exec(trimmed);
    const defMatch = /^(?:async\s+)?def\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(/.exec(trimmed);
    if (!classMatch && !defMatch) continue;

    const name = classMatch?.[1] ?? defMatch?.[1];
    if (!name) continue;

    let endLine = i + 1;
    for (let j = i + 1; j < lines.length; j += 1) {
      const nextLine = lines[j] ?? '';
      const nextTrim = nextLine.trim();
      if (!nextTrim || nextTrim.startsWith('#')) continue;
      const nextIndent = nextLine.search(/\S/);
      if (nextIndent <= indent) break;
      endLine = j + 1;
    }

    const isMethod = Boolean(defMatch && currentClass && indent > currentClassIndent);
    const fullName = isMethod && currentClass ? `${currentClass}.${name}` : name;

    const { header: pyHeader } = collectHeaderText(lines, i, [':'], 3);
    symbols.push({
      name: fullName,
      kind: classMatch ? 'class' : isMethod ? 'method' : 'function',
      signature: compactSignature(pyHeader.replace(/:$/, '')),
      startLine: i + 1,
      endLine,
      exported: !name.startsWith('_'),
    });

    if (classMatch) {
      currentClass = name;
      currentClassIndent = indent;
    }
  }

  return symbols;
}

function extractGoSymbols(content: string): CodeSymbol[] {
  const lines = content.split(/\r?\n/);
  const symbols: CodeSymbol[] = [];

  for (let i = 0; i < lines.length && symbols.length < MAX_SYMBOLS_PER_FILE; i += 1) {
    const line = lines[i] ?? '';
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('//')) continue;

    const methodMatch = /^func\s+\([^)]+\)\s*([A-Za-z_][A-Za-z0-9_]*)\s*\(/.exec(trimmed);
    const funcMatch = /^func\s+([A-Za-z_][A-Za-z0-9_]*)\s*(?:\[|\()/.exec(trimmed);
    const structMatch = /^type\s+([A-Za-z_][A-Za-z0-9_]*)\s+struct\b/.exec(trimmed);
    const ifaceMatch = /^type\s+([A-Za-z_][A-Za-z0-9_]*)\s+interface\b/.exec(trimmed);

    const name = methodMatch?.[1] ?? funcMatch?.[1] ?? structMatch?.[1] ?? ifaceMatch?.[1];
    if (!name) continue;

    const { header: goHeader } = collectHeaderText(lines, i, ['{'], 3);
    const endLine = findBraceBlockEnd(lines, i);
    const kind: CodeSymbol['kind'] = methodMatch
      ? 'method'
      : funcMatch
        ? 'function'
        : structMatch
          ? 'struct'
          : 'interface';

    symbols.push({
      name,
      kind,
      signature: compactSignature(goHeader.replace(/\s*\{.*$/, '')),
      startLine: i + 1,
      endLine,
      exported: /^[A-Z]/.test(name),
    });
  }

  return symbols;
}

function extractJavaSymbols(content: string): CodeSymbol[] {
  const lines = content.split(/\r?\n/);
  const symbols: CodeSymbol[] = [];
  let currentClass: string | null = null;

  for (let i = 0; i < lines.length && symbols.length < MAX_SYMBOLS_PER_FILE; i += 1) {
    const line = lines[i] ?? '';
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('//') || trimmed.startsWith('*') || trimmed.startsWith('@')) {
      continue;
    }

    const typeMatch =
      /^(?:public|protected|private)?\s*(?:abstract|final|static)?\s*(class|interface|record)\s+([A-Za-z_][A-Za-z0-9_]*)/.exec(
        trimmed,
      );
    if (typeMatch) {
      const kindWord = typeMatch[1];
      const name = typeMatch[2];
      if (!name) continue;
      const endLine = findBraceBlockEnd(lines, i);
      symbols.push({
        name,
        kind: kindWord === 'interface' ? 'interface' : 'class',
        signature: compactSignature(trimmed.replace(/\s*\{$/, '')),
        startLine: i + 1,
        endLine,
        exported: trimmed.startsWith('public '),
      });
      currentClass = name;
      continue;
    }

    const methodMatch =
      /^(public|protected|private)\s+(?:static\s+|final\s+|synchronized\s+)*[A-Za-z0-9_<>,[\].?\s]+\s+([A-Za-z_][A-Za-z0-9_]*)\s*\([^;]*\)\s*(?:throws\s+[^{]+)?\{?$/.exec(
        trimmed,
      );
    if (methodMatch && !trimmed.includes(' new ') && !trimmed.startsWith('return ')) {
      const visibility = methodMatch[1];
      const methodName = methodMatch[2];
      if (!methodName || ['if', 'for', 'while', 'switch', 'catch'].includes(methodName)) continue;
      const endLine = trimmed.includes('{') ? findBraceBlockEnd(lines, i) : i + 1;
      symbols.push({
        name: currentClass ? `${currentClass}.${methodName}` : methodName,
        kind: 'method',
        signature: compactSignature(trimmed.replace(/\s*\{$/, '')),
        startLine: i + 1,
        endLine,
        exported: visibility === 'public',
      });
    }
  }

  return symbols;
}

function extractRustSymbols(content: string): CodeSymbol[] {
  const lines = content.split(/\r?\n/);
  const symbols: CodeSymbol[] = [];
  let currentScope: string | null = null;
  let currentScopeEndLine = -1;
  let currentScopeExported = false;

  for (let i = 0; i < lines.length && symbols.length < MAX_SYMBOLS_PER_FILE; i += 1) {
    const lineNum = i + 1;
    if (currentScope && lineNum > currentScopeEndLine) {
      currentScope = null;
      currentScopeEndLine = -1;
      currentScopeExported = false;
    }

    const line = lines[i] ?? '';
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('//') || trimmed.startsWith('/*') || trimmed.startsWith('*') || trimmed.startsWith('#[')) {
      continue;
    }

    const implMatch =
      /^impl(?:<[^>]+>)?\s+(?:[A-Za-z0-9_:]+\s*(?:<[^>]+>)?\s+for\s+)?([A-Za-z_][A-Za-z0-9_]*)/.exec(
        trimmed,
      );
    if (implMatch && trimmed.includes('{')) {
      currentScope = implMatch[1] ?? null;
      currentScopeEndLine = findBraceBlockEnd(lines, i);
      currentScopeExported = false;
      continue;
    }

    const structMatch = /^(pub(?:\([^)]*\))?\s+)?struct\s+([A-Za-z_][A-Za-z0-9_]*)/.exec(trimmed);
    if (structMatch) {
      const name = structMatch[2];
      if (!name) continue;
      const endLine = trimmed.includes('{') ? findBraceBlockEnd(lines, i) : lineNum;
      symbols.push({
        name,
        kind: 'struct',
        signature: compactSignature(trimmed.replace(/\s*\{$/, '')),
        startLine: lineNum,
        endLine,
        exported: Boolean(structMatch[1]),
      });
      continue;
    }

    const enumMatch = /^(pub(?:\([^)]*\))?\s+)?enum\s+([A-Za-z_][A-Za-z0-9_]*)/.exec(trimmed);
    if (enumMatch) {
      const name = enumMatch[2];
      if (!name) continue;
      const endLine = trimmed.includes('{') ? findBraceBlockEnd(lines, i) : lineNum;
      symbols.push({
        name,
        kind: 'type',
        signature: compactSignature(trimmed.replace(/\s*\{$/, '')),
        startLine: lineNum,
        endLine,
        exported: Boolean(enumMatch[1]),
      });
      continue;
    }

    const traitMatch = /^(pub(?:\([^)]*\))?\s+)?trait\s+([A-Za-z_][A-Za-z0-9_]*)/.exec(trimmed);
    if (traitMatch) {
      const name = traitMatch[2];
      if (!name) continue;
      const endLine = trimmed.includes('{') ? findBraceBlockEnd(lines, i) : lineNum;
      const exported = Boolean(traitMatch[1]);
      symbols.push({
        name,
        kind: 'interface',
        signature: compactSignature(trimmed.replace(/\s*\{$/, '')),
        startLine: lineNum,
        endLine,
        exported,
      });
      if (trimmed.includes('{')) {
        currentScope = name;
        currentScopeEndLine = endLine;
        currentScopeExported = exported;
      }
      continue;
    }

    const fnMatch =
      /^(pub(?:\([^)]*\))?\s+)?(?:const\s+)?(?:async\s+)?(?:unsafe\s+)?fn\s+([A-Za-z_][A-Za-z0-9_]*)\s*(?:<[^>]*>)?\s*\(/.exec(
        trimmed,
      );
    if (fnMatch) {
      const fnName = fnMatch[2];
      if (!fnName) continue;
      const endLine = trimmed.includes('{') ? findBraceBlockEnd(lines, i) : lineNum;
      const isMethod = Boolean(currentScope && lineNum <= currentScopeEndLine);
      symbols.push({
        name: isMethod && currentScope ? `${currentScope}.${fnName}` : fnName,
        kind: isMethod ? 'method' : 'function',
        signature: compactSignature(trimmed.replace(/\s*\{$/, '')),
        startLine: lineNum,
        endLine,
        exported: Boolean(fnMatch[1]) || (isMethod && currentScopeExported),
      });
    }
  }

  return symbols;
}

export function extractSymbols(
  filePath: string,
  language: SupportedLanguage,
  content: string,
): CodeSymbol[] {
  let raw: CodeSymbol[] = [];
  if (language === 'typescript') {
    raw = extractTypeScriptOrJsSymbols(filePath, content, false);
  } else if (language === 'javascript') {
    raw = extractTypeScriptOrJsSymbols(filePath, content, true);
  } else if (language === 'python') {
    raw = extractPythonSymbols(content);
  } else if (language === 'go') {
    raw = extractGoSymbols(content);
  } else if (language === 'java') {
    raw = extractJavaSymbols(content);
  } else if (language === 'rust') {
    raw = extractRustSymbols(content);
  }

  if (raw.length === 0) return [];
  const lines = content.split(/\r?\n/);
  return raw.map((sym) => {
    const hotspot = computeSymbolHotspot(lines, sym.startLine, sym.endLine);
    return {
      ...sym,
      complexity: hotspot.complexity,
      riskScore: hotspot.riskScore,
      ...(hotspot.riskTags.length > 0 ? { riskTags: hotspot.riskTags } : {}),
    };
  });
}

export function buildPreviewSnippet(content: string, maxLines = 24): string {
  const lines = content.split(/\r?\n/).slice(0, maxLines);
  const text = lines.join('\n');
  return text.length > 1_200 ? `${text.slice(0, 1_200)}\n...` : text;
}

export interface BuildRepoMapInput {
  owner: string;
  repo: string;
  commitSha: string;
  languageSummary: Record<string, number>;
  manifests: ManifestSummary[];
  readmeExcerpt: string;
  indexedFiles: IndexedFile[];
}

export function buildRepoMap(input: BuildRepoMapInput): {
  repoMap: string;
  estimatedTokens: number;
} {
  const maxChars = Math.floor(REPO_LIMITS.maxRepoMapTokens * 3.5);
  const shortSha = input.commitSha.slice(0, 7);
  const langLine = Object.entries(input.languageSummary)
    .sort((a, b) => b[1] - a[1])
    .map(([lang, count]) => `${lang}:${count}`)
    .join(', ');

  const headerParts = [
    `# Repo Map: ${input.owner}/${input.repo}@${shortSha}`,
    `Languages: ${langLine || 'unknown'}`,
  ];

  if (input.manifests.length > 0) {
    headerParts.push('## Manifests');
    for (const manifest of input.manifests.slice(0, 4)) {
      headerParts.push(`- ${manifest.path}: ${compactSignature(manifest.summary)}`);
    }
  }

  let readmeSection = '';
  if (input.readmeExcerpt.trim()) {
    const trimmedReadme = input.readmeExcerpt.trim().slice(0, 600);
    readmeSection = `\n## README Excerpt\n${trimmedReadme}\n`;
  }

  const fileSections: string[] = [];
  for (const file of input.indexedFiles) {
    const lines = [
      `## ${file.path} (${file.language}, ${file.lineCount} lines, score=${file.score})`,
    ];
    for (const sym of file.symbols.slice(0, 15)) {
      const exp = sym.exported ? 'export ' : '';
      const hotspotSuffix =
        sym.riskScore && sym.riskScore >= 4
          ? ` {cc=${sym.complexity ?? 1}${sym.riskTags?.length ? `, risk=${sym.riskTags.slice(0, 2).join('|')}` : ''}}`
          : '';
      lines.push(
        `- ${exp}${sym.kind} ${sym.name} [L${sym.startLine}-L${sym.endLine}]${hotspotSuffix}: ${sym.signature}`,
      );
    }
    if (file.symbols.length === 0) {
      lines.push('- (no top-level symbols extracted)');
    }
    fileSections.push(lines.join('\n'));
  }

  const assemble = (readme: string, sections: string[]): string =>
    `${headerParts.join('\n')}${readme}\n## Core Files\n${sections.join('\n\n')}`.trim();

  let repoMap = assemble(readmeSection, fileSections);

  // Enforce hard 4k-token budget by dropping README first, then trimming lowest-score files.
  if (repoMap.length > maxChars && readmeSection) {
    readmeSection = '';
    repoMap = assemble(readmeSection, fileSections);
  }

  const trimmedSections = [...fileSections];
  while (repoMap.length > maxChars && trimmedSections.length > 1) {
    trimmedSections.pop();
    repoMap = assemble(readmeSection, trimmedSections);
  }

  if (repoMap.length > maxChars) {
    repoMap = `${repoMap.slice(0, maxChars - 16)}\n... (truncated)`;
  }

  return {
    repoMap,
    estimatedTokens: Math.min(REPO_LIMITS.maxRepoMapTokens, estimateTokens(repoMap)),
  };
}

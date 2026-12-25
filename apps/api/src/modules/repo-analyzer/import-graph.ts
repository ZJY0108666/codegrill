import type { ImportHub, SupportedLanguage } from '@codegrill/shared';

export interface ImportGraphFileInput {
  path: string;
  language: SupportedLanguage;
  content: string;
}

export interface ImportGraphResult {
  hubs: ImportHub[];
  inDegreeByPath: Record<string, number>;
  outDegreeByPath: Record<string, number>;
}

function normalizePosix(p: string): string {
  const parts = p.replace(/\\/g, '/').split('/');
  const stack: string[] = [];
  for (const part of parts) {
    if (!part || part === '.') continue;
    if (part === '..') {
      stack.pop();
    } else {
      stack.push(part);
    }
  }
  return stack.join('/');
}

function dirnamePosix(filePath: string): string {
  const idx = filePath.lastIndexOf('/');
  return idx === -1 ? '' : filePath.slice(0, idx);
}

function stripExtension(filePath: string): string {
  return filePath.replace(/\.(tsx?|jsx?|mjs|cjs|py|go|java|rs)$/i, '');
}

export function extractImports(language: SupportedLanguage, content: string): string[] {
  const specs = new Set<string>();

  if (language === 'typescript' || language === 'javascript') {
    const esmRegex = /(?:import|export)\s+(?:type\s+)?(?:[^'";]+?\s+from\s+)?['"]([^'"]+)['"]/g;
    const cjsRegex = /\brequire\(\s*['"]([^'"]+)['"]\s*\)/g;
    let m: RegExpExecArray | null;
    while ((m = esmRegex.exec(content)) !== null) {
      if (m[1]) specs.add(m[1]);
    }
    while ((m = cjsRegex.exec(content)) !== null) {
      if (m[1]) specs.add(m[1]);
    }
  } else if (language === 'python') {
    const fromRegex = /^\s*from\s+([.A-Za-z0-9_]+)\s+import\b/gm;
    const impRegex = /^\s*import\s+([A-Za-z0-9_.,\s]+)/gm;
    let m: RegExpExecArray | null;
    while ((m = fromRegex.exec(content)) !== null) {
      if (m[1]) specs.add(m[1].trim());
    }
    while ((m = impRegex.exec(content)) !== null) {
      const list = m[1] ?? '';
      for (const item of list.split(',')) {
        const mod = item.trim().split(/\s+/)[0];
        if (mod) specs.add(mod);
      }
    }
  } else if (language === 'go') {
    const singleRegex = /^\s*import\s+"([^"]+)"/gm;
    const blockRegex = /import\s*\(([\s\S]*?)\)/g;
    let m: RegExpExecArray | null;
    while ((m = singleRegex.exec(content)) !== null) {
      if (m[1]) specs.add(m[1]);
    }
    while ((m = blockRegex.exec(content)) !== null) {
      const inner = m[1] ?? '';
      const lineRegex = /"([^"]+)"/g;
      let im: RegExpExecArray | null;
      while ((im = lineRegex.exec(inner)) !== null) {
        if (im[1]) specs.add(im[1]);
      }
    }
  } else if (language === 'java') {
    const javaRegex = /^\s*import\s+(?:static\s+)?([A-Za-z0-9_.]+);/gm;
    let m: RegExpExecArray | null;
    while ((m = javaRegex.exec(content)) !== null) {
      if (m[1]) specs.add(m[1]);
    }
  }

  return Array.from(specs);
}

function resolveInternalTarget(
  fromFile: ImportGraphFileInput,
  specifier: string,
  allPaths: string[],
  strippedMap: Map<string, string>,
): string | null {
  if (fromFile.language === 'typescript' || fromFile.language === 'javascript') {
    if (!specifier.startsWith('.')) return null;
    const base = dirnamePosix(fromFile.path);
    const resolved = normalizePosix(base ? `${base}/${specifier}` : specifier);
    const direct = strippedMap.get(stripExtension(resolved));
    if (direct && direct !== fromFile.path) return direct;
    const indexHit = strippedMap.get(`${resolved}/index`);
    if (indexHit && indexHit !== fromFile.path) return indexHit;
    return null;
  }

  if (fromFile.language === 'python') {
    const cleaned = specifier.replace(/^\.+/, '').replace(/\./g, '/');
    if (!cleaned) return null;
    const hit = allPaths.find(
      (p) =>
        p !== fromFile.path &&
        (stripExtension(p).endsWith(`/${cleaned}`) || stripExtension(p) === cleaned),
    );
    return hit ?? null;
  }

  if (fromFile.language === 'go') {
    const pkgTail = specifier.split('/').pop();
    if (!pkgTail) return null;
    const hit = allPaths.find(
      (p) => p !== fromFile.path && dirnamePosix(p).split('/').pop() === pkgTail,
    );
    return hit ?? null;
  }

  if (fromFile.language === 'java') {
    const className = specifier.split('.').pop();
    if (!className || className === '*') return null;
    const hit = allPaths.find(
      (p) => p !== fromFile.path && stripExtension(p).endsWith(`/${className}`),
    );
    return hit ?? null;
  }

  return null;
}

export function buildImportGraph(files: ImportGraphFileInput[]): ImportGraphResult {
  const allPaths = files.map((f) => f.path);
  const strippedMap = new Map<string, string>();
  const inDegreeByPath: Record<string, number> = {};
  const outDegreeByPath: Record<string, number> = {};

  for (const file of files) {
    strippedMap.set(stripExtension(file.path), file.path);
    inDegreeByPath[file.path] = 0;
    outDegreeByPath[file.path] = 0;
  }

  for (const file of files) {
    const specs = extractImports(file.language, file.content);
    const seenTargets = new Set<string>();
    for (const spec of specs) {
      const target = resolveInternalTarget(file, spec, allPaths, strippedMap);
      if (target && !seenTargets.has(target)) {
        seenTargets.add(target);
        inDegreeByPath[target] = (inDegreeByPath[target] ?? 0) + 1;
        outDegreeByPath[file.path] = (outDegreeByPath[file.path] ?? 0) + 1;
      }
    }
  }

  const hubs: ImportHub[] = files
    .map((file) => ({
      path: file.path,
      inDegree: inDegreeByPath[file.path] ?? 0,
      outDegree: outDegreeByPath[file.path] ?? 0,
    }))
    .sort((a, b) => {
      if (b.inDegree !== a.inDegree) return b.inDegree - a.inDegree;
      if (b.outDegree !== a.outDegree) return b.outDegree - a.outDegree;
      return a.path.localeCompare(b.path);
    });

  return { hubs, inDegreeByPath, outDegreeByPath };
}

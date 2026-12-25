import { REPO_LIMITS, type SupportedLanguage } from '@codegrill/shared';
import type { GitHubTreeEntry } from './github-client.service';

export interface FilteredSourceFile {
  path: string;
  sizeBytes: number;
  language: SupportedLanguage;
}

export interface FilteredTreeResult {
  sourceFiles: FilteredSourceFile[];
  manifestFiles: GitHubTreeEntry[];
  readmeFile: GitHubTreeEntry | null;
  languageSummary: Record<string, number>;
  filteredCount: number;
}

const IGNORED_DIRS = new Set([
  'node_modules',
  'dist',
  'build',
  'target',
  'vendor',
  '.git',
  '.next',
  'out',
  'coverage',
  '__pycache__',
  '.venv',
  'venv',
  'bin',
  'obj',
  '.gradle',
  '.idea',
  '.vscode',
]);

const IGNORED_FILENAMES = new Set([
  'package-lock.json',
  'pnpm-lock.yaml',
  'yarn.lock',
  'bun.lockb',
  'cargo.lock',
  'poetry.lock',
  'go.sum',
  'composer.lock',
]);

const IGNORED_EXTENSIONS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.svg',
  '.ico',
  '.bmp',
  '.pdf',
  '.zip',
  '.tar',
  '.gz',
  '.7z',
  '.rar',
  '.mp3',
  '.mp4',
  '.wav',
  '.mov',
  '.woff',
  '.woff2',
  '.ttf',
  '.eot',
  '.otf',
  '.exe',
  '.dll',
  '.so',
  '.dylib',
  '.class',
  '.jar',
  '.pyc',
  '.pyo',
  '.wasm',
  '.map',
  '.snap',
  '.min.js',
  '.min.css',
  '.d.ts',
]);

const MANIFEST_BASENAMES = new Set([
  'package.json',
  'tsconfig.json',
  'go.mod',
  'pyproject.toml',
  'requirements.txt',
  'pom.xml',
  'build.gradle',
  'build.gradle.kts',
  'cargo.toml',
]);

function getBaseName(filePath: string): string {
  const parts = filePath.split('/');
  return (parts[parts.length - 1] ?? filePath).toLowerCase();
}

export function detectLanguage(filePath: string): SupportedLanguage {
  const lower = filePath.toLowerCase();
  if (
    lower.endsWith('.ts') ||
    lower.endsWith('.tsx') ||
    lower.endsWith('.mts') ||
    lower.endsWith('.cts')
  ) {
    return 'typescript';
  }
  if (
    lower.endsWith('.js') ||
    lower.endsWith('.jsx') ||
    lower.endsWith('.mjs') ||
    lower.endsWith('.cjs')
  ) {
    return 'javascript';
  }
  if (lower.endsWith('.py')) return 'python';
  if (lower.endsWith('.go')) return 'go';
  if (lower.endsWith('.java')) return 'java';
  if (lower.endsWith('.rs')) return 'rust';
  return 'other';
}

export function isManifestFile(filePath: string): boolean {
  const depth = filePath.split('/').length;
  if (depth > 3) return false;
  return MANIFEST_BASENAMES.has(getBaseName(filePath));
}

export function isReadmeFile(filePath: string): boolean {
  const parts = filePath.split('/');
  if (parts.length !== 1) return false;
  const base = (parts[0] ?? '').toLowerCase();
  return base === 'readme.md' || base === 'readme.rst' || base === 'readme.txt';
}

function hasIgnoredDirectory(filePath: string): boolean {
  const segments = filePath.toLowerCase().split('/');
  for (let i = 0; i < segments.length - 1; i += 1) {
    const seg = segments[i];
    if (seg && IGNORED_DIRS.has(seg)) {
      return true;
    }
  }
  return false;
}

function hasIgnoredExtension(filePath: string): boolean {
  const lower = filePath.toLowerCase();
  for (const ext of IGNORED_EXTENSIONS) {
    if (lower.endsWith(ext)) {
      return true;
    }
  }
  return false;
}

export function filterTreeFiles(entries: GitHubTreeEntry[]): FilteredTreeResult {
  const sourceFiles: FilteredSourceFile[] = [];
  const manifestFiles: GitHubTreeEntry[] = [];
  let readmeFile: GitHubTreeEntry | null = null;
  const languageSummary: Record<string, number> = {};

  for (const entry of entries) {
    if (entry.type !== 'blob') continue;
    if (hasIgnoredDirectory(entry.path)) continue;

    const baseName = getBaseName(entry.path);
    if (IGNORED_FILENAMES.has(baseName)) continue;
    if (entry.size > REPO_LIMITS.maxFileBytes) continue;

    if (!readmeFile && isReadmeFile(entry.path)) {
      readmeFile = entry;
      continue;
    }

    if (isManifestFile(entry.path)) {
      manifestFiles.push(entry);
      continue;
    }

    if (hasIgnoredExtension(entry.path)) continue;

    const language = detectLanguage(entry.path);
    languageSummary[language] = (languageSummary[language] ?? 0) + 1;

    if (language !== 'other') {
      sourceFiles.push({
        path: entry.path,
        sizeBytes: entry.size,
        language,
      });
    }
  }

  const sortedManifests = [...manifestFiles].sort((a, b) => {
    const depthDiff = a.path.split('/').length - b.path.split('/').length;
    if (depthDiff !== 0) return depthDiff;
    return a.path.localeCompare(b.path);
  });

  return {
    sourceFiles,
    manifestFiles: sortedManifests.slice(0, 6),
    readmeFile,
    languageSummary,
    filteredCount: sourceFiles.length + manifestFiles.length + (readmeFile ? 1 : 0),
  };
}

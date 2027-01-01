import type { RepoAnalysisResult, SupportedLanguage, TargetRole } from '@codegrill/shared';
import { buildPreviewSnippet, buildRepoMap, extractSymbols } from './ast-extractor';
import { buildImportGraph } from './import-graph';
import { extractTechStackFingerprints } from './tech-stack-extractor';

interface SampleFileSeed {
  path: string;
  language: SupportedLanguage;
  content: string;
}

interface SampleRepoSeed {
  owner: string;
  repo: string;
  defaultBranch: string;
  commitSha: string;
  sizeKb: number;
  totalFiles: number;
  filteredFiles: number;
  languageSummary: Record<string, number>;
  manifests: Array<{ path: string; summary: string; rawContent: string }>;
  readmeExcerpt: string;
  files: SampleFileSeed[];
}

const SAMPLE_REPO_SEEDS: Record<string, SampleRepoSeed> = {
  'vercel/swr': {
    owner: 'vercel',
    repo: 'swr',
    defaultBranch: 'main',
    commitSha: '8148ef0a3c92b7e1d4b5a6c7e8f9a0b1c2d3e4f5',
    sizeKb: 8_294,
    totalFiles: 346,
    filteredFiles: 41,
    languageSummary: { typescript: 193, javascript: 69, other: 43 },
    manifests: [
      {
        path: 'package.json',
        summary: 'name=swr; deps=[react, use-sync-external-store, dequal]; devDeps=[typescript, vitest]',
        rawContent: JSON.stringify({
          name: 'swr',
          dependencies: { react: '^18.3.0', 'use-sync-external-store': '^1.2.0', dequal: '^2.0.3' },
          devDependencies: { typescript: '^5.7.0', vitest: '^2.1.0' },
        }),
      },
    ],
    readmeExcerpt: 'SWR is a React Hooks library for data fetching using stale-while-revalidate caching, in-flight request deduplication, focus revalidation, and composable middleware.',
    files: [
      {
        path: 'src/index/use-swr.ts',
        language: 'typescript',
        content: [
          "import { createCacheHelper } from '../_internal/utils/cache';",
          "import { withMiddleware } from '../_internal/utils/with-middleware';",
          '',
          'const FETCH = new Map<string, [Promise<unknown>, number]>();',
          '',
          'export interface SwrOptions {',
          '  dedupingInterval: number;',
          '  errorRetryCount: number;',
          '  revalidateOnFocus?: boolean;',
          '}',
          '',
          'export function useSWRHandler<Data>(',
          '  key: string,',
          '  fetcher: (key: string) => Promise<Data>,',
          '  options: SwrOptions,',
          '  cache: Map<string, unknown>,',
          '): Promise<Data> {',
          '  const helper = createCacheHelper<Data>(cache, key);',
          '  const now = Date.now();',
          '  const active = FETCH.get(key);',
          '  if (active && now - active[1] < options.dedupingInterval) {',
          '    return active[0] as Promise<Data>;',
          '  }',
          '  const startTs = now;',
          '  const req = fetcher(key)',
          '    .then((data) => {',
          '      const latest = FETCH.get(key);',
          '      if (!latest || latest[1] <= startTs) {',
          '        helper.setCache({ data, error: undefined, updatedAt: startTs });',
          '      }',
          '      return data;',
          '    })',
          '    .catch((error: unknown) => {',
          '      helper.setCache({ error, updatedAt: startTs });',
          '      throw error;',
          '    })',
          '    .finally(() => {',
          '      const current = FETCH.get(key);',
          '      if (current && current[1] === startTs) {',
          '        FETCH.delete(key);',
          '      }',
          '    });',
          '  FETCH.set(key, [req, startTs]);',
          '  return req;',
          '}',
          '',
          'export const useSWR = withMiddleware(useSWRHandler);',
        ].join('\n'),
      },
      {
        path: 'src/_internal/utils/cache.ts',
        language: 'typescript',
        content: [
          'export interface CacheEntry<Data> {',
          '  data?: Data;',
          '  error?: unknown;',
          '  updatedAt?: number;',
          '}',
          '',
          'export function createCacheHelper<Data>(cache: Map<string, unknown>, key: string) {',
          '  const getCache = (): CacheEntry<Data> => {',
          '    if (!key) return {};',
          '    return (cache.get(key) as CacheEntry<Data> | undefined) ?? {};',
          '  };',
          '  const setCache = (patch: Partial<CacheEntry<Data>>): void => {',
          '    if (!key) return;',
          '    const prev = getCache();',
          '    cache.set(key, { ...prev, ...patch });',
          '  };',
          '  const deleteCache = (): void => {',
          '    if (!key) return;',
          '    cache.delete(key);',
          '  };',
          '  return { getCache, setCache, deleteCache };',
          '}',
        ].join('\n'),
      },
      {
        path: 'src/_internal/utils/with-middleware.ts',
        language: 'typescript',
        content: [
          'export type Middleware<T extends (...args: never[]) => unknown> = (next: T) => T;',
          '',
          'export function withMiddleware<T extends (...args: never[]) => unknown>(',
          '  handler: T,',
          '  middlewares: Array<Middleware<T>> = [],',
          '): T {',
          '  return middlewares.reduceRight<T>((next, mw) => mw(next), handler);',
          '}',
        ].join('\n'),
      },
    ],
  },
  'pallets/flask': {
    owner: 'pallets',
    repo: 'flask',
    defaultBranch: 'main',
    commitSha: '49943b5a1e2f3c4d5e6f7a8b9c0d1e2f3a4b5c6d',
    sizeKb: 6_420,
    totalFiles: 184,
    filteredFiles: 36,
    languageSummary: { python: 121, other: 27 },
    manifests: [
      {
        path: 'pyproject.toml',
        summary: 'name=flask; deps=[werkzeug, jinja2, click, itsdangerous, blinker]',
        rawContent: '[project]\nname = "flask"\ndependencies = ["werkzeug>=3.0", "jinja2>=3.1", "click>=8.1", "itsdangerous>=2.1", "blinker>=1.6"]',
      },
    ],
    readmeExcerpt: 'Flask is a lightweight WSGI web application framework designed to make getting started quick and easy, with the ability to scale up to complex applications.',
    files: [
      {
        path: 'src/flask/app.py',
        language: 'python',
        content: [
          'from typing import Any, Callable, Dict, Optional',
          '',
          'class FlaskApp:',
          '    def __init__(self, import_name: str) -> None:',
          '        self.import_name = import_name',
          '        self.view_functions: Dict[str, Callable[..., Any]] = {}',
          '        self.error_handlers: Dict[int, Callable[[Exception], Any]] = {}',
          '',
          '    def full_dispatch_request(self, endpoint: str, args: Dict[str, Any]) -> Any:',
          '        view = self.view_functions.get(endpoint)',
          '        if view is None:',
          '            raise LookupError(f"Unknown endpoint: {endpoint}")',
          '        try:',
          '            return view(**args)',
          '        except Exception as exc:',
          '            return self.handle_user_exception(exc)',
          '',
          '    def handle_user_exception(self, exc: Exception) -> Any:',
          '        status = getattr(exc, "code", 500)',
          '        handler: Optional[Callable[[Exception], Any]] = self.error_handlers.get(status)',
          '        if handler is not None:',
          '            return handler(exc)',
          '        raise exc',
        ].join('\n'),
      },
      {
        path: 'src/flask/ctx.py',
        language: 'python',
        content: [
          'from contextvars import ContextVar',
          'from typing import Any, Optional',
          '',
          '_app_ctx: ContextVar[Optional[Any]] = ContextVar("flask_app_ctx", default=None)',
          '',
          'class AppContext:',
          '    def __init__(self, app: Any) -> None:',
          '        self.app = app',
          '        self._token: Any = None',
          '',
          '    def push(self) -> None:',
          '        self._token = _app_ctx.set(self)',
          '',
          '    def pop(self) -> None:',
          '        if self._token is not None:',
          '            _app_ctx.reset(self._token)',
          '            self._token = None',
        ].join('\n'),
      },
    ],
  },
  'gin-gonic/gin': {
    owner: 'gin-gonic',
    repo: 'gin',
    defaultBranch: 'master',
    commitSha: '7c8d9e0f1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d',
    sizeKb: 4_850,
    totalFiles: 142,
    filteredFiles: 22,
    languageSummary: { go: 96, other: 24 },
    manifests: [
      {
        path: 'go.mod',
        summary: 'module github.com/gin-gonic/gin | go 1.21 | require golang.org/x/net',
        rawContent: 'module github.com/gin-gonic/gin\ngo 1.21\nrequire (\n  github.com/go-playground/validator/v10 v10.20.0\n)',
      },
    ],
    readmeExcerpt: 'Gin is a high-performance HTTP web framework written in Go featuring a radix-tree router, zero-allocation context pooling, and middleware chains.',
    files: [
      {
        path: 'gin.go',
        language: 'go',
        content: [
          'package gin',
          '',
          'import "sync"',
          '',
          'type Engine struct {',
          '    pool sync.Pool',
          '}',
          '',
          'func (engine *Engine) ServeHTTP(w any, req any) {',
          '    c := engine.pool.Get().(*Context)',
          '    c.reset()',
          '    defer engine.pool.Put(c)',
          '    engine.handleHTTPRequest(c)',
          '}',
          '',
          'func (engine *Engine) handleHTTPRequest(c *Context) {',
          '    if c == nil {',
          '        return',
          '    }',
          '    c.Next()',
          '}',
        ].join('\n'),
      },
      {
        path: 'context.go',
        language: 'go',
        content: [
          'package gin',
          '',
          'type HandlerFunc func(*Context)',
          '',
          'type Context struct {',
          '    handlers []HandlerFunc',
          '    index    int8',
          '    aborted  bool',
          '}',
          '',
          'func (c *Context) reset() {',
          '    c.index = -1',
          '    c.aborted = false',
          '}',
          '',
          'func (c *Context) Next() {',
          '    c.index++',
          '    for c.index < int8(len(c.handlers)) {',
          '        if c.aborted {',
          '            return',
          '        }',
          '        c.handlers[c.index](c)',
          '        c.index++',
          '    }',
          '}',
        ].join('\n'),
      },
    ],
  },
  'dtolnay/anyhow': {
    owner: 'dtolnay',
    repo: 'anyhow',
    defaultBranch: 'master',
    commitSha: '9f8e7d6c5b4a3f2e1d0c9b8a7f6e5d4c3b2a1f0e',
    sizeKb: 1_920,
    totalFiles: 68,
    filteredFiles: 12,
    languageSummary: { rust: 42, other: 14 },
    manifests: [
      {
        path: 'Cargo.toml',
        summary: 'name = "anyhow" | edition = "2018"',
        rawContent: '[package]\nname = "anyhow"\nversion = "1.0.86"\nedition = "2018"\n[features]\ndefault = ["std"]',
      },
    ],
    readmeExcerpt: 'Flexible concrete Error type built on std::error::Error for ergonomic error propagation and context attachment in Rust applications.',
    files: [
      {
        path: 'src/error.rs',
        language: 'rust',
        content: [
          'pub struct ErrorImpl<E> {',
          '    pub error: E,',
          '}',
          '',
          'impl<E> ErrorImpl<E> {',
          '    pub fn new(error: E) -> Self {',
          '        Self { error }',
          '    }',
          '}',
          '',
          'pub fn downcast_ref<T>(target: Option<&T>) -> Result<&T, &\'static str> {',
          '    match target {',
          '        Some(val) => Ok(val),',
          '        None => Err("downcast target type mismatch"),',
          '    }',
          '}',
        ].join('\n'),
      },
      {
        path: 'src/context.rs',
        language: 'rust',
        content: [
          'pub trait Context<T, E> {',
          '    fn context(self, msg: &str) -> Result<T, String>;',
          '}',
          '',
          'impl<T, E: core::fmt::Display> Context<T, E> for Result<T, E> {',
          '    fn context(self, msg: &str) -> Result<T, String> {',
          '        match self {',
          '            Ok(ok) => Ok(ok),',
          '            Err(err) => Err(format!("{}: {}", msg, err)),',
          '        }',
          '    }',
          '}',
        ].join('\n'),
      },
    ],
  },
};

export function getSampleRepoFallback(
  owner: string,
  repo: string,
  targetRole: TargetRole,
): RepoAnalysisResult | null {
  const key = `${owner.toLowerCase()}/${repo.toLowerCase()}`;
  const seed = SAMPLE_REPO_SEEDS[key];
  if (!seed) return null;

  const indexedFiles = seed.files.map((file, idx) => {
    const symbols = extractSymbols(file.path, file.language, file.content);
    const lineCount = file.content.split(/\r?\n/).length;
    return {
      path: file.path,
      language: file.language,
      sizeBytes: Buffer.byteLength(file.content, 'utf8'),
      lineCount,
      score: Number((18 - idx * 2).toFixed(2)),
      scoreReasons: ['sample-snapshot', `role:${targetRole}`],
      symbols,
      previewSnippet: buildPreviewSnippet(file.content),
      fullContent: file.content,
    };
  });

  const importGraph = buildImportGraph(
    indexedFiles.map((file) => ({
      path: file.path,
      language: file.language,
      content: file.fullContent,
    })),
  );

  const techStackFingerprints = extractTechStackFingerprints({
    manifests: seed.manifests.map((m) => ({ path: m.path, content: m.rawContent })),
    indexedFiles,
  });

  const { repoMap, estimatedTokens } = buildRepoMap({
    owner: seed.owner,
    repo: seed.repo,
    commitSha: seed.commitSha,
    languageSummary: seed.languageSummary,
    manifests: seed.manifests.map((m) => ({ path: m.path, summary: m.summary })),
    readmeExcerpt: seed.readmeExcerpt,
    indexedFiles,
  });

  return {
    owner: seed.owner,
    repo: seed.repo,
    normalizedUrl: `https://github.com/${seed.owner}/${seed.repo}`,
    defaultBranch: seed.defaultBranch,
    commitSha: seed.commitSha,
    totalFiles: seed.totalFiles,
    filteredFiles: seed.filteredFiles,
    sizeKb: seed.sizeKb,
    languageSummary: seed.languageSummary,
    manifests: seed.manifests.map((m) => ({ path: m.path, summary: m.summary })),
    readmeExcerpt: seed.readmeExcerpt,
    indexedFiles,
    importHubs: importGraph.hubs.slice(0, 5),
    techStackFingerprints,
    repoMap,
    estimatedRepoMapTokens: estimatedTokens,
    isPrivateRepo: false,
    cached: true,
    analyzedAt: new Date().toISOString(),
  };
}

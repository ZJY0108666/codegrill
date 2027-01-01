import { describe, expect, it } from 'vitest';
import { REPO_LIMITS } from '@codegrill/shared';
import { buildRepoMap, computeSymbolHotspot, estimateTokens, extractSymbols } from '../ast-extractor';

describe('ast-extractor', () => {
  it('extracts TypeScript symbols with exact 1-based line numbers', () => {
    const tsCode = [
      'export interface TokenPayload {',
      '  sub: string;',
      '}',
      '',
      'export class AuthService {',
      '  verifyToken(token: string): boolean {',
      '    return token.length > 0;',
      '  }',
      '}',
      '',
      'export const hashKey = (raw: string): string => {',
      '  return raw.trim();',
      '};',
    ].join('\n');

    const symbols = extractSymbols('src/auth.ts', 'typescript', tsCode);
    expect(symbols.map((s) => `${s.kind}:${s.name}:L${s.startLine}-L${s.endLine}`)).toEqual([
      'interface:TokenPayload:L1-L3',
      'class:AuthService:L5-L9',
      'method:AuthService.verifyToken:L6-L8',
      'function:hashKey:L11-L13',
    ]);
  });

  it('extracts Python class and method symbols accurately', () => {
    const pyCode = [
      'class Router:',
      '    def register(self, path):',
      '        return path',
      '',
      'async def handle_request(req):',
      '    return req',
    ].join('\n');

    const symbols = extractSymbols('app/router.py', 'python', pyCode);
    expect(symbols.map((s) => `${s.kind}:${s.name}:L${s.startLine}-L${s.endLine}`)).toEqual([
      'class:Router:L1-L3',
      'method:Router.register:L2-L3',
      'function:handle_request:L5-L6',
    ]);
  });

  it('extracts Go struct, interface, function, and method symbols', () => {
    const goCode = [
      'type Engine struct {',
      '    Name string',
      '}',
      '',
      'func NewEngine() *Engine {',
      '    return &Engine{}',
      '}',
      '',
      'func (e *Engine) Run(addr string) error {',
      '    return nil',
      '}',
    ].join('\n');

    const symbols = extractSymbols('gin.go', 'go', goCode);
    expect(symbols.map((s) => `${s.kind}:${s.name}:L${s.startLine}-L${s.endLine}`)).toEqual([
      'struct:Engine:L1-L3',
      'function:NewEngine:L5-L7',
      'method:Run:L9-L11',
    ]);
  });

  it('extracts Java class and method symbols', () => {
    const javaCode = [
      'public class GreetingController {',
      '    public String greeting(String name) {',
      '        return "Hello " + name;',
      '    }',
      '}',
    ].join('\n');

    const symbols = extractSymbols('GreetingController.java', 'java', javaCode);
    expect(symbols.map((s) => `${s.kind}:${s.name}:L${s.startLine}-L${s.endLine}`)).toEqual([
      'class:GreetingController:L1-L5',
      'method:GreetingController.greeting:L2-L4',
    ]);
  });

  it('extracts Rust struct, enum, trait, function, and impl method symbols', () => {
    const rsCode = [
      '#[derive(Debug)]',
      'pub struct CacheEntry {',
      '    pub key: String,',
      '}',
      '',
      'pub enum CacheError {',
      '    NotFound,',
      '}',
      '',
      'pub trait Store {',
      '    fn get(&self, key: &str) -> Option<String>;',
      '}',
      '',
      'pub async fn init_store() -> bool {',
      '    true',
      '}',
      '',
      'impl CacheEntry {',
      '    pub fn new(key: String) -> Self {',
      '        Self { key }',
      '    }',
      '',
      '    fn key_len(&self) -> usize {',
      '        self.key.len()',
      '    }',
      '}',
    ].join('\n');

    const symbols = extractSymbols('src/cache.rs', 'rust', rsCode);
    expect(symbols.map((s) => `${s.kind}:${s.name}:L${s.startLine}-L${s.endLine}`)).toEqual([
      'struct:CacheEntry:L2-L4',
      'type:CacheError:L6-L8',
      'interface:Store:L10-L12',
      'method:Store.get:L11-L11',
      'function:init_store:L14-L16',
      'method:CacheEntry.new:L19-L21',
      'method:CacheEntry.key_len:L23-L25',
    ]);
  });

  it('enforces the 4,000-token hard cap when building Repo Map for large inputs', () => {
    const manyFiles = Array.from({ length: 12 }, (_, fileIdx) => ({
      path: `src/module_${fileIdx}/very_long_service_name.ts`,
      language: 'typescript' as const,
      sizeBytes: 10_000,
      lineCount: 400,
      score: 20 - fileIdx,
      scoreReasons: ['core-dir'],
      symbols: Array.from({ length: 15 }, (__, symIdx) => ({
        name: `handleOperationWithDetailedValidation_${fileIdx}_${symIdx}`,
        kind: 'function' as const,
        signature: `export async function handleOperationWithDetailedValidation_${fileIdx}_${symIdx}(payload: RequestPayloadDto, ctx: Context): Promise<Result>`,
        startLine: symIdx * 10 + 1,
        endLine: symIdx * 10 + 8,
        exported: true,
      })),
      previewSnippet: '',
    }));

    const { repoMap, estimatedTokens } = buildRepoMap({
      owner: 'org',
      repo: 'big-repo',
      commitSha: '1234567890abcdef',
      languageSummary: { typescript: 120 },
      manifests: [{ path: 'package.json', summary: 'deps=[a,b,c]' }],
      readmeExcerpt: 'R'.repeat(2_000),
      indexedFiles: manyFiles,
    });

    expect(estimatedTokens).toBeLessThanOrEqual(REPO_LIMITS.maxRepoMapTokens);
    expect(estimateTokens(repoMap)).toBeLessThanOrEqual(REPO_LIMITS.maxRepoMapTokens);
    expect(repoMap).toContain('# Repo Map: org/big-repo@1234567');
  });

  it('ignores braces inside strings/comments and computes cyclomatic complexity & risk tags', () => {
    const goCode = [
      'func ProcessBatch(',
      '    items []string,',
      '    limit int,',
      ') error {',
      '    // ignored comment brace } }',
      '    msg := "ignored string brace }"',
      '    if len(items) == 0 && limit > 0 {',
      '        return nil',
      '    }',
      '    go func() { _ = msg }()',
      '    // TODO: add mutex lock',
      '    return nil',
      '}',
    ].join('\n');

    const symbols = extractSymbols('worker.go', 'go', goCode);
    expect(symbols).toHaveLength(1);
    expect(symbols[0]?.name).toBe('ProcessBatch');
    expect(symbols[0]?.startLine).toBe(1);
    expect(symbols[0]?.endLine).toBe(13);
    expect(symbols[0]?.signature).toContain('limit int');
    expect(symbols[0]?.complexity).toBeGreaterThanOrEqual(3);
    expect(symbols[0]?.riskTags).toContain('async/concurrency');
    expect(symbols[0]?.riskTags).toContain('todo');

    const emptyCatch = computeSymbolHotspot(['try {', '  run();', '} catch (e) {}'], 1, 3);
    expect(emptyCatch.riskTags).toContain('empty-catch');
    expect(emptyCatch.riskScore).toBeGreaterThanOrEqual(4);
  });

  it('extracts non-type-only TypeScript re-export declarations', () => {
    const barrelCode = [
      "export * from './core';",
      "export { helper, createStore } from './store';",
      "export type { StoreOptions } from './types';",
    ].join('\n');

    const symbols = extractSymbols('src/index.ts', 'typescript', barrelCode);
    expect(symbols.length).toBeGreaterThanOrEqual(2);
    expect(symbols.some((s) => s.signature.includes('./core'))).toBe(true);
    expect(symbols.some((s) => s.signature.includes('./store'))).toBe(true);
    expect(symbols.some((s) => s.signature.includes('./types'))).toBe(false);
  });
});

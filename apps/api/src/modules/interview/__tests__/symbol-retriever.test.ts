import { describe, expect, it } from 'vitest';
import type { InterviewSessionState } from '@codegrill/shared';
import { selectPromptCodeChunks } from '../symbol-retriever';

describe('symbol-retriever', () => {
  it('retrieves a high-risk function past line 250 in full instead of truncating at line 120', () => {
    const padding = Array.from({ length: 249 }, (_, i) => `const helper_${i + 1} = ${i + 1};`);
    const targetBody = [
      'export async function reconcileCache(key: string) {',
      '  try {',
      '    await acquireLock(key);',
      '    return await fetchFresh(key);',
      '  } catch (err) {',
      '    return null;',
      '  }',
      '}',
    ];
    const fullContent = [...padding, ...targetBody].join('\n');

    const session: InterviewSessionState = {
      id: 'sess-ret-1',
      owner: 'acme',
      repo: 'cache',
      commitSha: '1234567890abcdef',
      targetRole: 'backend',
      strictness: 'standard',
      focusNote: '重点追问并发锁与缓存一致性',
      jdText: '负责高并发缓存服务，熟悉锁与异常容错。',
      status: 'INTERVIEWING',
      currentTurn: 1,
      maxTurns: 6,
      repoAnalysis: {
        owner: 'acme',
        repo: 'cache',
        normalizedUrl: 'https://github.com/acme/cache',
        defaultBranch: 'main',
        commitSha: '1234567890abcdef',
        totalFiles: 1,
        filteredFiles: 1,
        sizeKb: 20,
        languageSummary: { typescript: 1 },
        manifests: [],
        readmeExcerpt: '',
        indexedFiles: [
          {
            path: 'src/cache.ts',
            language: 'typescript',
            sizeBytes: fullContent.length,
            lineCount: 257,
            score: 12,
            scoreReasons: ['role:cache'],
            symbols: [
              {
                name: 'trivialBanner',
                kind: 'function',
                signature: 'export function trivialBanner()',
                startLine: 1,
                endLine: 4,
                exported: true,
                complexity: 1,
                riskScore: 0,
              },
              {
                name: 'reconcileCache',
                kind: 'function',
                signature: 'export async function reconcileCache(key: string)',
                startLine: 250,
                endLine: 257,
                exported: true,
                complexity: 4,
                riskScore: 9.2,
                riskTags: ['async/concurrency', 'error-handling', 'locking'],
              },
            ],
            previewSnippet: padding.slice(0, 10).join('\n'),
            fullContent,
          },
        ],
        importHubs: [],
        repoMap: '# Repo Map',
        estimatedRepoMapTokens: 10,
        cached: false,
        analyzedAt: new Date().toISOString(),
      },
      turns: [],
      tokenUsed: 0,
      llmMode: 'mock',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    const chunks = selectPromptCodeChunks(session, { mode: 'next_topic' });
    expect(chunks.length).toBeGreaterThanOrEqual(1);
    expect(chunks[0]?.symbolName).toBe('reconcileCache');
    expect(chunks[0]?.startLine).toBe(250);
    expect(chunks[0]?.numberedSource).toContain('252:     await acquireLock(key);');
  });
});

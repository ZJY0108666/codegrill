import { describe, expect, it } from 'vitest';
import type { IndexedFile, InterviewTurnRecord } from '@codegrill/shared';
import {
  buildCodeSlice,
  countConsecutiveSameFileTurns,
  pickFallbackEvidence,
  verifyCodeEvidence,
} from '../evidence-verifier';

const SAMPLE_FILES: IndexedFile[] = [
  {
    path: 'src/auth/token.service.ts',
    language: 'typescript',
    sizeBytes: 3_000,
    lineCount: 120,
    score: 18,
    scoreReasons: ['role:auth'],
    symbols: [
      {
        name: 'TokenService',
        kind: 'class',
        signature: 'export class TokenService',
        startLine: 10,
        endLine: 110,
        exported: true,
      },
      {
        name: 'TokenService.verify',
        kind: 'method',
        signature: 'verify(token: string): boolean',
        startLine: 25,
        endLine: 60,
        exported: true,
      },
    ],
    previewSnippet: 'export class TokenService {}',
  },
  {
    path: 'src/utils/empty.ts',
    language: 'typescript',
    sizeBytes: 200,
    lineCount: 15,
    score: 2,
    scoreReasons: [],
    symbols: [],
    previewSnippet: 'export default 1;',
  },
];

describe('evidence-verifier', () => {
  it('accepts exact symbol match and method suffix match', () => {
    expect(
      verifyCodeEvidence(
        {
          filePath: 'src/auth/token.service.ts',
          symbolName: 'TokenService.verify',
          startLine: 25,
          endLine: 60,
        },
        SAMPLE_FILES,
      ).valid,
    ).toBe(true);

    expect(
      verifyCodeEvidence(
        {
          filePath: 'src/auth/token.service.ts',
          symbolName: 'verify',
          startLine: 25,
          endLine: 60,
        },
        SAMPLE_FILES,
      ).valid,
    ).toBe(true);
  });

  it('rejects missing file, out-of-range line numbers, and hallucinated symbols', () => {
    const missingFile = verifyCodeEvidence(
      { filePath: 'src/fake.ts', symbolName: 'doMagic', startLine: 1, endLine: 10 },
      SAMPLE_FILES,
    );
    expect(missingFile.valid).toBe(false);

    const badLine = verifyCodeEvidence(
      {
        filePath: 'src/auth/token.service.ts',
        symbolName: 'TokenService',
        startLine: 10,
        endLine: 999,
      },
      SAMPLE_FILES,
    );
    expect(badLine.valid).toBe(false);

    const fakeSym = verifyCodeEvidence(
      {
        filePath: 'src/auth/token.service.ts',
        symbolName: 'nonExistentFn',
        startLine: 10,
        endLine: 20,
      },
      SAMPLE_FILES,
    );
    expect(fakeSym.valid).toBe(false);
  });

  it('picks unused fallback evidence deterministically', () => {
    const used = new Set(['src/auth/token.service.ts::TokenService']);
    const picked = pickFallbackEvidence(SAMPLE_FILES, used);
    expect(picked.evidence.filePath).toBe('src/auth/token.service.ts');
    expect(picked.evidence.symbolName).toBe('TokenService.verify');
  });

  it('builds exact code slices with ±5 context lines and GitHub permalink', () => {
    const fullContent = Array.from({ length: 30 }, (_, i) => `const line_${i + 1} = ${i + 1};`).join(
      '\n',
    );
    const file: IndexedFile = {
      ...SAMPLE_FILES[0]!,
      lineCount: 30,
      fullContent,
    };

    const slice = buildCodeSlice({
      owner: 'acme',
      repo: 'demo',
      commitSha: 'abcdef1234567890',
      file,
      startLine: 10,
      endLine: 12,
      contextLines: 5,
    });

    expect(slice.startLine).toBe(5);
    expect(slice.endLine).toBe(17);
    expect(slice.highlightStart).toBe(10);
    expect(slice.highlightEnd).toBe(12);
    expect(slice.lines).toHaveLength(13);
    expect(slice.githubUrl).toBe(
      'https://github.com/acme/demo/blob/abcdef1234567890/src/auth/token.service.ts#L10-L12',
    );
  });

  it('counts consecutive trailing turns targeting the same file', () => {
    const makeTurn = (turnIndex: number, filePath: string): InterviewTurnRecord => ({
      turnIndex,
      question: 'q',
      intent: 'i',
      evidence: { filePath, symbolName: 'fn', startLine: 1, endLine: 2 },
      codeSnippet: '',
      isFollowUp: false,
    });

    expect(
      countConsecutiveSameFileTurns([
        makeTurn(1, 'a.ts'),
        makeTurn(2, 'b.ts'),
        makeTurn(3, 'b.ts'),
      ]),
    ).toBe(2);
    expect(countConsecutiveSameFileTurns([makeTurn(1, 'b.ts'), makeTurn(2, 'a.ts')])).toBe(1);
  });
});

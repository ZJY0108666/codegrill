import { describe, expect, it } from 'vitest';
import type { IndexedFile } from '@codegrill/shared';
import { pickFallbackEvidence, verifyCodeEvidence } from '../evidence-verifier';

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
});

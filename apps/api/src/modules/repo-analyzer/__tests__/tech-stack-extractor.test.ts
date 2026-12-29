import { describe, expect, it } from 'vitest';
import { RepoAnalysisResultSchema } from '@codegrill/shared';
import { extractTechStackFingerprints } from '../tech-stack-extractor';

describe('tech-stack-extractor', () => {
  it('extracts runtime deps from package.json and ignores dev/test/lint tooling', () => {
    const fps = extractTechStackFingerprints({
      manifests: [
        {
          path: 'package.json',
          content: JSON.stringify({
            name: 'web-app',
            dependencies: {
              react: '^19.0.0',
              next: '15.5.0',
              ioredis: '^5.4.0',
              '@prisma/client': '^6.0.0',
            },
            devDependencies: {
              eslint: '^9.0.0',
              vitest: '^3.0.0',
              prettier: '^3.0.0',
              tailwindcss: '^3.4.0',
              '@types/pg': '^8.0.0',
              express: '^5.0.0', // intentionally in devDependencies to verify exclusion
            },
          }),
        },
      ],
      indexedFiles: [
        {
          path: 'src/app/page.tsx',
          language: 'typescript',
          fullContent:
            "import React from 'react';\nimport Link from 'next/link';\nimport Redis from 'ioredis';\nexport default function Page() { return null; }",
          previewSnippet: '',
        },
      ],
    });

    const byId = new Map(fps.map((f) => [f.id, f]));
    expect(byId.get('react')?.confidence).toBe(0.95);
    expect(byId.get('nextjs')?.confidence).toBe(0.95);
    expect(byId.get('redis')?.confidence).toBe(0.95);
    expect(byId.get('prisma')?.confidence).toBe(0.78);
    expect(byId.has('typescript_node')).toBe(true);

    // Ensure devDependencies & tooling are NOT misclassified
    expect(byId.has('express_fastify')).toBe(false);
    expect(byId.has('postgresql')).toBe(false);
    expect(fps.some((f) => /eslint|vitest|prettier|tailwind/i.test(f.name))).toBe(false);
  });

  it('extracts Go, Python, Rust, and Java manifests while skipping indirect/test/dev deps', () => {
    const goFps = extractTechStackFingerprints({
      manifests: [
        {
          path: 'go.mod',
          content: [
            'module example.com/svc',
            'go 1.22',
            'require (',
            '  github.com/gin-gonic/gin v1.10.0',
            '  github.com/redis/go-redis/v9 v9.5.0 // indirect',
            '  github.com/jackc/pgx/v5 v5.6.0',
            ')',
          ].join('\n'),
        },
      ],
      indexedFiles: [
        {
          path: 'router.go',
          language: 'go',
          fullContent: 'import "github.com/gin-gonic/gin"\nfunc f(ctx context.Context) { go func() {}() }',
          previewSnippet: '',
        },
      ],
    });
    expect(goFps.find((f) => f.id === 'gin')?.confidence).toBe(0.95);
    expect(goFps.find((f) => f.id === 'postgresql')?.confidence).toBe(0.78);
    expect(goFps.find((f) => f.id === 'go_concurrency')).toBeDefined();
    expect(goFps.find((f) => f.id === 'redis')).toBeUndefined(); // indirect only

    const pyFps = extractTechStackFingerprints({
      manifests: [
        {
          path: 'pyproject.toml',
          content: [
            '[project]',
            'dependencies = [',
            '  "fastapi>=0.115",',
            '  "sqlalchemy>=2.0",',
            ']',
            '[project.optional-dependencies]',
            'dev = ["pytest>=8.0", "redis>=5.0"]',
          ].join('\n'),
        },
      ],
      indexedFiles: [
        {
          path: 'app/main.py',
          language: 'python',
          fullContent: 'from fastapi import FastAPI\nasync def health(): return {"ok": True}',
          previewSnippet: '',
        },
      ],
    });
    expect(pyFps.find((f) => f.id === 'fastapi')?.confidence).toBe(0.95);
    expect(pyFps.find((f) => f.id === 'sqlalchemy')?.confidence).toBe(0.78);
    expect(pyFps.find((f) => f.id === 'python_asyncio')).toBeDefined();
    expect(pyFps.find((f) => f.id === 'redis')).toBeUndefined(); // optional dev group excluded

    const rustFps = extractTechStackFingerprints({
      manifests: [
        {
          path: 'Cargo.toml',
          content: [
            '[dependencies]',
            'tokio = { version = "1", features = ["full"] }',
            'axum = "0.7"',
            '[dev-dependencies]',
            'redis = "0.25"',
          ].join('\n'),
        },
      ],
      indexedFiles: [
        {
          path: 'src/main.rs',
          language: 'rust',
          fullContent: 'use tokio::sync::Mutex;\npub fn ok() -> Result<(), String> { Ok(()) }',
          previewSnippet: '',
        },
      ],
    });
    expect(rustFps.find((f) => f.id === 'tokio')?.confidence).toBe(0.95);
    expect(rustFps.find((f) => f.id === 'rust_web')?.confidence).toBe(0.78);
    expect(rustFps.find((f) => f.id === 'redis')).toBeUndefined(); // dev-dependencies excluded

    const javaFps = extractTechStackFingerprints({
      manifests: [
        {
          path: 'pom.xml',
          content: [
            '<dependencies>',
            '  <dependency><artifactId>spring-boot-starter-web</artifactId></dependency>',
            '  <dependency><artifactId>spring-data-redis</artifactId><scope>test</scope></dependency>',
            '</dependencies>',
          ].join('\n'),
        },
      ],
      indexedFiles: [
        {
          path: 'src/App.java',
          language: 'java',
          fullContent: 'import org.springframework.web.bind.annotation.RestController;',
          previewSnippet: '',
        },
      ],
    });
    expect(javaFps.find((f) => f.id === 'spring_boot')?.confidence).toBe(0.95);
    expect(javaFps.find((f) => f.id === 'redis')).toBeUndefined(); // test scope excluded
  });

  it('keeps RepoAnalysisResultSchema backward compatible when techStackFingerprints is omitted', () => {
    const parsed = RepoAnalysisResultSchema.safeParse({
      owner: 'vercel',
      repo: 'swr',
      normalizedUrl: 'https://github.com/vercel/swr',
      defaultBranch: 'main',
      commitSha: 'abcdef1234567',
      totalFiles: 10,
      filteredFiles: 5,
      sizeKb: 100,
      languageSummary: { typescript: 5 },
      manifests: [],
      readmeExcerpt: '',
      indexedFiles: [],
      repoMap: '# map',
      estimatedRepoMapTokens: 10,
      cached: false,
      analyzedAt: new Date().toISOString(),
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.techStackFingerprints).toBeUndefined();
    }
  });
});

import { describe, expect, it } from 'vitest';
import { buildImportGraph, extractImports } from '../import-graph';

describe('import-graph', () => {
  it('extracts imports across TS, Python, Go, and Java', () => {
    expect(
      extractImports(
        'typescript',
        `import { a } from './utils/helper';\nconst b = require('../cache/store');`,
      ),
    ).toEqual(['./utils/helper', '../cache/store']);

    expect(
      extractImports('python', `from .router import Router\nimport os, json as j`),
    ).toEqual(['.router', 'os', 'json']);

    expect(
      extractImports('go', `import (\n\t"fmt"\n\t"github.com/acme/app/router"\n)`),
    ).toEqual(['fmt', 'github.com/acme/app/router']);

    expect(extractImports('java', `import com.acme.service.AuthService;`)).toEqual([
      'com.acme.service.AuthService',
    ]);
  });

  it('computes inDegree and ranks architecture hub files first', () => {
    const graph = buildImportGraph([
      {
        path: 'src/core/cache.ts',
        language: 'typescript',
        content: 'export function getCache() {}',
      },
      {
        path: 'src/services/auth.ts',
        language: 'typescript',
        content: `import { getCache } from '../core/cache';\nexport function verify() { return getCache(); }`,
      },
      {
        path: 'src/services/user.ts',
        language: 'typescript',
        content: `import { getCache } from '../core/cache';\nimport { verify } from './auth';\nverify(); getCache();`,
      },
    ]);

    expect(graph.hubs[0]?.path).toBe('src/core/cache.ts');
    expect(graph.hubs[0]?.inDegree).toBe(2);
    expect(graph.hubs[0]?.outDegree).toBe(0);
    expect(graph.inDegreeByPath['src/services/auth.ts']).toBe(1);
    expect(graph.outDegreeByPath['src/services/user.ts']).toBe(2);
  });
});

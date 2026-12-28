import type { CodeChallenge } from '@codegrill/shared';

interface BankEntry {
  id: 'stable-key' | 'lru-cache' | 'backoff' | 'dedupe';
  keywords: string[];
  build: (context: string) => CodeChallenge;
}

const STABLE_KEY: BankEntry = {
  id: 'stable-key',
  keywords: ['key', 'serialize', 'hash', 'cache', 'store', 'memo', 'param'],
  build: (context) => ({
    title: '\u7a33\u5b9a\u7f13\u5b58\u952e\u5e8f\u5217\u5316',
    description: `${context}\n\u5b9e\u73b0 stableKey(value)\uff1a\u628a\u4efb\u610f JSON \u503c\u5e8f\u5217\u5316\u4e3a\u5b57\u7b26\u4e32\uff0c\u8981\u6c42\u5bf9\u8c61\u952e\u987a\u5e8f\u4e0d\u540c\u4f46\u5185\u5bb9\u76f8\u540c\u65f6\u7ed3\u679c\u4e00\u81f4\uff08\u5bf9\u8c61\u952e\u6309\u5b57\u5178\u5e8f\u6392\u5e8f\uff0c\u6570\u7ec4\u4fdd\u6301\u539f\u987a\u5e8f\uff09\uff0c\u8fd4\u56de\u683c\u5f0f\u4e0e JSON.stringify \u4e00\u81f4\u4f46\u952e\u6709\u5e8f\u3002`,
    functionName: 'stableKey',
    starterCode:
      'function stableKey(value) {\n  // TODO: \u5bf9\u8c61\u952e\u6309\u5b57\u5178\u5e8f\u6392\u5e8f\uff0c\u9012\u5f52\u5904\u7406\u6570\u7ec4\u4e0e\u5d4c\u5957\u5bf9\u8c61\n  return JSON.stringify(value);\n}',
    referenceSolution:
      "function stableKey(value) {\n  if (Array.isArray(value)) return '[' + value.map(stableKey).join(',') + ']';\n  if (value && typeof value === 'object') {\n    return '{' + Object.keys(value).sort().map(function (k) {\n      return JSON.stringify(k) + ':' + stableKey(value[k]);\n    }).join(',') + '}';\n  }\n  return JSON.stringify(value);\n}",
    tests: [
      {
        name: '\u5bf9\u8c61\u952e\u987a\u5e8f\u65e0\u5173',
        args: [['/api/user', { tab: 'a', id: 1 }]],
        expected: '["/api/user",{"id":1,"tab":"a"}]',
      },
      { name: '\u5305\u542b null', args: [['k', null]], expected: '["k",null]' },
      {
        name: '\u5d4c\u5957\u5bf9\u8c61\u4e0e\u6570\u7ec4',
        args: [{ b: [1, { d: 2, c: 1 }], a: true }],
        expected: '{"a":true,"b":[1,{"c":1,"d":2}]}',
      },
      { name: '\u57fa\u7840\u7c7b\u578b', args: ['plain'], expected: '"plain"' },
      { name: '\u7a7a\u6570\u7ec4', args: [[]], expected: '[]' },
    ],
    hint: '\u5148\u5224\u65ad\u6570\u7ec4\uff0c\u518d\u5224\u65ad\u666e\u901a\u5bf9\u8c61\uff08\u6ce8\u610f null\uff09\uff0c\u5176\u4f59\u4ea4\u7ed9 JSON.stringify\u3002',
    source: 'bank',
  }),
};

const LRU_CACHE: BankEntry = {
  id: 'lru-cache',
  keywords: ['cache', 'lru', 'evict', 'store', 'memo', 'capacity', 'ttl'],
  build: (context) => ({
    title: 'LRU \u7f13\u5b58\u6a21\u62df',
    description: `${context}\n\u5b9e\u73b0 lruSimulate(capacity, ops)\uff1aops \u4e3a [['put', key, value] | ['get', key]] \u5e8f\u5217\u3002get \u547d\u4e2d\u8fd4\u56de\u503c\u5e76\u5237\u65b0\u4f7f\u7528\u65f6\u95f4\uff0c\u672a\u547d\u4e2d\u8fd4\u56de -1\uff1bput \u8d85\u8fc7\u5bb9\u91cf\u65f6\u6dd8\u6c70\u6700\u4e45\u672a\u4f7f\u7528\u7684\u952e\u3002\u6309\u987a\u5e8f\u8fd4\u56de\u6240\u6709 get \u7684\u7ed3\u679c\u6570\u7ec4\u3002`,
    functionName: 'lruSimulate',
    starterCode:
      'function lruSimulate(capacity, ops) {\n  const results = [];\n  // TODO: \u7528 Map \u7684\u63d2\u5165\u987a\u5e8f\u7ef4\u62a4\u201c\u6700\u8fd1\u4f7f\u7528\u201d\u987a\u5e8f\n  return results;\n}',
    referenceSolution:
      "function lruSimulate(capacity, ops) {\n  const cache = new Map();\n  const out = [];\n  for (const op of ops) {\n    const kind = op[0], k = op[1], v = op[2];\n    if (kind === 'get') {\n      if (!cache.has(k)) { out.push(-1); continue; }\n      const val = cache.get(k);\n      cache.delete(k);\n      cache.set(k, val);\n      out.push(val);\n    } else {\n      if (cache.has(k)) cache.delete(k);\n      cache.set(k, v);\n      if (cache.size > capacity) cache.delete(cache.keys().next().value);\n    }\n  }\n  return out;\n}",
    tests: [
      {
        name: '\u57fa\u7840\u6dd8\u6c70',
        args: [2, [['put', 'a', 1], ['put', 'b', 2], ['get', 'a'], ['put', 'c', 3], ['get', 'b'], ['get', 'c']]],
        expected: [1, -1, 3],
      },
      {
        name: '\u5bb9\u91cf\u4e3a 1',
        args: [1, [['put', 'x', 1], ['put', 'y', 2], ['get', 'x'], ['get', 'y']]],
        expected: [-1, 2],
      },
      {
        name: '\u8986\u76d6\u5df2\u6709\u952e',
        args: [2, [['put', 'a', 1], ['put', 'a', 9], ['get', 'a']]],
        expected: [9],
      },
      {
        name: '\u66f4\u65b0\u4f1a\u5237\u65b0\u6700\u8fd1\u4f7f\u7528',
        args: [2, [['put', 'a', 1], ['put', 'b', 2], ['put', 'a', 3], ['put', 'c', 4], ['get', 'a'], ['get', 'b']]],
        expected: [3, -1],
      },
    ],
    hint: 'Map \u4f1a\u8bb0\u4f4f\u63d2\u5165\u987a\u5e8f\uff1a\u8bbf\u95ee\u65f6\u5148 delete \u518d set\uff0c\u6700\u65e7\u7684\u952e\u5c31\u662f keys().next().value\u3002',
    source: 'bank',
  }),
};

const BACKOFF: BankEntry = {
  id: 'backoff',
  keywords: ['retry', 'error', 'timeout', 'fetch', 'request', 'fail', 'backoff', 'abort'],
  build: (context) => ({
    title: '\u6307\u6570\u9000\u907f\u91cd\u8bd5\u95f4\u9694',
    description: `${context}\n\u5b9e\u73b0 backoffDelays(attempts, baseMs, capMs, factor)\uff1a\u8fd4\u56de\u524d attempts \u6b21\u91cd\u8bd5\u7684\u7b49\u5f85\u6beb\u79d2\u6570\u7ec4\uff0c\u7b2c i \u6b21\uff08\u4ece 0 \u5f00\u59cb\uff09\u7684\u7b49\u5f85\u4e3a min(capMs, baseMs * factor^i)\u3002attempts \u4e3a 0 \u65f6\u8fd4\u56de\u7a7a\u6570\u7ec4\u3002`,
    functionName: 'backoffDelays',
    starterCode:
      'function backoffDelays(attempts, baseMs, capMs, factor) {\n  // TODO: \u8ba1\u7b97\u6bcf\u6b21\u91cd\u8bd5\u7684\u7b49\u5f85\u65f6\u95f4\uff0c\u4e0d\u8d85\u8fc7 capMs\n  return [];\n}',
    referenceSolution:
      'function backoffDelays(attempts, baseMs, capMs, factor) {\n  const out = [];\n  for (let i = 0; i < attempts; i += 1) {\n    out.push(Math.min(capMs, baseMs * Math.pow(factor, i)));\n  }\n  return out;\n}',
    tests: [
      { name: '\u89e6\u9876\u622a\u65ad', args: [5, 100, 1000, 2], expected: [100, 200, 400, 800, 1000] },
      { name: '\u56e0\u5b50\u4e3a 3', args: [3, 50, 500, 3], expected: [50, 150, 450] },
      { name: '\u96f6\u6b21\u91cd\u8bd5', args: [0, 100, 1000, 2], expected: [] },
      { name: '\u4e0a\u9650\u5c0f\u4e8e\u7b2c\u4e8c\u6b21', args: [4, 200, 300, 2], expected: [200, 300, 300, 300] },
    ],
    hint: 'Math.pow(factor, i) \u518d\u4e58 baseMs\uff0c\u6700\u540e\u7528 Math.min \u9650\u5236\u4e0a\u9650\u3002',
    source: 'bank',
  }),
};

const DEDUPE: BankEntry = {
  id: 'dedupe',
  keywords: ['dedupe', 'inflight', 'middleware', 'route', 'handler', 'concurrent', 'request', 'hook'],
  build: (context) => ({
    title: '\u8bf7\u6c42\u53bb\u91cd\u7a97\u53e3',
    description: `${context}\n\u5b9e\u73b0 dedupeCount(requests, windowMs)\uff1arequests \u4e3a\u6309\u65f6\u95f4\u5347\u5e8f\u7684 [key, timeMs] \u5217\u8868\u3002\u540c\u4e00 key \u5728\u8ddd\u4e0a\u6b21\u201c\u5b9e\u9645\u53d1\u8d77\u201d\u4e0d\u8db3 windowMs \u65f6\u89c6\u4e3a\u91cd\u590d\u8bf7\u6c42\u88ab\u5408\u5e76\u3002\u8fd4\u56de\u5b9e\u9645\u53d1\u8d77\u7684\u8bf7\u6c42\u603b\u6b21\u6570\u3002`,
    functionName: 'dedupeCount',
    starterCode:
      'function dedupeCount(requests, windowMs) {\n  let fetches = 0;\n  // TODO: \u8bb0\u5f55\u6bcf\u4e2a key \u4e0a\u6b21\u5b9e\u9645\u53d1\u8d77\u7684\u65f6\u95f4\n  return fetches;\n}',
    referenceSolution:
      'function dedupeCount(requests, windowMs) {\n  const last = new Map();\n  let n = 0;\n  for (const req of requests) {\n    const k = req[0], t = req[1];\n    if (!last.has(k) || t - last.get(k) >= windowMs) {\n      last.set(k, t);\n      n += 1;\n    }\n  }\n  return n;\n}',
    tests: [
      { name: '\u7a97\u53e3\u5185\u5408\u5e76', args: [[['a', 0], ['a', 50], ['a', 120], ['b', 10]], 100], expected: 3 },
      { name: '\u6b63\u597d\u7b49\u4e8e\u7a97\u53e3\u89c6\u4e3a\u65b0\u8bf7\u6c42', args: [[['a', 0], ['a', 100]], 100], expected: 2 },
      { name: '\u7a7a\u8f93\u5165', args: [[], 100], expected: 0 },
      { name: '\u591a key \u4e92\u4e0d\u5f71\u54cd', args: [[['x', 5], ['y', 5], ['x', 6], ['y', 7]], 10], expected: 2 },
    ],
    hint: '\u7528 Map \u8bb0\u5f55\u6bcf\u4e2a key \u6700\u8fd1\u4e00\u6b21\u5b9e\u9645\u53d1\u8d77\u7684\u65f6\u95f4\uff0c\u800c\u4e0d\u662f\u6700\u8fd1\u4e00\u6b21\u8bf7\u6c42\u7684\u65f6\u95f4\u3002',
    source: 'bank',
  }),
};

const BANK: BankEntry[] = [LRU_CACHE, STABLE_KEY, BACKOFF, DEDUPE];

export function pickBankChallenge(
  filePath: string,
  symbolName: string,
  intent: string,
): CodeChallenge {
  const haystack = `${filePath} ${symbolName} ${intent}`.toLowerCase();
  let best: BankEntry | undefined;
  let bestScore = 0;
  for (const entry of BANK) {
    const score = entry.keywords.reduce((sum, kw) => sum + (haystack.includes(kw) ? 1 : 0), 0);
    if (score > bestScore) {
      best = entry;
      bestScore = score;
    }
  }

  if (!best) {
    let hash = 0;
    for (const ch of symbolName) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
    best = BANK[hash % BANK.length] ?? LRU_CACHE;
  }

  return best.build(`\u7075\u611f\u6765\u81ea ${filePath} \u4e2d\u7684 ${symbolName}\uff1a\u628a\u5176\u4e2d\u4e00\u4e2a\u6838\u5fc3\u601d\u60f3\u62bd\u6210\u72ec\u7acb\u7684\u5c0f\u51fd\u6570\u6765\u7ec3\u624b\u3002`);
}

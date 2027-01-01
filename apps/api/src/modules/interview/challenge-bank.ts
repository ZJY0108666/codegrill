import type {
  ChallengeLanguage,
  CodeChallengeReviewResult,
  CodeReviewCheckItem,
  CodeReviewLineNote,
  CompanyStyle,
  InterviewTurnRecord,
  ReviewCodeChallenge,
  ReviewTaskType,
  SandboxCodeChallenge,
  SupportedLanguage,
} from '@codegrill/shared';

type NonJsLanguage = Exclude<ChallengeLanguage, 'javascript' | 'typescript'>;

interface BankEntry {
  id:
    | 'stable-key'
    | 'lru-cache'
    | 'backoff'
    | 'dedupe'
    | 'token-bucket'
    | 'circuit-breaker'
    | 'deep-merge'
    | 'concurrency-batch';
  keywords: string[];
  build: (context: string) => SandboxCodeChallenge;
}

const STABLE_KEY: BankEntry = {
  id: 'stable-key',
  keywords: ['key', 'serialize', 'hash', 'cache', 'store', 'memo', 'param'],
  build: (context) => ({
    mode: 'sandbox',
    language: 'javascript',
    title: '稳定缓存键序列化',
    description: `${context}\n实现 stableKey(value)：把任意 JSON 值序列化为字符串，要求对象键顺序不同但内容相同时结果一致（对象键按字典序排序，数组保持原顺序），返回格式与 JSON.stringify 一致但键有序。`,
    functionName: 'stableKey',
    starterCode:
      'function stableKey(value) {\n  // TODO: 对象键按字典序排序，递归处理数组与嵌套对象\n  return JSON.stringify(value);\n}',
    referenceSolution:
      "function stableKey(value) {\n  if (Array.isArray(value)) return '[' + value.map(stableKey).join(',') + ']';\n  if (value && typeof value === 'object') {\n    return '{' + Object.keys(value).sort().map(function (k) {\n      return JSON.stringify(k) + ':' + stableKey(value[k]);\n    }).join(',') + '}';\n  }\n  return JSON.stringify(value);\n}",
    tests: [
      {
        name: '对象键顺序无关',
        args: [['/api/user', { tab: 'a', id: 1 }]],
        expected: '["/api/user",{"id":1,"tab":"a"}]',
      },
      { name: '包含 null', args: [['k', null]], expected: '["k",null]' },
      {
        name: '嵌套对象与数组',
        args: [{ b: [1, { d: 2, c: 1 }], a: true }],
        expected: '{"a":true,"b":[1,{"c":1,"d":2}]}',
      },
      { name: '基础类型', args: ['plain'], expected: '"plain"' },
      { name: '空数组', args: [[]], expected: '[]' },
    ],
    hint: '先判断数组，再判断普通对象（注意 null），其余交给 JSON.stringify。',
    source: 'bank',
  }),
};

const LRU_CACHE: BankEntry = {
  id: 'lru-cache',
  keywords: ['cache', 'lru', 'evict', 'store', 'memo', 'capacity', 'ttl'],
  build: (context) => ({
    mode: 'sandbox',
    language: 'javascript',
    title: 'LRU 缓存模拟',
    description: `${context}\n实现 lruSimulate(capacity, ops)：ops 为 [['put', key, value] | ['get', key]] 序列。get 命中返回值并刷新使用时间，未命中返回 -1；put 超过容量时淘汰最久未使用的键。按顺序返回所有 get 的结果数组。`,
    functionName: 'lruSimulate',
    starterCode:
      'function lruSimulate(capacity, ops) {\n  const results = [];\n  // TODO: 用 Map 的插入顺序维护“最近使用”顺序\n  return results;\n}',
    referenceSolution:
      "function lruSimulate(capacity, ops) {\n  const cache = new Map();\n  const out = [];\n  for (const op of ops) {\n    const kind = op[0], k = op[1], v = op[2];\n    if (kind === 'get') {\n      if (!cache.has(k)) { out.push(-1); continue; }\n      const val = cache.get(k);\n      cache.delete(k);\n      cache.set(k, val);\n      out.push(val);\n    } else {\n      if (cache.has(k)) cache.delete(k);\n      cache.set(k, v);\n      if (cache.size > capacity) cache.delete(cache.keys().next().value);\n    }\n  }\n  return out;\n}",
    tests: [
      {
        name: '基础淘汰',
        args: [
          2,
          [
            ['put', 'a', 1],
            ['put', 'b', 2],
            ['get', 'a'],
            ['put', 'c', 3],
            ['get', 'b'],
            ['get', 'c'],
          ],
        ],
        expected: [1, -1, 3],
      },
      {
        name: '容量为 1',
        args: [
          1,
          [
            ['put', 'x', 1],
            ['put', 'y', 2],
            ['get', 'x'],
            ['get', 'y'],
          ],
        ],
        expected: [-1, 2],
      },
      {
        name: '覆盖已有键',
        args: [
          2,
          [
            ['put', 'a', 1],
            ['put', 'a', 9],
            ['get', 'a'],
          ],
        ],
        expected: [9],
      },
      {
        name: '更新会刷新最近使用',
        args: [
          2,
          [
            ['put', 'a', 1],
            ['put', 'b', 2],
            ['put', 'a', 3],
            ['put', 'c', 4],
            ['get', 'a'],
            ['get', 'b'],
          ],
        ],
        expected: [3, -1],
      },
    ],
    hint: 'Map 会记住插入顺序：访问时先 delete 再 set，最旧的键就是 keys().next().value。',
    source: 'bank',
  }),
};

const BACKOFF: BankEntry = {
  id: 'backoff',
  keywords: ['retry', 'error', 'timeout', 'fetch', 'request', 'fail', 'backoff', 'abort'],
  build: (context) => ({
    mode: 'sandbox',
    language: 'javascript',
    title: '指数退避重试间隔',
    description: `${context}\n实现 backoffDelays(attempts, baseMs, capMs, factor)：返回前 attempts 次重试的等待毫秒数组，第 i 次（从 0 开始）的等待为 min(capMs, baseMs * factor^i)。attempts 为 0 时返回空数组。`,
    functionName: 'backoffDelays',
    starterCode:
      'function backoffDelays(attempts, baseMs, capMs, factor) {\n  // TODO: 计算每次重试的等待时间，不超过 capMs\n  return [];\n}',
    referenceSolution:
      'function backoffDelays(attempts, baseMs, capMs, factor) {\n  const out = [];\n  for (let i = 0; i < attempts; i += 1) {\n    out.push(Math.min(capMs, baseMs * Math.pow(factor, i)));\n  }\n  return out;\n}',
    tests: [
      { name: '触顶截断', args: [5, 100, 1000, 2], expected: [100, 200, 400, 800, 1000] },
      { name: '因子为 3', args: [3, 50, 500, 3], expected: [50, 150, 450] },
      { name: '零次重试', args: [0, 100, 1000, 2], expected: [] },
      { name: '上限小于第二次', args: [4, 200, 300, 2], expected: [200, 300, 300, 300] },
    ],
    hint: 'Math.pow(factor, i) 再乘 baseMs，最后用 Math.min 限制上限。',
    source: 'bank',
  }),
};

const DEDUPE: BankEntry = {
  id: 'dedupe',
  keywords: ['dedupe', 'inflight', 'middleware', 'route', 'handler', 'concurrent', 'request', 'hook'],
  build: (context) => ({
    mode: 'sandbox',
    language: 'javascript',
    title: '请求去重窗口',
    description: `${context}\n实现 dedupeCount(requests, windowMs)：requests 为按时间升序的 [key, timeMs] 列表。同一 key 在距上次“实际发起”不足 windowMs 时视为重复请求被合并。返回实际发起的请求总次数。`,
    functionName: 'dedupeCount',
    starterCode:
      'function dedupeCount(requests, windowMs) {\n  let fetches = 0;\n  // TODO: 记录每个 key 上次实际发起的时间\n  return fetches;\n}',
    referenceSolution:
      'function dedupeCount(requests, windowMs) {\n  const last = new Map();\n  let n = 0;\n  for (const req of requests) {\n    const k = req[0], t = req[1];\n    if (!last.has(k) || t - last.get(k) >= windowMs) {\n      last.set(k, t);\n      n += 1;\n    }\n  }\n  return n;\n}',
    tests: [
      {
        name: '窗口内合并',
        args: [
          [
            ['a', 0],
            ['a', 50],
            ['a', 120],
            ['b', 10],
          ],
          100,
        ],
        expected: 3,
      },
      {
        name: '正好等于窗口视为新请求',
        args: [
          [
            ['a', 0],
            ['a', 100],
          ],
          100,
        ],
        expected: 2,
      },
      { name: '空输入', args: [[], 100], expected: 0 },
      {
        name: '多 key 互不影响',
        args: [
          [
            ['x', 5],
            ['y', 5],
            ['x', 6],
            ['y', 7],
          ],
          10,
        ],
        expected: 2,
      },
    ],
    hint: '用 Map 记录每个 key 最近一次实际发起的时间，而不是最近一次请求的时间。',
    source: 'bank',
  }),
};

const TOKEN_BUCKET: BankEntry = {
  id: 'token-bucket',
  keywords: ['rate', 'limit', 'throttle', 'bucket', 'quota', 'token', 'guard'],
  build: (context) => ({
    mode: 'sandbox',
    language: 'javascript',
    title: '令牌桶限流模拟',
    description: `${context}\n实现 tokenBucketSimulate(capacity, refillPerSec, events)：初始令牌数等于 capacity、起始时间为 0。events 为按时间升序的 [timeSec, cost] 数组，每次按经过时间补满（不超过 capacity），足够扣减返回 true，否则返回 false。`,
    functionName: 'tokenBucketSimulate',
    starterCode:
      'function tokenBucketSimulate(capacity, refillPerSec, events) {\n  let tokens = capacity;\n  let lastTime = 0;\n  // TODO: 按时间差补充令牌并判断是否放行\n  return [];\n}',
    referenceSolution:
      'function tokenBucketSimulate(capacity, refillPerSec, events) {\n  let tokens = capacity;\n  let lastTime = 0;\n  const out = [];\n  for (const ev of events) {\n    const t = ev[0], cost = ev[1];\n    const dt = Math.max(0, t - lastTime);\n    tokens = Math.min(capacity, tokens + dt * refillPerSec);\n    lastTime = t;\n    if (tokens >= cost) {\n      tokens -= cost;\n      out.push(true);\n    } else {\n      out.push(false);\n    }\n  }\n  return out;\n}',
    tests: [
      {
        name: '突发扣减与补充',
        args: [
          3,
          1,
          [
            [0, 2],
            [0, 2],
            [1, 2],
            [5, 3],
            [5, 1],
          ],
        ],
        expected: [true, false, true, true, false],
      },
      {
        name: '小数补充速率',
        args: [
          2,
          0.5,
          [
            [0, 2],
            [2, 1],
            [4, 2],
          ],
        ],
        expected: [true, true, false],
      },
      {
        name: '超出容量上限的请求',
        args: [
          2,
          10,
          [
            [0, 1],
            [10, 3],
          ],
        ],
        expected: [true, false],
      },
      { name: '空事件列表', args: [3, 1, []], expected: [] },
    ],
    hint: '每次事件先用 Math.max(0, t - lastTime) * refillPerSec 补充令牌并 clamp 到 capacity。',
    source: 'bank',
  }),
};

const CIRCUIT_BREAKER: BankEntry = {
  id: 'circuit-breaker',
  keywords: ['circuit', 'breaker', 'fallback', 'fault', 'prisma', 'db', 'recover', 'health'],
  build: (context) => ({
    mode: 'sandbox',
    language: 'javascript',
    title: '冷却自恢复熔断器状态机',
    description: `${context}\n实现 circuitBreakerSimulate(threshold, cooldownMs, events)：events 为 [timeMs, ok] 列表。连续失败达 threshold 进入熔断（openUntil = t + cooldownMs，返回 'open'）；熔断期内返回 'blocked'；到期后放行半开探活，成功恢复（'pass'），失败重新熔断（'open'）。`,
    functionName: 'circuitBreakerSimulate',
    starterCode:
      "function circuitBreakerSimulate(threshold, cooldownMs, events) {\n  let failures = 0;\n  let openUntil = -1;\n  // TODO: 实现 closed / open / half-open 状态流转\n  return [];\n}",
    referenceSolution:
      "function circuitBreakerSimulate(threshold, cooldownMs, events) {\n  let failures = 0;\n  let openUntil = -1;\n  const out = [];\n  for (const ev of events) {\n    const t = ev[0], ok = ev[1];\n    if (openUntil >= 0 && t < openUntil) {\n      out.push('blocked');\n      continue;\n    }\n    if (openUntil >= 0) {\n      if (ok) {\n        failures = 0;\n        openUntil = -1;\n        out.push('pass');\n      } else {\n        openUntil = t + cooldownMs;\n        out.push('open');\n      }\n      continue;\n    }\n    if (ok) {\n      failures = 0;\n      out.push('pass');\n    } else {\n      failures += 1;\n      if (failures >= threshold) {\n        openUntil = t + cooldownMs;\n        out.push('open');\n      } else {\n        out.push('fail');\n      }\n    }\n  }\n  return out;\n}",
    tests: [
      {
        name: '完整熔断-拦截-半开失败-恢复',
        args: [
          2,
          1000,
          [
            [0, false],
            [100, false],
            [500, true],
            [1100, false],
            [2200, true],
            [2300, true],
          ],
        ],
        expected: ['fail', 'open', 'blocked', 'open', 'pass', 'pass'],
      },
      {
        name: '成功会清零连续失败数',
        args: [
          2,
          500,
          [
            [0, false],
            [10, true],
            [20, false],
          ],
        ],
        expected: ['fail', 'pass', 'fail'],
      },
      {
        name: '阈值为 1 立即熔断',
        args: [
          1,
          100,
          [
            [0, false],
            [50, true],
            [100, true],
          ],
        ],
        expected: ['open', 'blocked', 'pass'],
      },
      { name: '空事件列表', args: [2, 100, []], expected: [] },
    ],
    hint: '优先判断 t < openUntil（拦截），其次处理半开探活（openUntil >= 0），最后处理正常闭合态。',
    source: 'bank',
  }),
};

const DEEP_MERGE: BankEntry = {
  id: 'deep-merge',
  keywords: ['merge', 'config', 'options', 'clone', 'prototype', 'state', 'object', 'patch'],
  build: (context) => ({
    mode: 'sandbox',
    language: 'javascript',
    title: '防原型污染的安全深合并',
    description: `${context}\n实现 safeMerge(target, source)：返回不修改入参的新对象。普通对象字段递归合并，数组与基础类型以 source 覆盖；必须忽略 __proto__、constructor、prototype 等危险键以防止原型链污染。`,
    functionName: 'safeMerge',
    starterCode:
      'function safeMerge(target, source) {\n  // TODO: 递归合并普通对象并过滤原型污染键\n  return Object.assign({}, target, source);\n}',
    referenceSolution:
      "function safeMerge(target, source) {\n  const banned = { __proto__: true, constructor: true, prototype: true };\n  const isPlain = function (v) { return Boolean(v) && typeof v === 'object' && !Array.isArray(v); };\n  const out = {};\n  const tKeys = Object.keys(target || {});\n  for (const k of tKeys) {\n    if (banned[k]) continue;\n    out[k] = isPlain(target[k]) ? safeMerge({}, target[k]) : target[k];\n  }\n  const sKeys = Object.keys(source || {});\n  for (const k of sKeys) {\n    if (banned[k]) continue;\n    out[k] = isPlain(out[k]) && isPlain(source[k]) ? safeMerge(out[k], source[k]) : (isPlain(source[k]) ? safeMerge({}, source[k]) : source[k]);\n  }\n  return out;\n}",
    tests: [
      {
        name: '嵌套配置递归合并',
        args: [
          { a: 1, cfg: { x: 1, y: 2 } },
          { cfg: { y: 9, z: 3 }, b: 4 },
        ],
        expected: { a: 1, b: 4, cfg: { x: 1, y: 9, z: 3 } },
      },
      {
        name: '过滤 constructor 与 prototype',
        args: [{ ok: true }, { constructor: 'bad', prototype: 'bad', safe: 1 }],
        expected: { ok: true, safe: 1 },
      },
      {
        name: '数组直接覆盖',
        args: [{ list: [1, 2] }, { list: [3] }],
        expected: { list: [3] },
      },
      {
        name: '嵌套 null 值保留',
        args: [{}, { a: { b: null } }],
        expected: { a: { b: null } },
      },
    ],
    hint: '使用 Object.keys 遍历自有键，显式跳过 __proto__/constructor/prototype，并在对象与数组间做区分。',
    source: 'bank',
  }),
};

const CONCURRENCY_BATCH: BankEntry = {
  id: 'concurrency-batch',
  keywords: ['worker', 'queue', 'pool', 'batch', 'schedule', 'parallel', 'job', 'task'],
  build: (context) => ({
    mode: 'sandbox',
    language: 'javascript',
    title: '并发 Worker 池完工时间估算',
    description: `${context}\n实现 minFinishTime(durations, workers)：按顺序把每个任务（耗时 durations[i]）分派给当前累计耗时最短的 worker，返回全部任务完成后的总耗时（durations 为空或 workers <= 0 返回 0）。`,
    functionName: 'minFinishTime',
    starterCode:
      'function minFinishTime(durations, workers) {\n  // TODO: 维护 workers 个槽位的累计耗时并贪心分派\n  return 0;\n}',
    referenceSolution:
      'function minFinishTime(durations, workers) {\n  if (!durations.length || workers <= 0) return 0;\n  const loads = new Array(Math.min(workers, durations.length)).fill(0);\n  for (const d of durations) {\n    let minIdx = 0;\n    for (let i = 1; i < loads.length; i += 1) {\n      if (loads[i] < loads[minIdx]) minIdx = i;\n    }\n    loads[minIdx] += d;\n  }\n  return Math.max.apply(null, loads);\n}',
    tests: [
      { name: '双 Worker 调度', args: [[4, 2, 5, 1], 2], expected: 7 },
      { name: '单 Worker 串行', args: [[3, 4, 5], 1], expected: 12 },
      { name: 'Worker 充足并行', args: [[3, 4, 5], 5], expected: 5 },
      { name: '空任务队列', args: [[], 3], expected: 0 },
    ],
    hint: '维护一个长度为 min(workers, durations.length) 的负载数组，每次挑最小槽位累加。',
    source: 'bank',
  }),
};

const BANK: BankEntry[] = [
  LRU_CACHE,
  STABLE_KEY,
  BACKOFF,
  DEDUPE,
  TOKEN_BUCKET,
  CIRCUIT_BREAKER,
  DEEP_MERGE,
  CONCURRENCY_BATCH,
];

export function resolveChallengeLanguage(
  indexedLanguage?: SupportedLanguage,
  filePath?: string,
): ChallengeLanguage {
  const lowerPath = (filePath ?? '').toLowerCase();
  if (
    lowerPath.endsWith('.ts') ||
    lowerPath.endsWith('.tsx') ||
    lowerPath.endsWith('.mts') ||
    lowerPath.endsWith('.cts')
  ) {
    return 'typescript';
  }
  if (
    lowerPath.endsWith('.js') ||
    lowerPath.endsWith('.jsx') ||
    lowerPath.endsWith('.mjs') ||
    lowerPath.endsWith('.cjs')
  ) {
    return 'javascript';
  }
  if (lowerPath.endsWith('.py') || lowerPath.endsWith('.pyi')) return 'python';
  if (lowerPath.endsWith('.go')) return 'go';
  if (lowerPath.endsWith('.java')) return 'java';
  if (lowerPath.endsWith('.rs')) return 'rust';

  if (indexedLanguage) {
    return indexedLanguage;
  }
  return 'other';
}

export function isJsSandboxLanguage(
  lang: ChallengeLanguage,
): lang is 'javascript' | 'typescript' {
  return lang === 'javascript' || lang === 'typescript';
}

export function pickBankChallenge(
  filePath: string,
  symbolName: string,
  intent: string,
  language: 'javascript' | 'typescript' = 'javascript',
): SandboxCodeChallenge {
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

  return {
    ...best.build(`灵感来自 ${filePath} 中的 ${symbolName}：把其中一个核心思想抽成独立的小函数来练手。`),
    mode: 'sandbox',
    language,
  };
}

function commentPrefixFor(language: NonJsLanguage): string {
  return language === 'python' ? '#' : '//';
}

function extractSourceWindow(turn: InterviewTurnRecord, maxLines = 32): string {
  const slice = turn.codeSlice;
  if (slice && slice.lines.length > 0) {
    const highlighted = slice.lines.filter(
      (l) => l.lineNumber >= slice.highlightStart && l.lineNumber <= slice.highlightEnd,
    );
    const chosen = highlighted.length > 0 ? highlighted : slice.lines;
    return chosen
      .slice(0, maxLines)
      .map((l) => l.content)
      .join('\n')
      .trim();
  }
  return (turn.codeSnippet || '')
    .split(/\r?\n/)
    .slice(0, maxLines)
    .join('\n')
    .trim();
}

function pickTaskType(intent: string): ReviewTaskType {
  if (/bug|缺陷|竞态|race|死锁|leak|崩溃|泄漏/i.test(intent)) return 'bug_fix';
  if (/重构|抽象|解耦|扩展|架构|performance|性能/i.test(intent)) return 'refactor';
  return 'edge_hardening';
}

const LANGUAGE_TEMPLATES: Record<
  NonJsLanguage,
  {
    displayName: string;
    checklist: string[];
    hint: string;
    todoComment: string;
    referenceSnippet: (symbolName: string, body: string) => string;
  }
> = {
  python: {
    displayName: 'Python',
    checklist: [
      '补齐 None / 空集合 / 非法入参前置校验，避免运行时 AttributeError 或 KeyError',
      '使用 try/except 精准捕获预期异常，避免裸 except 吞掉系统信号',
      '保持函数签名与返回值契约清晰，优先补全类型注解与早返回结构',
    ],
    hint: '优先在入口处做 `if value is None` / `isinstance` 守卫，并用具体异常类型配合上下文错误信息抛回。',
    todoComment: 'TODO: 补齐入参/None 校验、精准异常捕获与类型注解',
    referenceSnippet: (symbolName, body) =>
      [
        `# 参考加固方向（Python）：围绕 ${symbolName} 显式校验边界并精准捕获异常`,
        'from typing import Any',
        '',
        `def guard_${symbolName.replace(/[^A-Za-z0-9_]/g, '_')}(payload: Any) -> Any:`,
        '    if payload is None:',
        '        raise ValueError("payload must not be None")',
        '    try:',
        '        return payload',
        '    except (KeyError, TypeError, ValueError) as exc:',
        '        raise RuntimeError(f"failed processing payload: {exc}") from exc',
        '',
        '# --- 原始核心片段对照 ---',
        body,
      ].join('\n'),
  },
  go: {
    displayName: 'Go',
    checklist: [
      '显式校验 nil 指针、空切片或零值入参，并及时通过 early return 返回错误',
      '所有 error 必须处理并使用 fmt.Errorf("...: %w", err) 保留错误包装链',
      '涉及 I/O 或并发路径时尊重 context.Context 取消语义并使用 defer 释放资源',
    ],
    hint: '检查每处函数调用的 `err != nil`，对关键边界加上 `ctx.Err()` 与 `nil` 守卫，避免隐式 panic。',
    todoComment: 'TODO: 补齐 nil/边界校验、error 包装(%w)与 context 取消检查',
    referenceSnippet: (symbolName, body) =>
      [
        `// 参考加固方向（Go）：围绕 ${symbolName} 显式处理 nil、error 与 context 取消`,
        `// if ctx != nil && ctx.Err() != nil { return fmt.Errorf("${symbolName} canceled: %w", ctx.Err()) }`,
        '// if input == nil { return errors.New("input must not be nil") }',
        '// if err != nil { return fmt.Errorf("operation failed: %w", err) }',
        '// defer cleanup()',
        '',
        '// --- 原始核心片段对照 ---',
        body,
      ].join('\n'),
  },
  rust: {
    displayName: 'Rust',
    checklist: [
      '移除核心路径上的盲目 .unwrap() / .expect()，改为 Result/Option 与 ? 操作符传播错误',
      '使用 match / if let 穷举处理边界分支，避免潜在越界切片或 panic',
      '尽量使用借用 (&T / &str) 减少不必要克隆，确保错误类型携带清晰上下文',
    ],
    hint: '把 `.unwrap()` 替换为 `ok_or_else(...)` 或 `?`，并对集合索引使用 `.get(...)` 守卫。',
    todoComment: 'TODO: 移除盲目 unwrap，改为 Result/Option + ? 传播并完善边界 match',
    referenceSnippet: (symbolName, body) =>
      [
        `// 参考加固方向（Rust）：围绕 ${symbolName} 避免 panic 并传播结构化错误`,
        '// fn handle(input: Option<&str>) -> Result<&str, &\'static str> {',
        '//     let val = input.ok_or("missing input")?;',
        '//     if val.is_empty() { return Err("empty input"); }',
        '//     Ok(val)',
        '// }',
        '',
        '// --- 原始核心片段对照 ---',
        body,
      ].join('\n'),
  },
  java: {
    displayName: 'Java',
    checklist: [
      '使用 Objects.requireNonNull / 空集合校验守住方法入口，防止 NullPointerException',
      '精准捕获异常并保留原始 cause，避免吞掉异常或捕获宽泛 Exception',
      '对外部资源使用 try-with-resources，并确保集合/并发读写线程安全',
    ],
    hint: '优先校验 `Objects.requireNonNull`，使用 `Optional` 或显式边界检查取代隐式 null 传递。',
    todoComment: 'TODO: 补齐 Objects.requireNonNull、精准异常处理与 try-with-resources',
    referenceSnippet: (symbolName, body) =>
      [
        `// 参考加固方向（Java）：围绕 ${symbolName} 显式校验空值并保留异常链`,
        '// Objects.requireNonNull(input, "input must not be null");',
        '// try (var resource = openResource()) {',
        '//     return Optional.ofNullable(process(resource, input));',
        '// } catch (IllegalArgumentException ex) {',
        '//     throw new IllegalStateException("invalid input for ' + symbolName + '", ex);',
        '// }',
        '',
        '// --- 原始核心片段对照 ---',
        body,
      ].join('\n'),
  },
  other: {
    displayName: '源码',
    checklist: [
      '补齐空值、边界长度与非法状态的入口校验',
      '显式处理异常或错误返回值，避免静默失败',
      '简化过深嵌套并补充清晰的状态流转说明',
    ],
    hint: '从入口守卫、错误处理、资源清理与复杂度四个角度逐行加固当前代码。',
    todoComment: 'TODO: 补齐入口边界校验、异常处理与关键注释说明',
    referenceSnippet: (symbolName, body) =>
      [
        `// 参考加固方向：围绕 ${symbolName} 显式校验边界、处理错误并减少嵌套`,
        body,
      ].join('\n'),
  },
};

const LANGUAGE_TEMPLATES_EN: Record<
  NonJsLanguage,
  {
    displayName: string;
    checklist: string[];
    hint: string;
    todoComment: string;
    referenceSnippet: (symbolName: string, body: string) => string;
  }
> = {
  python: {
    displayName: 'Python',
    checklist: [
      'Add explicit None / empty-collection / invalid-input guards to prevent AttributeError or KeyError',
      'Catch specific exception types with try/except instead of bare except swallowing signals',
      'Keep signatures and return contracts explicit with type annotations and early returns',
    ],
    hint: 'Start with `if value is None` / `isinstance` guards and re-raise contextual errors using specific exception types.',
    todoComment: 'TODO: add input/None guards, specific exception handling, and type annotations',
    referenceSnippet: (symbolName, body) =>
      [
        `# Reference hardening (Python): guard boundaries and catch specific exceptions around ${symbolName}`,
        'from typing import Any',
        '',
        `def guard_${symbolName.replace(/[^A-Za-z0-9_]/g, '_')}(payload: Any) -> Any:`,
        '    if payload is None:',
        '        raise ValueError("payload must not be None")',
        '    try:',
        '        return payload',
        '    except (KeyError, TypeError, ValueError) as exc:',
        '        raise RuntimeError(f"failed processing payload: {exc}") from exc',
        '',
        '# --- Original snippet ---',
        body,
      ].join('\n'),
  },
  go: {
    displayName: 'Go',
    checklist: [
      'Explicitly validate nil pointers, empty slices, or zero values with early returns',
      'Handle every error and wrap with fmt.Errorf("...: %w", err) to preserve error chains',
      'Respect context.Context cancellation on I/O or concurrent paths and release resources with defer',
    ],
    hint: 'Check every `err != nil`, guard `ctx.Err()` and `nil`, and avoid panicking on recoverable paths.',
    todoComment: 'TODO: add nil/boundary checks, %w error wrapping, and context cancellation guards',
    referenceSnippet: (symbolName, body) =>
      [
        `// Reference hardening (Go): handle nil, error wrapping, and context cancellation around ${symbolName}`,
        `// if ctx != nil && ctx.Err() != nil { return fmt.Errorf("${symbolName} canceled: %w", ctx.Err()) }`,
        '// if input == nil { return errors.New("input must not be nil") }',
        '// if err != nil { return fmt.Errorf("operation failed: %w", err) }',
        '// defer cleanup()',
        '',
        '// --- Original snippet ---',
        body,
      ].join('\n'),
  },
  rust: {
    displayName: 'Rust',
    checklist: [
      'Replace blind .unwrap() / .expect() on core paths with Result/Option and ? propagation',
      'Handle boundary branches exhaustively with match / if let to avoid out-of-bounds panics',
      'Prefer borrowing (&T / &str) over unnecessary clones and preserve contextual error info',
    ],
    hint: 'Swap `.unwrap()` for `ok_or_else(...)` or `?`, and guard collection lookups with `.get(...)`.',
    todoComment: 'TODO: remove blind unwrap, propagate Result/Option with ?, and handle boundary branches',
    referenceSnippet: (symbolName, body) =>
      [
        `// Reference hardening (Rust): avoid panics and propagate structured errors around ${symbolName}`,
        "// fn handle(input: Option<&str>) -> Result<&str, &'static str> {",
        '//     let val = input.ok_or("missing input")?;',
        '//     if val.is_empty() { return Err("empty input"); }',
        '//     Ok(val)',
        '// }',
        '',
        '// --- Original snippet ---',
        body,
      ].join('\n'),
  },
  java: {
    displayName: 'Java',
    checklist: [
      'Guard method entries with Objects.requireNonNull and empty-collection checks',
      'Catch specific exceptions and preserve the original cause instead of swallowing errors',
      'Use try-with-resources for external handles and protect shared mutable state',
    ],
    hint: 'Validate inputs early with `Objects.requireNonNull` and prefer `Optional` or explicit checks over implicit nulls.',
    todoComment: 'TODO: add Objects.requireNonNull, specific exception handling, and try-with-resources',
    referenceSnippet: (symbolName, body) =>
      [
        `// Reference hardening (Java): validate nulls and preserve exception chains around ${symbolName}`,
        '// Objects.requireNonNull(input, "input must not be null");',
        '// try (var resource = openResource()) {',
        '//     return Optional.ofNullable(process(resource, input));',
        '// } catch (IllegalArgumentException ex) {',
        '//     throw new IllegalStateException("invalid input for ' + symbolName + '", ex);',
        '// }',
        '',
        '// --- Original snippet ---',
        body,
      ].join('\n'),
  },
  other: {
    displayName: 'Source',
    checklist: [
      'Add entry checks for null values, empty bounds, and invalid states',
      'Handle errors explicitly instead of failing silently',
      'Reduce deep nesting and clarify state-transition invariants',
    ],
    hint: 'Harden this snippet across four angles: entry guards, error propagation, cleanup, and complexity.',
    todoComment: 'TODO: add entry boundary checks, error handling, and concise invariant comments',
    referenceSnippet: (symbolName, body) =>
      [
        `// Reference hardening: validate boundaries, handle errors, and flatten nesting around ${symbolName}`,
        body,
      ].join('\n'),
  },
};

export function buildNativeReviewChallenge(
  language: NonJsLanguage,
  turn: InterviewTurnRecord,
  companyStyle?: CompanyStyle,
): ReviewCodeChallenge {
  const isEn = companyStyle === 'faang_en';
  const tpl = isEn ? LANGUAGE_TEMPLATES_EN[language] : LANGUAGE_TEMPLATES[language];
  const prefix = commentPrefixFor(language);
  const taskType = pickTaskType(turn.intent);
  const sourceWindow = extractSourceWindow(turn, 32) || `${prefix} ${turn.evidence.filePath} :: ${turn.evidence.symbolName}`;
  const taskLabel = isEn
    ? taskType === 'bug_fix'
      ? 'Bug Fix'
      : taskType === 'refactor'
        ? 'Refactor'
        : 'Edge Hardening'
    : taskType === 'bug_fix'
      ? 'Bug 修复'
      : taskType === 'refactor'
        ? '核心重构'
        : '边界加固';

  const starterCode = [
    isEn
      ? `${prefix} ${tpl.displayName} Practice (${taskLabel}): ${turn.evidence.filePath} :: ${turn.evidence.symbolName}`
      : `${prefix} ${tpl.displayName} 实战（${taskLabel}）：${turn.evidence.filePath} :: ${turn.evidence.symbolName}`,
    `${prefix} ${tpl.todoComment}`,
    sourceWindow,
  ]
    .join('\n')
    .slice(0, 3_900);

  const focusText =
    isEn && /[\u4e00-\u9fa5]/.test(turn.intent)
      ? 'boundary handling and resilience'
      : turn.intent;

  return {
    mode: 'review',
    language,
    taskType,
    filePath: turn.evidence.filePath,
    symbolName: turn.evidence.symbolName,
    title: (isEn
      ? `${tpl.displayName} ${taskLabel}: ${turn.evidence.symbolName}`
      : `${tpl.displayName} ${taskLabel}：${turn.evidence.symbolName}`
    ).slice(0, 80),
    description: isEn
      ? `Based on ${turn.evidence.filePath} ([L${turn.evidence.startLine}-L${turn.evidence.endLine}]), complete a ${tpl.displayName} ${taskLabel.toLowerCase()} exercise focused on "${focusText}". Reviewed statically by AI without executing repository code.`
      : `基于当前真实源码 ${turn.evidence.filePath}（[L${turn.evidence.startLine}-L${turn.evidence.endLine}]），围绕「${turn.intent}」完成 ${tpl.displayName} 代码${taskLabel}。全程纯静态 AI 逐行 Review，不执行外部仓库代码。`,
    starterCode,
    referenceSolution: tpl.referenceSnippet(turn.evidence.symbolName, sourceWindow).slice(0, 3_900),
    checklist: tpl.checklist,
    hint: tpl.hint,
    source: 'bank',
  };
}

function stripCommentLines(code: string, language: NonJsLanguage): string {
  const prefix = commentPrefixFor(language);
  return code
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith(prefix))
    .join('\n');
}

function edgePatternFor(language: NonJsLanguage): RegExp {
  switch (language) {
    case 'python':
      return /\bis\s+None\b|\bis\s+not\s+None\b|\bisinstance\s*\(|\braise\b|\btry\s*:|\bexcept\b|\btimeout\b|\bnot\s+\w+/i;
    case 'go':
      return /err\s*!=\s*nil|==\s*nil|!=\s*nil|\bctx\b|context\.|\blen\s*\(|\bdefer\b|\berrors\.|\bfmt\.Errorf/i;
    case 'rust':
      return /\bResult\b|\bOption\b|\bErr\s*\(|\bmatch\b|\bif\s+let\b|\bok_or\b|\bmap_err\b|\?\s*[;,)}\n]/i;
    case 'java':
      return /requireNonNull|==\s*null|!=\s*null|isEmpty\s*\(|\bthrow\b|\btry\s*\(?|\bcatch\b|\bOptional\b/i;
    default:
      return /\bif\b|\bnull\b|\bnone\b|\bnil\b|\berror\b|\btry\b|\bcatch\b|\bthrow\b|\breturn\b/i;
  }
}

function idiomPatternFor(
  language: NonJsLanguage,
  isEn = false,
): {
  positive: RegExp;
  anti?: RegExp;
  antiNote?: string;
} {
  switch (language) {
    case 'python':
      return {
        positive: /->\s*[A-Za-z_]|:\s*(?:str|int|float|bool|Any|None|dict|list|Optional)|\bwith\s+|\bfrom\s+\w+\s+import\b|\breturn\b/i,
        anti: /\bexcept\s*:/,
        antiNote: isEn
          ? 'Avoid bare except:; catch specific expected exception types explicitly.'
          : '避免裸 except:，建议显式指定预期异常类型。',
      };
    case 'go':
      return {
        positive: /%w|\bdefer\b|\bcontext\.|\breturn\b.*err/i,
        anti: /\bpanic\s*\(/,
        antiNote: isEn
          ? 'Avoid panic() on request/business paths; return wrapped errors instead.'
          : '业务路径尽量避免 panic()，优先通过 error 返回值向上传播。',
      };
    case 'rust':
      return {
        positive: /\bok_or|\bmap_err|\bmatch\b|\bif\s+let\b|\?/,
        anti: /\.unwrap\s*\(/,
        antiNote: isEn
          ? 'Avoid .unwrap() on core paths; prefer ?, match, or ok_or_else.'
          : '核心路径存在 .unwrap()，建议改为 ? 或 match / ok_or_else 处理错误。',
      };
    case 'java':
      return {
        positive: /try\s*\(|\bOptional\b|\bfinal\b|Objects\.requireNonNull/,
        anti: /catch\s*\(\s*Exception\s+\w+\s*\)\s*\{\s*\}/,
        antiNote: isEn
          ? 'Avoid empty catch(Exception) blocks; log context or rethrow with cause.'
          : '避免空 catch(Exception) 吞掉异常，至少记录上下文或重新包装抛出。',
      };
    default:
      return {
        positive: /\breturn\b|\bfunction\b|\bdef\b|\bfn\b|\bfunc\b/,
      };
  }
}

export function buildHeuristicCodeReview(
  challenge: ReviewCodeChallenge,
  submittedCode: string,
  companyStyle?: CompanyStyle,
): CodeChallengeReviewResult {
  const isEn = companyStyle === 'faang_en';
  const langName = (isEn ? LANGUAGE_TEMPLATES_EN : LANGUAGE_TEMPLATES)[challenge.language]
    .displayName;
  const starterClean = stripCommentLines(challenge.starterCode, challenge.language);
  const submittedClean = stripCommentLines(submittedCode, challenge.language);
  const hasSubstantiveEdit = submittedClean !== starterClean && submittedClean.length >= 10;

  const lines = submittedCode.split(/\r?\n/);
  const todoLineIdx = lines.findIndex((line) => /\bTODO\b/i.test(line));
  const hasRemainingTodo = todoLineIdx !== -1;

  const edgePassed = edgePatternFor(challenge.language).test(submittedClean);
  const idiomCfg = idiomPatternFor(challenge.language, isEn);
  const hasAntiPattern = Boolean(idiomCfg.anti && idiomCfg.anti.test(submittedClean));
  const idiomaticPassed = hasSubstantiveEdit && idiomCfg.positive.test(submittedClean) && !hasAntiPattern;
  const correctnessPassed = hasSubstantiveEdit && !hasRemainingTodo;

  const lineNotes: CodeReviewLineNote[] = [];
  if (hasRemainingTodo) {
    lineNotes.push({
      line: todoLineIdx + 1,
      severity: 'issue',
      comment: isEn
        ? 'TODO placeholder comment remains; replace it with real logic or remove once done.'
        : '此处仍保留 TODO 占位注释，请替换为具体实现或清理已完成标记。',
    });
  }
  if (hasAntiPattern && idiomCfg.anti && idiomCfg.antiNote) {
    const antiIdx = lines.findIndex((line) => idiomCfg.anti!.test(line));
    lineNotes.push({
      ...(antiIdx !== -1 ? { line: antiIdx + 1 } : {}),
      severity: 'issue',
      comment: idiomCfg.antiNote,
    });
  }
  if (edgePassed && hasSubstantiveEdit) {
    const edgeIdx = lines.findIndex((line) => edgePatternFor(challenge.language).test(line));
    if (edgeIdx !== -1) {
      lineNotes.push({
        line: edgeIdx + 1,
        severity: 'praise',
        comment: isEn
          ? 'Explicit boundary/error guard detected here—good defensive engineering habit.'
          : '此处体现了明确的边界/错误处理意识，符合工程健壮性要求。',
      });
    }
  }
  if (!hasSubstantiveEdit) {
    lineNotes.push({
      severity: 'suggestion',
      comment: isEn
        ? 'No substantive non-comment code change detected yet; start with one concrete hardening item from the checklist.'
        : '尚未检测到对非注释核心代码的实质修改，建议先针对 checklist 完成一处具体加固。',
    });
  }

  const checks: CodeReviewCheckItem[] = [
    {
      dimension: 'correctness',
      label: isEn ? 'Correctness' : '正确性',
      passed: correctnessPassed,
      detail: isEn
        ? correctnessPassed
          ? 'Substantive edits made against the real snippet with TODO markers cleared.'
          : hasRemainingTodo
            ? 'Unresolved TODO marker remains; implement the missing behavior.'
            : 'Code closely matches the starter template without substantive edits yet.'
        : correctnessPassed
          ? '已基于真实源码完成实质改动并清理 TODO 占位，逻辑主体完整。'
          : hasRemainingTodo
            ? '仍保留未处理的 TODO 标记，请补全具体实现逻辑。'
            : '代码与初始模板基本一致，尚未完成实质修改。',
    },
    {
      dimension: 'edge_cases',
      label: isEn ? 'Edge Cases' : '边界处理',
      passed: edgePassed,
      detail: isEn
        ? edgePassed
          ? `Detected standard ${langName} null/error/boundary guard clauses.`
          : `No clear ${langName} null, error-return, or exception boundary guards detected.`
        : edgePassed
          ? `已包含 ${langName} 常见的空值/错误/边界守卫分支。`
          : `未检测到明显的 ${langName} 空值、错误返回或异常边界校验。`,
    },
    {
      dimension: 'idiomatic_perf',
      label: isEn ? 'Idioms & Perf' : '惯用法与性能',
      passed: idiomaticPassed,
      detail: hasAntiPattern && idiomCfg.antiNote
        ? idiomCfg.antiNote
        : isEn
          ? idiomaticPassed
            ? `Follows common ${langName} idioms with clear control flow.`
            : `Consider adding idiomatic ${langName} constructs (type hints, explicit error chains, or resource cleanup).`
          : idiomaticPassed
            ? `代码符合 ${langName} 常见惯用法，结构清晰。`
            : `建议补充 ${langName} 惯用表达（如类型约束、显式错误链或资源释放）。`,
    },
  ];

  const passedCount = checks.filter((c) => c.passed).length;
  const verdict = passedCount === 3 ? 'pass' : passedCount === 2 ? 'partial' : 'needs_work';
  const score =
    passedCount === 3
      ? Math.min(92, 82 + Math.min(10, Math.floor(submittedClean.length / 80)))
      : passedCount === 2
        ? 68
        : hasSubstantiveEdit
          ? 45
          : 25;

  const improvements: string[] = [];
  if (!correctnessPassed) {
    improvements.push(
      isEn
        ? 'Resolve every TODO marker with explicit input/output and error paths.'
        : '完成所有 TODO 项并确保核心逻辑有明确的输入/输出与错误返回。',
    );
  }
  if (!edgePassed) {
    improvements.push(
      isEn
        ? `Address checklist item: ${challenge.checklist[0] ?? 'entry boundary and exception guards'}.`
        : `对照验收清单补齐 ${challenge.checklist[0] ?? '入口边界与异常处理'}。`,
    );
  }
  if (!idiomaticPassed) {
    improvements.push(
      hasAntiPattern && idiomCfg.antiNote
        ? idiomCfg.antiNote
        : isEn
          ? `Strengthen ${langName} idioms with clearer observability or testability seams.`
          : `优化 ${langName} 惯用法，补充可观测或可测试边界。`,
    );
  }
  if (improvements.length === 0) {
    improvements.push(
      isEn
        ? 'Add unit tests covering extreme inputs, cancellation/timeouts, and concurrent races.'
        : '可进一步补充针对极端输入、超时取消与并发竞态的单元测试用例。',
    );
  }

  const summary = isEn
    ? verdict === 'pass'
      ? `Pass (${passedCount}/3 checks): solid boundary hardening around ${challenge.symbolName}; ready to cite in your answer.`
      : verdict === 'partial'
        ? `Partial (${passedCount}/3 checks): right direction—close the remaining check to reach a top score.`
        : `Needs work (${passedCount}/3 checks): complete the core edit and boundary guards, then resubmit for review.`
    : verdict === 'pass'
      ? `整体通过（${passedCount}/3 项达标）：已完成针对 ${challenge.symbolName} 的关键边界加固，可直接带入本轮作答。`
      : verdict === 'partial'
        ? `部分通过（${passedCount}/3 项达标）：主方向正确，补齐剩余检查项即可达到高分标准。`
        : `需修改（${passedCount}/3 项达标）：请对照检查项补齐边界校验与核心改动后重新提交评审。`;

  return {
    verdict,
    score,
    summary,
    checks,
    lineNotes,
    improvements: improvements.slice(0, 4),
    source: 'heuristic',
  };
}

export interface AnswerSignals {
  hasCodeRef: boolean;
  hasEdgeCase: boolean;
  hasTradeoffMetric: boolean;
}

export interface StructuredAnswerFields {
  core: string;
  edge: string;
  tradeoff: string;
}

const EDGE_KEYWORDS = [
  '边界',
  '异常',
  '超时',
  '重试',
  '降级',
  '并发',
  '竞态',
  '锁',
  '空值',
  '校验',
  '回退',
  'error',
  'catch',
  'timeout',
  'retry',
  'fallback',
  'mutex',
  'null',
  'race',
];

const TRADEOFF_METRIC_KEYWORDS = [
  '取舍',
  '权衡',
  '对比',
  '方案',
  '复杂度',
  'o(',
  '命中率',
  'p95',
  'p99',
  'qps',
  '延迟',
  '耗时',
  '内存',
  '开销',
  '成本',
  'tradeoff',
  'trade-off',
  'trade off',
  'cache',
  'lru',
  'ttl',
  '%',
];

export function analyzeAnswerSignals(text: string, symbolName: string): AnswerSignals {
  const lower = text.toLowerCase();
  const baseSymbol = (symbolName.split('.').pop() ?? symbolName).toLowerCase();
  const hasLineRef = /(?:\[L\d+\]|\bL\d{1,5}\b)/i.test(text);
  const hasSymbol = baseSymbol.length >= 2 && lower.includes(baseSymbol);

  return {
    hasCodeRef: hasLineRef || hasSymbol,
    hasEdgeCase: EDGE_KEYWORDS.some((kw) => lower.includes(kw)),
    hasTradeoffMetric: TRADEOFF_METRIC_KEYWORDS.some((kw) => lower.includes(kw)),
  };
}

export function composeRawStructuredAnswer(
  fields: StructuredAnswerFields,
  codePatch?: string,
): string {
  const parts: string[] = [];
  if (fields.core.trim()) {
    parts.push(`【核心实现】${fields.core.trim()}`);
  }
  if (fields.edge.trim()) {
    parts.push(`【边界与并发】${fields.edge.trim()}`);
  }
  if (fields.tradeoff.trim()) {
    parts.push(`【取舍与量化】${fields.tradeoff.trim()}`);
  }
  const patch = (codePatch ?? '').trim();
  if (patch) {
    parts.push(`【改写代码】\n\`\`\`\n${patch}\n\`\`\``);
  }
  return parts.join('\n\n');
}

export function appendRawCodePatch(baseAnswer: string, codePatch?: string): string {
  const base = baseAnswer.trim();
  const patch = (codePatch ?? '').trim();
  if (!patch) return base;
  if (!base) return `【改写代码】\n\`\`\`\n${patch}\n\`\`\``;
  return `${base}\n\n【改写代码】\n\`\`\`\n${patch}\n\`\`\``;
}

export function composeStructuredAnswer(
  fields: StructuredAnswerFields,
  codePatch?: string,
): string {
  return composeRawStructuredAnswer(fields, codePatch).slice(0, 4_000);
}

export function appendCodePatch(baseAnswer: string, codePatch?: string): string {
  return appendRawCodePatch(baseAnswer, codePatch).slice(0, 4_000);
}

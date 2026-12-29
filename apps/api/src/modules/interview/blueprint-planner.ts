import type {
  BlueprintRoundKind,
  CompanyStyle,
  HotspotItem,
  HotspotStackId,
  IndexedFile,
  InterviewBlueprintDimension,
  InterviewBlueprintItem,
  InterviewSessionState,
  RepoAnalysisResult,
  Seniority,
  TargetRole,
} from '@codegrill/shared';

export interface BuildBlueprintOptions {
  matchedHotspots?: HotspotItem[];
  companyStyle?: CompanyStyle;
  seniority?: Seniority;
}

const DIMENSION_TEMPLATES: Record<
  InterviewBlueprintDimension,
  { label: string; focusPrompt: string }
> = {
  core_flow: {
    label: '主链路原理',
    focusPrompt: '聚焦核心入口与状态流转，让候选人结合真实源码讲清关键执行步骤。',
  },
  edge_and_fault: {
    label: '边界与容错',
    focusPrompt: '重点拷打异常分支、空值校验、超时重试与依赖失败降级策略。',
  },
  concurrency_perf: {
    label: '并发与性能',
    focusPrompt: '重点追问竞态条件、锁/去重机制、内存开销与百倍数据量下的复杂度。',
  },
  architecture: {
    label: '架构权衡',
    focusPrompt: '追问模块职责边界、依赖扇入枢纽设计及放弃备选方案的代价。',
  },
  jd_deep_dive: {
    label: 'JD 专项',
    focusPrompt: '紧扣目标岗位 JD 核心职责，检验源码实现与岗位要求之间的匹配深度。',
  },
  testing_evolution: {
    label: '可测与演进',
    focusPrompt: '考察如何为该段真实代码补齐离线单测、解耦外部依赖及平滑重构。',
  },
};

const DIMENSION_TEMPLATES_EN: Record<
  InterviewBlueprintDimension,
  { label: string; focusPrompt: string }
> = {
  core_flow: {
    label: 'Core Execution Flow',
    focusPrompt:
      'Clarify the primary entry point and state transitions based on the real source code before diving deeper.',
  },
  edge_and_fault: {
    label: 'Edge Cases & Resilience',
    focusPrompt:
      'Probe exception paths, input validation, timeouts, retries, and graceful degradation trade-offs.',
  },
  concurrency_perf: {
    label: 'Concurrency & Performance',
    focusPrompt:
      'Examine race conditions, locking/deduplication, memory footprint, and algorithmic complexity at 100x scale.',
  },
  architecture: {
    label: 'Architecture Trade-offs',
    focusPrompt:
      'Challenge module boundaries, high fan-in dependencies, and why alternative designs were rejected.',
  },
  jd_deep_dive: {
    label: 'Role & JD Deep Dive',
    focusPrompt:
      'Align probing directly with the target role responsibilities and verify hands-on depth in the codebase.',
  },
  testing_evolution: {
    label: 'Testability & Evolution',
    focusPrompt:
      'Explore how to isolate external dependencies, write deterministic offline tests, and evolve safely.',
  },
};

const HOTSPOT_STACK_SIGNALS: Record<
  HotspotStackId,
  { languages: string[]; pathTokens: string[] }
> = {
  react_nextjs: {
    languages: ['typescript', 'javascript', 'tsx', 'jsx'],
    pathTokens: ['react', 'next', 'page', 'layout', 'hook', 'component', 'client', 'ui', 'app/'],
  },
  ts_node_nestjs: {
    languages: ['typescript', 'javascript'],
    pathTokens: ['service', 'controller', 'module', 'middleware', 'worker', 'queue', 'stream', 'node'],
  },
  redis: {
    languages: ['typescript', 'javascript', 'go', 'python', 'java', 'rust'],
    pathTokens: ['redis', 'cache', 'limiter', 'rate', 'lock', 'ttl', 'session', 'queue'],
  },
  sql_prisma: {
    languages: ['typescript', 'javascript', 'go', 'python', 'java', 'rust'],
    pathTokens: ['prisma', 'sql', 'db', 'repo', 'repository', 'store', 'model', 'schema', 'tx', 'query'],
  },
  go_gin: {
    languages: ['go'],
    pathTokens: ['gin', 'router', 'handler', 'middleware', 'context', 'worker', 'server', '.go'],
  },
  python_fastapi: {
    languages: ['python'],
    pathTokens: ['fastapi', 'flask', 'async', 'route', 'dep', 'worker', 'app', 'client', '.py'],
  },
  rust_tokio: {
    languages: ['rust'],
    pathTokens: ['tokio', 'async', 'task', 'error', 'lib', 'main', 'state', 'actor', '.rs'],
  },
  java_spring: {
    languages: ['java', 'kotlin'],
    pathTokens: ['spring', 'controller', 'service', 'repo', 'filter', 'aspect', 'config', '.java'],
  },
  http_sse_security: {
    languages: ['typescript', 'javascript', 'go', 'python', 'java', 'rust'],
    pathTokens: ['sse', 'stream', 'http', 'auth', 'token', 'guard', 'filter', 'security', 'cors', 'redact', 'url'],
  },
};

function dimensionSequenceForTurns(maxTurns: number): InterviewBlueprintDimension[] {
  if (maxTurns <= 4) {
    return ['core_flow', 'edge_and_fault', 'concurrency_perf', 'architecture'];
  }
  if (maxTurns <= 6) {
    return [
      'core_flow',
      'edge_and_fault',
      'concurrency_perf',
      'architecture',
      'jd_deep_dive',
      'testing_evolution',
    ];
  }
  return [
    'core_flow',
    'edge_and_fault',
    'concurrency_perf',
    'architecture',
    'jd_deep_dive',
    'edge_and_fault',
    'concurrency_perf',
    'testing_evolution',
  ];
}

function resolveRoundKind(idx: number, total: number): BlueprintRoundKind {
  if (total >= 4) {
    if (idx === total - 2) return 'stress_test';
    if (idx === total - 1) return 'retrospective';
    return 'standard';
  }
  if (total >= 2 && idx === total - 1) {
    return 'retrospective';
  }
  return 'standard';
}

function scoreHotspotForTurn(
  hotspot: HotspotItem,
  chosenFile: IndexedFile | undefined,
  dimension: InterviewBlueprintDimension,
  roundKind: BlueprintRoundKind,
  seniority: Seniority,
): number {
  let score = 0;
  const signals = HOTSPOT_STACK_SIGNALS[hotspot.stack];
  const filePathLower = chosenFile?.path.toLowerCase() ?? '';
  const langLower = chosenFile?.language.toLowerCase() ?? '';
  const symbolText = chosenFile?.symbols.map((s) => s.name.toLowerCase()).join(' ') ?? '';

  if (signals) {
    if (signals.languages.includes(langLower)) {
      score += 12;
    }
    for (const token of signals.pathTokens) {
      if (filePathLower.includes(token) || symbolText.includes(token)) {
        score += 10;
        break;
      }
    }
  }

  if (roundKind === 'stress_test') {
    if (
      hotspot.stack === 'redis' ||
      hotspot.stack === 'sql_prisma' ||
      hotspot.stack === 'go_gin' ||
      hotspot.stack === 'rust_tokio' ||
      hotspot.stack === 'ts_node_nestjs'
    ) {
      score += 8;
    }
  } else if (roundKind === 'retrospective') {
    if (hotspot.stack === 'http_sse_security' || hotspot.seniority === 'senior') {
      score += 6;
    }
  } else if (dimension === 'concurrency_perf' && (hotspot.stack === 'redis' || hotspot.stack === 'go_gin' || hotspot.stack === 'rust_tokio')) {
    score += 7;
  } else if (dimension === 'edge_and_fault' && (hotspot.stack === 'http_sse_security' || hotspot.stack === 'sql_prisma')) {
    score += 7;
  }

  if (hotspot.seniority === seniority) {
    score += 5;
  }

  return score;
}

export function buildInterviewBlueprint(
  analysis: RepoAnalysisResult,
  maxTurns: number,
  targetRole: TargetRole,
  jdText: string,
  options?: BuildBlueprintOptions,
): InterviewBlueprintItem[] {
  const sequence = dimensionSequenceForTurns(maxTurns);
  const usedFiles = new Set<string>();
  const usedHotspotIds = new Set<string>();
  const hotspots = options?.matchedHotspots ?? [];
  const isEn = options?.companyStyle === 'faang_en';
  const seniority = options?.seniority ?? 'junior';
  const jdSnippet = jdText.trim().slice(0, 80);

  return sequence.map((dimension, idx) => {
    const roundKind = resolveRoundKind(idx, sequence.length);
    const meta = isEn ? DIMENSION_TEMPLATES_EN[dimension] : DIMENSION_TEMPLATES[dimension];
    const rankedFiles = [...analysis.indexedFiles].sort((a, b) => {
      const aUsed = usedFiles.has(a.path) ? -100 : 0;
      const bUsed = usedFiles.has(b.path) ? -100 : 0;
      const aHot = a.symbols.reduce((m, s) => Math.max(m, s.riskScore ?? 0), 0);
      const bHot = b.symbols.reduce((m, s) => Math.max(m, s.riskScore ?? 0), 0);
      const aTag =
        (dimension === 'concurrency_perf' || roundKind === 'stress_test') &&
        a.symbols.some((s) => s.riskTags?.includes('async/concurrency') || s.riskTags?.includes('locking'))
          ? 8
          : dimension === 'edge_and_fault' && a.symbols.some((s) => s.riskTags?.includes('error-handling'))
            ? 8
            : 0;
      const bTag =
        (dimension === 'concurrency_perf' || roundKind === 'stress_test') &&
        b.symbols.some((s) => s.riskTags?.includes('async/concurrency') || s.riskTags?.includes('locking'))
          ? 8
          : dimension === 'edge_and_fault' && b.symbols.some((s) => s.riskTags?.includes('error-handling'))
            ? 8
            : 0;
      return bUsed + b.score + bHot * 0.4 + bTag - (aUsed + a.score + aHot * 0.4 + aTag);
    });

    const chosenFile = rankedFiles[0];
    if (chosenFile) usedFiles.add(chosenFile.path);
    const chosenSymbol = chosenFile
      ? [...chosenFile.symbols].sort((a, b) => (b.riskScore ?? 0) - (a.riskScore ?? 0))[0]
      : undefined;

    let pickedHotspot: HotspotItem | undefined;
    if (hotspots.length > 0) {
      const available = hotspots.filter((h) => !usedHotspotIds.has(h.id));
      if (available.length > 0) {
        const rankedHotspots = available
          .map((h, hIdx) => ({
            hotspot: h,
            score: scoreHotspotForTurn(h, chosenFile, dimension, roundKind, seniority),
            hIdx,
          }))
          .sort((a, b) => {
            if (b.score !== a.score) return b.score - a.score;
            return a.hIdx - b.hIdx;
          });
        pickedHotspot = rankedHotspots[0]?.hotspot;
        if (pickedHotspot) {
          usedHotspotIds.add(pickedHotspot.id);
        }
      }
    }

    let label = meta.label;
    let focusPrompt = meta.focusPrompt;

    if (roundKind === 'stress_test') {
      label = isEn ? '10x Load & Failure Stress Test' : '极端故障 · 10 倍流量推演';
      focusPrompt = isEn
        ? 'Put the core module discussed earlier under a 10x traffic spike or cascading upstream timeout. Clarify bottlenecks, backpressure, circuit-breaker/load-shedding trade-offs, and measurable recovery SLOs.'
        : '围绕候选人刚讲过的核心模块施压：推演 10 倍流量突增或上游依赖雪崩超时时的最先故障点、限流熔断降级取舍与可量化恢复指标（SLO/P95）。';
    } else if (roundKind === 'retrospective') {
      label = isEn ? 'Pitfalls & Architecture Refactoring' : '踩坑复盘与架构演进';
      focusPrompt = isEn
        ? 'Probe real production pitfalls, technical debt, testability gaps, and how the candidate would refactor this module incrementally with explicit trade-offs and offline tests.'
        : '引导复盘真实踩坑与最棘手的技术债，追问如果重新设计会怎么拆分边界、补齐可测性并给出渐进式重构与回滚方案。';
    } else if (dimension === 'jd_deep_dive') {
      focusPrompt = isEn
        ? `${meta.focusPrompt} (Role: ${targetRole}, focus keywords from target JD)`
        : `${meta.focusPrompt}（方向：${targetRole}，JD 线索：${jdSnippet}）`;
    }

    if (pickedHotspot) {
      focusPrompt = isEn
        ? `${focusPrompt} [Hotspot stack: ${pickedHotspot.stack}]`
        : `${focusPrompt}（绑定高频考点：${pickedHotspot.title}）`;
    }

    return {
      turnIndex: idx + 1,
      dimension,
      label,
      focusPrompt,
      roundKind,
      ...(pickedHotspot ? { hotspotId: pickedHotspot.id } : {}),
      ...(chosenFile ? { targetFilePath: chosenFile.path } : {}),
      ...(chosenSymbol ? { targetSymbolName: chosenSymbol.name } : {}),
    };
  });
}

export function computeDifficultyDirective(session: InterviewSessionState): string {
  const isEn = session.companyStyle === 'faang_en';
  const evaluated = session.turns.filter((t) => t.evaluation);

  if (evaluated.length === 0) {
    return isEn
      ? 'Difficulty baseline (opening calibration): establish clarity on the core execution path grounded in real source lines.'
      : '难度基线（开场校准）：先以清晰的主链路问题建立基线，确保切入真实源码。';
  }

  const avgDepth =
    evaluated.reduce((sum, t) => sum + (t.evaluation?.depthScore ?? 3), 0) / evaluated.length;
  const rubricScores = evaluated
    .map((t) => t.evaluation?.rubric?.totalScore)
    .filter((n): n is number => typeof n === 'number');
  const avgRubric =
    rubricScores.length > 0
      ? rubricScores.reduce((sum, n) => sum + n, 0) / rubricScores.length
      : avgDepth * 20;

  if (avgRubric >= 78 || avgDepth >= 4) {
    return isEn
      ? `Adaptive difficulty (level up · recent avg ${Math.round(avgRubric)}/100): candidate is solid; push directly into extreme failure modes, concurrency consistency, and architectural trade-offs.`
      : `难度自适应（升档 · 近期均分 ${Math.round(avgRubric)}/100）：候选人表现扎实，请直接追问极端故障、高并发一致性或架构级取舍。`;
  }
  if (avgRubric < 50 || avgDepth <= 2.3) {
    return isEn
      ? `Adaptive difficulty (steady scaffolding · recent avg ${Math.round(avgRubric)}/100): narrow the question to one concrete line range and primary control-flow boundary.`
      : `难度自适应（稳健引导 · 近期均分 ${Math.round(avgRubric)}/100）：聚焦具体代码行与主干逻辑，问题范围收敛到单一清晰边界。`;
  }
  return isEn
    ? `Adaptive difficulty (standard progression · recent avg ${Math.round(avgRubric)}/100): probe edge cases, testability, and design trade-offs directly grounded in the code.`
    : `难度自适应（常规进阶 · 近期均分 ${Math.round(avgRubric)}/100）：围绕源码实现追问边界处理与设计取舍。`;
}

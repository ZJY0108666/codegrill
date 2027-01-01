import type {
  CompanyStyle,
  DiagnosticReport,
  HiringVerdict,
  HotspotCoverageItem,
  HotspotCoverageStatus,
  HotspotItem,
  HotspotStackId,
  InterviewSessionState,
  Seniority,
  SeniorityBenchmark,
} from '@codegrill/shared';

const SOFT_LIMIT_SEC = 180;
const CJK_REGEX = /[\u4e00-\u9fa5]/;

const STACK_LABEL_EN: Record<HotspotStackId, string> = {
  react_nextjs: 'React / Next.js',
  ts_node_nestjs: 'TypeScript / Node / NestJS',
  redis: 'Redis & Caching',
  sql_prisma: 'SQL / Prisma Transactions',
  go_gin: 'Go Concurrency / Gin',
  python_fastapi: 'Python Asyncio / FastAPI',
  rust_tokio: 'Rust Ownership / Tokio',
  java_spring: 'Java / Spring',
  http_sse_security: 'HTTP / SSE / Security',
};

const SENIORITY_LABEL_ZH: Record<Seniority, string> = {
  intern: '实习 / 校招',
  junior: '1–3 年',
  senior: '3–5 年资深',
};

const COMPANY_LABEL_ZH: Record<CompanyStyle, string> = {
  general: '通用大厂',
  bytedance: '字节 · 底层深挖',
  ali_meituan: '阿里/美团 · 高并发',
  tencent: '腾讯 · 基础与设计',
  faang_en: '海外大厂英文面',
};

const SENIORITY_LABEL_EN: Record<Seniority, string> = {
  intern: 'Intern / New Grad',
  junior: 'Junior (1–3 yrs)',
  senior: 'Senior (3–5+ yrs)',
};

const COMPANY_LABEL_EN: Record<CompanyStyle, string> = {
  general: 'General Big Tech',
  bytedance: 'ByteDance Style',
  ali_meituan: 'Alibaba / Meituan Style',
  tencent: 'Tencent Style',
  faang_en: 'FAANG / Overseas',
};

function hasCjk(text?: string): boolean {
  return Boolean(text && CJK_REGEX.test(text));
}

function isSkippedOrEmpty(answer?: string): boolean {
  const trimmed = answer?.trim() ?? '';
  if (!trimmed) return true;
  return trimmed.startsWith('[跳过本题]') || trimmed.toUpperCase().startsWith('[SKIP]');
}

function formatEnglishHotspotTitle(hotspot: HotspotItem): string {
  const stackName = STACK_LABEL_EN[hotspot.stack];
  const readableSlug = hotspot.id
    .replace(/^[a-z]+-/, '')
    .split('-')
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
  return readableSlug ? `${stackName}: ${readableSlug}` : stackName;
}

export function buildGroundedHotspotCoverage(
  session: InterviewSessionState,
  llmItems?: HotspotCoverageItem[],
): HotspotCoverageItem[] {
  const matchedHotspots = session.matchedHotspots ?? [];
  if (matchedHotspots.length === 0) {
    return [];
  }

  const isEn = session.companyStyle === 'faang_en';
  const hotspotById = new Map(matchedHotspots.map((h) => [h.id, h]));
  const llmById = new Map<string, HotspotCoverageItem>();
  for (const item of llmItems ?? []) {
    if (hotspotById.has(item.hotspotId)) {
      llmById.set(item.hotspotId, item);
    }
  }

  const turnByHotspotId = new Map<
    string,
    { turnIndex: number; filePath?: string }
  >();
  for (const bp of session.blueprint ?? []) {
    if (!bp.hotspotId || !hotspotById.has(bp.hotspotId)) continue;
    if (turnByHotspotId.has(bp.hotspotId)) continue;
    const realTurn = session.turns.find((t) => t.turnIndex === bp.turnIndex);
    turnByHotspotId.set(bp.hotspotId, {
      turnIndex: bp.turnIndex,
      filePath: realTurn?.evidence.filePath ?? bp.targetFilePath,
    });
  }

  // Prioritize blueprint-bound hotspots from turns that actually ran, then fill from matchedHotspots.
  const orderedIds: string[] = [];
  for (const bp of session.blueprint ?? []) {
    if (bp.hotspotId && hotspotById.has(bp.hotspotId) && !orderedIds.includes(bp.hotspotId)) {
      orderedIds.push(bp.hotspotId);
    }
  }
  for (const hs of matchedHotspots) {
    if (!orderedIds.includes(hs.id)) {
      orderedIds.push(hs.id);
    }
  }

  const results: HotspotCoverageItem[] = [];
  for (const id of orderedIds.slice(0, 6)) {
    const hotspot = hotspotById.get(id);
    if (!hotspot) continue;
    const llm = llmById.get(id);
    const binding = turnByHotspotId.get(id);
    const turn = binding ? session.turns.find((t) => t.turnIndex === binding.turnIndex) : undefined;
    const evaluation = turn?.evaluation;

    let status: HotspotCoverageStatus;
    if (!turn || isSkippedOrEmpty(turn.userAnswer) || !evaluation) {
      status = 'missed';
    } else if (
      evaluation.depthScore <= 2 ||
      (evaluation.rubric && evaluation.rubric.totalScore < 55)
    ) {
      status = 'missed';
    } else if (
      evaluation.depthScore >= 4 &&
      (!evaluation.rubric || evaluation.rubric.totalScore >= 78)
    ) {
      status = 'mastered';
    } else {
      status = 'partial';
    }

    const llmTitleOk = Boolean(llm?.title && (!isEn || !hasCjk(llm.title)));
    const title = llmTitleOk ? llm!.title : isEn ? formatEnglishHotspotTitle(hotspot) : hotspot.title;

    const llmTipOk = Boolean(llm?.gapAndTip && (!isEn || !hasCjk(llm.gapAndTip)));
    let gapAndTip: string;
    if (llmTipOk) {
      gapAndTip = llm!.gapAndTip;
    } else if (isEn) {
      const gapText =
        evaluation?.gapSummary && !hasCjk(evaluation.gapSummary)
          ? evaluation.gapSummary
          : undefined;
      if (!turn) {
        gapAndTip = `Not directly probed in this session. Review ${STACK_LABEL_EN[hotspot.stack]} invariants, failure modes, and trade-offs before your next mock.`;
      } else if (status === 'mastered') {
        gapAndTip = `Solid coverage on Turn ${turn.turnIndex}. Add concrete P95 latency or capacity baselines to hit Staff-level bar.`;
      } else if (status === 'partial') {
        gapAndTip =
          gapText ??
          'Partial answer; tighten edge-case handling, explicit trade-off costs, and deterministic testability.';
      } else {
        gapAndTip =
          gapText ??
          `Key blind spot on Turn ${turn.turnIndex}. Rehearse failure modes, timeout boundaries, and a concise 4-step answer outline.`;
      }
    } else if (!turn) {
      gapAndTip = `本场轮次未直接命中，建议按「${hotspot.bonusPoints[0] ?? hotspot.title}」提前补齐对应源码故事。`;
    } else if (status === 'mastered') {
      gapAndTip = `第 ${turn.turnIndex} 轮表现扎实；可再补充量化指标（${hotspot.bonusPoints[0] ?? '延迟/吞吐/内存'}）进一步拉开区分度。`;
    } else if (status === 'partial') {
      gapAndTip = evaluation?.gapSummary
        ? `${evaluation.gapSummary} 建议补齐：${hotspot.bonusPoints[0] ?? hotspot.commonPitfalls[0] ?? '边界与量化依据'}。`
        : `回答覆盖主流程但不够深入，避开常见误区：${hotspot.commonPitfalls[0] ?? '避免泛泛而谈'}。`;
    } else {
      gapAndTip = `第 ${turn.turnIndex} 轮暴露明显盲区：${evaluation?.gapSummary ?? '该考点未答出'}。重点补齐：${hotspot.commonPitfalls[0] ?? hotspot.bonusPoints[0] ?? '核心原理与异常兜底'}。`;
    }

    const evidenceFilePath = turn?.evidence.filePath ?? binding?.filePath;
    results.push({
      hotspotId: hotspot.id,
      title,
      stack: hotspot.stack,
      status,
      ...(evidenceFilePath ? { evidenceFilePath } : {}),
      ...(turn ? { turnIndex: turn.turnIndex } : binding ? { turnIndex: binding.turnIndex } : {}),
      gapAndTip,
    });
  }

  return results;
}

function resolveVerdict(overallScore: number, seniority: Seniority): HiringVerdict {
  const thresholds: Record<Seniority, [number, number, number]> = {
    intern: [82, 70, 58],
    junior: [85, 74, 62],
    senior: [88, 78, 66],
  };
  const [strongHire, hire, borderline] = thresholds[seniority];
  if (overallScore >= strongHire) return 'strong_hire';
  if (overallScore >= hire) return 'hire';
  if (overallScore >= borderline) return 'borderline';
  return 'no_hire';
}

function buildDepthTrend(turns: InterviewSessionState['turns'], isEn: boolean): string | undefined {
  const scores = turns
    .map((t) => t.evaluation?.depthScore)
    .filter((s): s is number => typeof s === 'number');
  if (scores.length === 0) return undefined;

  const arrow = isEn ? ' -> ' : ' → ';
  const seq = scores.join(arrow);
  if (scores.length === 1) {
    return `${seq}${isEn ? ' · Single round' : ' · 单轮基线'}`;
  }
  const first = scores[0]!;
  const last = scores[scores.length - 1]!;
  const spread = Math.max(...scores) - Math.min(...scores);
  if (last - first >= 1) {
    return `${seq}${isEn ? ' · Rising' : ' · 渐入佳境'}`;
  }
  if (first - last >= 1) {
    return `${seq}${isEn ? ' · Fatigue dip' : ' · 后程回落'}`;
  }
  if (spread >= 2) {
    return `${seq}${isEn ? ' · Mixed depth' : ' · 中段波动'}`;
  }
  return `${seq}${isEn ? ' · Steady' : ' · 稳定输出'}`;
}

export function buildGroundedSeniorityBenchmark(
  session: InterviewSessionState,
  overallScore: number,
  llmBenchmark?: SeniorityBenchmark,
): SeniorityBenchmark {
  const targetSeniority: Seniority = session.seniority ?? 'junior';
  const companyStyle: CompanyStyle = session.companyStyle ?? 'general';
  const isEn = companyStyle === 'faang_en';

  const timedTurns = session.turns.filter(
    (t): t is InterviewSessionState['turns'][number] & { durationSec: number } =>
      typeof t.durationSec === 'number' && Number.isFinite(t.durationSec),
  );
  const avgTurnDurationSec =
    timedTurns.length > 0
      ? Math.round(timedTurns.reduce((sum, t) => sum + t.durationSec, 0) / timedTurns.length)
      : undefined;
  const overSoftLimitTurns =
    timedTurns.length > 0
      ? timedTurns.filter((t) => t.durationSec >= SOFT_LIMIT_SEC).map((t) => t.turnIndex)
      : undefined;

  const depthTrend = buildDepthTrend(session.turns, isEn);
  const verdict = resolveVerdict(overallScore, targetSeniority);

  const llmPaceOk = Boolean(
    llmBenchmark?.paceComment && (!isEn || !hasCjk(llmBenchmark.paceComment)),
  );
  const llmNextOk = Boolean(
    llmBenchmark?.nextActionSummary && (!isEn || !hasCjk(llmBenchmark.nextActionSummary)),
  );

  let paceComment: string;
  if (llmPaceOk) {
    paceComment = llmBenchmark!.paceComment;
  } else if (isEn) {
    if (avgTurnDurationSec === undefined) {
      paceComment = `No per-turn timing was captured in this session. Based on ${depthTrend ?? 'recorded responses'}, calibrate your structure to answer core claims within 2–3 minutes.`;
    } else if (overSoftLimitTurns && overSoftLimitTurns.length > 0) {
      paceComment = `Average response took ${avgTurnDurationSec}s, with Turn ${overSoftLimitTurns.join(', ')} exceeding 3 minutes. Lead with the conclusion first before diving into line-by-line trade-offs.`;
    } else if (avgTurnDurationSec < 45) {
      paceComment = `Average response took ${avgTurnDurationSec}s—quite brisk. Spend an extra 30–45s explicitly covering failure modes, trade-offs, and testability.`;
    } else {
      paceComment = `Well-paced at ${avgTurnDurationSec}s per turn with zero turns exceeding 3 minutes—close to a crisp Big Tech interview cadence.`;
    }
  } else if (avgTurnDurationSec === undefined) {
    paceComment = `本场未采集到单轮耗时数据；结合深度走势（${depthTrend ?? '已记录轮次'}），建议正式面试控制在每题 2–3 分钟内先结论后细节。`;
  } else if (overSoftLimitTurns && overSoftLimitTurns.length > 0) {
    paceComment = `平均单轮耗时 ${avgTurnDurationSec}s，第 ${overSoftLimitTurns.join('、')} 轮超过 3 分钟软提醒线；建议先抛 1 句核心结论，再按“实现→边界→量化”展开。`;
  } else if (avgTurnDurationSec < 45) {
    paceComment = `平均单轮耗时仅 ${avgTurnDurationSec}s，作答偏快；建议多留 30–45 秒主动补充异常边界、方案对比与量化指标。`;
  } else {
    paceComment = `平均单轮耗时 ${avgTurnDurationSec}s，全部轮次控制在 3 分钟内，整体表达节奏沉稳清晰。`;
  }

  let nextActionSummary: string;
  if (llmNextOk) {
    nextActionSummary = llmBenchmark!.nextActionSummary;
  } else if (isEn) {
    const seniorityLabel = SENIORITY_LABEL_EN[targetSeniority];
    const companyLabel = COMPANY_LABEL_EN[companyStyle];
    nextActionSummary =
      verdict === 'strong_hire'
        ? `Exceeds the ${seniorityLabel} bar for ${companyLabel}. Run one pressure round focusing on 10x failure recovery math and concise English STAR delivery.`
        : verdict === 'hire'
          ? `Meets the ${seniorityLabel} bar for ${companyLabel}. Drill the weakest hotspot below with explicit trade-off costs and P95 metrics.`
          : `Below the ${seniorityLabel} bar for ${companyLabel}. Retry missed/partial turns using the 4-step outline (Clarify -> Code Path -> Failure Mode -> Metric).`;
  } else {
    nextActionSummary =
      verdict === 'strong_hire'
        ? `达到「${COMPANY_LABEL_ZH[companyStyle]} · ${SENIORITY_LABEL_ZH[targetSeniority]}」强推水位；建议切到压力模式巩固极端故障与容量估算。`
        : verdict === 'hire'
          ? `接近/达到「${COMPANY_LABEL_ZH[companyStyle]} · ${SENIORITY_LABEL_ZH[targetSeniority]}」录用水位；重点补齐下方部分覆盖/待补考点即可稳拿高档。`
          : `距离「${COMPANY_LABEL_ZH[companyStyle]} · ${SENIORITY_LABEL_ZH[targetSeniority]}」尚有差距；优先重练低分轮次并把 STAR 改写中的占位指标补齐。`;
  }

  return {
    targetSeniority,
    companyStyle,
    verdict,
    paceComment,
    ...(avgTurnDurationSec !== undefined ? { avgTurnDurationSec } : {}),
    ...(overSoftLimitTurns !== undefined ? { overSoftLimitTurns } : {}),
    ...(depthTrend ? { depthTrend } : {}),
    nextActionSummary,
  };
}

export function enrichDiagnosticReport(
  session: InterviewSessionState,
  report: DiagnosticReport,
): DiagnosticReport {
  const hotspotCoverage = buildGroundedHotspotCoverage(session, report.hotspotCoverage);
  const seniorityBenchmark = buildGroundedSeniorityBenchmark(
    session,
    report.overallScore,
    report.seniorityBenchmark,
  );
  return {
    ...report,
    ...(hotspotCoverage.length > 0 ? { hotspotCoverage } : {}),
    seniorityBenchmark,
  };
}

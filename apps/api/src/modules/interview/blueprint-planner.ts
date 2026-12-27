import type {
  InterviewBlueprintDimension,
  InterviewBlueprintItem,
  InterviewSessionState,
  RepoAnalysisResult,
  TargetRole,
} from '@codegrill/shared';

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

export function buildInterviewBlueprint(
  analysis: RepoAnalysisResult,
  maxTurns: number,
  targetRole: TargetRole,
  jdText: string,
): InterviewBlueprintItem[] {
  const sequence = dimensionSequenceForTurns(maxTurns);
  const usedFiles = new Set<string>();
  const jdSnippet = jdText.trim().slice(0, 80);

  return sequence.map((dimension, idx) => {
    const meta = DIMENSION_TEMPLATES[dimension];
    const rankedFiles = [...analysis.indexedFiles].sort((a, b) => {
      const aUsed = usedFiles.has(a.path) ? -100 : 0;
      const bUsed = usedFiles.has(b.path) ? -100 : 0;
      const aHot = a.symbols.reduce((m, s) => Math.max(m, s.riskScore ?? 0), 0);
      const bHot = b.symbols.reduce((m, s) => Math.max(m, s.riskScore ?? 0), 0);
      const aTag =
        dimension === 'concurrency_perf' && a.symbols.some((s) => s.riskTags?.includes('async/concurrency') || s.riskTags?.includes('locking'))
          ? 8
          : dimension === 'edge_and_fault' && a.symbols.some((s) => s.riskTags?.includes('error-handling'))
            ? 8
            : 0;
      const bTag =
        dimension === 'concurrency_perf' && b.symbols.some((s) => s.riskTags?.includes('async/concurrency') || s.riskTags?.includes('locking'))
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

    return {
      turnIndex: idx + 1,
      dimension,
      label: meta.label,
      focusPrompt:
        dimension === 'jd_deep_dive'
          ? `${meta.focusPrompt}（方向：${targetRole}，JD 线索：${jdSnippet}）`
          : meta.focusPrompt,
      ...(chosenFile ? { targetFilePath: chosenFile.path } : {}),
      ...(chosenSymbol ? { targetSymbolName: chosenSymbol.name } : {}),
    };
  });
}

export function computeDifficultyDirective(session: InterviewSessionState): string {
  const evaluated = session.turns.filter((t) => t.evaluation);
  if (evaluated.length === 0) {
    return '难度基线（开场校准）：先以清晰的主链路问题建立基线，确保切入真实源码。';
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
    return `难度自适应（升档 · 近期均分 ${Math.round(avgRubric)}/100）：候选人表现扎实，请直接追问极端故障、高并发一致性或架构级取舍。`;
  }
  if (avgRubric < 50 || avgDepth <= 2.3) {
    return `难度自适应（稳健引导 · 近期均分 ${Math.round(avgRubric)}/100）：聚焦具体代码行与主干逻辑，问题范围收敛到单一清晰边界。`;
  }
  return `难度自适应（常规进阶 · 近期均分 ${Math.round(avgRubric)}/100）：围绕源码实现追问边界处理与设计取舍。`;
}

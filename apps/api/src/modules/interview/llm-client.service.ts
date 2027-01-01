import { Injectable } from '@nestjs/common';
import type {
  CodeEvidence,
  CompanyStyle,
  DiagnosticReport,
  InterviewQuestion,
  InterviewSessionState,
  InterviewTurnRecord,
  LlmMode,
  Seniority,
  TurnEvaluation,
} from '@codegrill/shared';
import { validateEnv } from '../../config/env';
import { pickFallbackEvidence } from './evidence-verifier';
import type { ChatMessage } from './prompt-builder';
import { enrichDiagnosticReport } from './report-analytics';

export interface LlmJsonResult {
  rawJson: string;
  tokensUsed: number;
}

export interface LlmStreamResult {
  fullText: string;
  tokensUsed: number;
}

export interface LlmStreamOptions {
  onDelta: (delta: string) => void;
  signal?: AbortSignal;
  timeoutMs?: number;
}

interface OpenAiChatResponse {
  choices?: Array<{
    message?: {
      content?: string | null;
    };
  }>;
  usage?: {
    total_tokens?: number;
  };
}

interface OpenAiStreamChunk {
  choices?: Array<{
    delta?: {
      content?: string | null;
      reasoning_content?: string | null;
    };
  }>;
  usage?: {
    total_tokens?: number;
  };
}

const FAST_TIMEOUT_MS = 30_000;
const STRONG_TIMEOUT_MS = 90_000;

const TECH_SIGNAL_WORDS = [
  '缓存',
  '并发',
  '锁',
  '超时',
  '重试',
  '降级',
  '校验',
  '鉴权',
  '异步',
  '队列',
  '事务',
  '索引',
  '复杂度',
  '幂等',
  'abort',
  'redis',
  'mutex',
  'ttl',
  'lru',
  'error',
  'fallback',
  'cache',
  'concurrency',
  'lock',
  'timeout',
  'retry',
  'circuit',
  'idempotent',
  'tradeoff',
  'trade-off',
  'test',
  'latency',
  'p95',
  'complexity',
  'queue',
  'transaction',
  'index',
  'clarify',
  'slo',
  'metric',
  'rate',
  'pool',
];

const MOCK_QUESTION_ANGLES_EN: Array<{
  intent: string;
  template: (file: string, sym: string, lineRange: string) => string;
}> = [
  {
    intent: 'Clarify core responsibilities and boundary trade-offs',
    template: (file, sym, lineRange) =>
      `In \`${file}\`, you placed core logic inside \`${sym}\` (${lineRange}). Before diving in, can you clarify the main invariants and explain why this boundary was chosen over a simpler alternative—and what trade-off you accepted?`,
  },
  {
    intent: 'Evaluate failure modes and resilience under dependency errors',
    template: (file, sym, lineRange) =>
      `Walking through \`${file}\` (\`${sym}\`, ${lineRange}): if an upstream call times out, returns null, or throws unexpectedly, what happens line by line? How would you design retries, fallback behavior, and testability around that failure path?`,
  },
  {
    intent: 'Probe concurrency safety and state consistency',
    template: (file, sym, lineRange) =>
      `Suppose 50 concurrent requests hit \`${sym}\` in \`${file}\` (${lineRange}) simultaneously. What race condition or stale-state bug could surface first, and what synchronization or deduplication trade-off would you choose?`,
  },
  {
    intent: 'Assess complexity and scaling bottlenecks',
    template: (file, sym, lineRange) =>
      `If input volume grows 100x inside \`${sym}\` (\`${file}\`, ${lineRange}), what is the time and memory complexity bottleneck? Which assumption should we clarify first, and how would you benchmark the improvement?`,
  },
];

const COMPANY_STYLE_PREFIX_ZH: Record<Exclude<CompanyStyle, 'faang_en'>, string> = {
  general: '',
  bytedance: '[字节·底层深挖] ',
  ali_meituan: '[阿里/美团·高并发] ',
  tencent: '[腾讯·基础与设计] ',
};

function findIntroMatchedEvidence(session: InterviewSessionState): CodeEvidence | null {
  const pitchLower = session.introPitch?.trim().toLowerCase();
  if (!pitchLower) return null;

  for (const file of session.repoAnalysis.indexedFiles) {
    const pathLower = file.path.toLowerCase();
    const baseName = pathLower.split('/').pop() ?? pathLower;
    const stem = baseName.replace(/\.[^.]+$/, '');
    const matchedSymbol = file.symbols.find(
      (sym) => sym.name.length >= 3 && pitchLower.includes(sym.name.toLowerCase()),
    );
    const fileMatched =
      pitchLower.includes(pathLower) ||
      (baseName.length >= 4 && pitchLower.includes(baseName)) ||
      (stem.length >= 3 && pitchLower.includes(stem));

    if (matchedSymbol) {
      return {
        filePath: file.path,
        symbolName: matchedSymbol.name,
        startLine: matchedSymbol.startLine,
        endLine: matchedSymbol.endLine,
      };
    }
    if (fileMatched) {
      const firstSym = file.symbols[0];
      return {
        filePath: file.path,
        symbolName: firstSym?.name ?? '<module>',
        startLine: firstSym?.startLine ?? 1,
        endLine: firstSym?.endLine ?? Math.max(1, Math.min(24, file.lineCount)),
      };
    }
  }
  return null;
}

function withConversationalOpening(
  question: string,
  session: InterviewSessionState,
  turnIndex: number,
  mode: 'follow_up' | 'next_topic',
): string {
  const isEn = session.companyStyle === 'faang_en';
  if (turnIndex === 1 && session.introPitch?.trim()) {
    const opener = isEn
      ? "Thanks for the clear overview—let's jump straight into the module you highlighted."
      : '刚才你的项目介绍很清晰，顺着你重点提到的模块，我们直接进源码看实现细节。';
    return `${opener}\n\n${question}`;
  }
  if (turnIndex > 1 && session.interviewMode === 'realistic') {
    const transition = isEn
      ? mode === 'follow_up'
        ? 'You covered the happy path, though the failure behavior under concurrent load still feels a bit underspecified.'
        : "Got it, that makes sense for that path—let's shift over to another critical piece of the codebase."
      : mode === 'follow_up'
        ? '你刚才把主流程讲清楚了，但落到异常和并发边界上还有点虚，我们接着这一块再往下抠一层。'
        : '明白，这块的实现思路和取舍我了解了，接下来我们切到另一个关键模块看看。';
    return `${transition}\n\n${question}`;
  }
  return question;
}

const MOCK_QUESTION_ANGLES: Array<{
  intent: string;
  template: (file: string, sym: string, lineRange: string) => string;
}> = [
  {
    intent: '考察核心模块职责边界与设计取舍',
    template: (file, sym, lineRange) =>
      `我看你把核心逻辑放在 \`${file}\` 的 \`${sym}\`（${lineRange}）里。当初为什么这样划分模块边界？如果未来需求扩展，这段实现最先会出现什么耦合问题？`,
  },
  {
    intent: '考察异常路径与失败降级处理',
    template: (file, sym, lineRange) =>
      `在 \`${file}\` 的 \`${sym}\`（${lineRange}）执行过程中，如果外部依赖超时、返回空值或格式异常，当前代码会怎么表现？你有没有做显式兜底或错误分类？`,
  },
  {
    intent: '考察并发竞态与状态一致性',
    template: (file, sym, lineRange) =>
      `假设有 50 个并发请求同时打到 \`${file}\` 的 \`${sym}\`（${lineRange}），这里是否存在竞态条件、重复计算或状态互相覆盖的风险？你会怎么加保护？`,
  },
  {
    intent: '考察性能瓶颈与复杂度分析',
    template: (file, sym, lineRange) =>
      `请评估 \`${file}\` 中 \`${sym}\`（${lineRange}）在数据量放大 100 倍时的时间/空间复杂度。你最先会从缓存、批处理还是数据结构哪一步开始优化？`,
  },
  {
    intent: '考察输入校验与安全边界意识',
    template: (file, sym, lineRange) =>
      `如果恶意用户向 \`${file}\` 的 \`${sym}\`（${lineRange}）传入超长字符串、特殊路径或伪造字段，这段代码有哪些地方容易被绕过？怎么补齐边界校验？`,
  },
  {
    intent: '考察可测试性与工程演进能力',
    template: (file, sym, lineRange) =>
      `如果让你不改外部行为，给 \`${file}\` 的 \`${sym}\`（${lineRange}）写一套离线单元测试并做重构，你会先抽离哪个依赖？为什么？`,
  },
];

@Injectable()
export class LlmClientService {
  private readonly baseUrl: string;
  private readonly apiKey: string | undefined;
  private readonly fastModel: string;
  private readonly strongModel: string;

  constructor() {
    const env = validateEnv(process.env);
    this.baseUrl = env.LLM_BASE_URL.replace(/\/$/, '');
    this.apiKey = env.LLM_API_KEY?.trim() || undefined;
    this.fastModel = env.LLM_FAST_MODEL;
    this.strongModel = env.LLM_STRONG_MODEL;
  }

  getMode(): LlmMode {
    return this.apiKey ? 'live' : 'mock';
  }

  async generateJson(
    messages: ChatMessage[],
    tier: 'fast' | 'strong',
    timeoutMsOverride?: number,
  ): Promise<LlmJsonResult> {
    if (!this.apiKey) {
      throw new Error('LLM_API_KEY is not configured');
    }

    const model = tier === 'strong' ? this.strongModel : this.fastModel;
    const timeoutMs =
      timeoutMsOverride ?? (tier === 'strong' ? STRONG_TIMEOUT_MS : FAST_TIMEOUT_MS);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetch(`${this.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify({
          model,
          messages,
          temperature: 0.4,
          response_format: { type: 'json_object' },
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw new Error(`LLM HTTP ${response.status}: ${text.slice(0, 200)}`);
      }

      const data = (await response.json()) as OpenAiChatResponse;
      const content = data.choices?.[0]?.message?.content;
      if (!content) {
        throw new Error('LLM returned empty content');
      }

      return {
        rawJson: content,
        tokensUsed: Number(data.usage?.total_tokens ?? 0),
      };
    } finally {
      clearTimeout(timer);
    }
  }

  async generateTextStream(
    messages: ChatMessage[],
    tier: 'fast' | 'strong',
    options: LlmStreamOptions,
  ): Promise<LlmStreamResult> {
    if (!this.apiKey) {
      throw new Error('LLM_API_KEY is not configured');
    }
    if (options.signal?.aborted) {
      throw new Error('LLM stream aborted');
    }

    const model = tier === 'strong' ? this.strongModel : this.fastModel;
    const timeoutMs =
      options.timeoutMs ?? (tier === 'strong' ? STRONG_TIMEOUT_MS : FAST_TIMEOUT_MS);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const onExternalAbort = () => controller.abort();
    options.signal?.addEventListener('abort', onExternalAbort, { once: true });

    try {
      const response = await fetch(`${this.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify({
          model,
          messages,
          temperature: 0.4,
          stream: true,
          stream_options: { include_usage: true },
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw new Error(`LLM HTTP ${response.status}: ${text.slice(0, 200)}`);
      }

      const contentType = response.headers.get('content-type') ?? '';
      if (!contentType.toLowerCase().includes('text/event-stream') || !response.body) {
        const data = (await response.json()) as OpenAiChatResponse;
        const content = data.choices?.[0]?.message?.content ?? '';
        if (!content) {
          throw new Error('LLM returned empty content');
        }
        options.onDelta(content);
        return {
          fullText: content,
          tokensUsed: Number(data.usage?.total_tokens ?? 0),
        };
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let buffer = '';
      let fullText = '';
      let tokensUsed = 0;

      const processLine = (rawLine: string) => {
        const line = rawLine.trim();
        if (!line || line.startsWith(':') || !line.startsWith('data:')) return;
        const dataStr = line.slice(5).trim();
        if (!dataStr || dataStr === '[DONE]') return;

        let chunk: OpenAiStreamChunk;
        try {
          chunk = JSON.parse(dataStr) as OpenAiStreamChunk;
        } catch {
          return;
        }

        const totalTokens = chunk.usage?.total_tokens;
        if (typeof totalTokens === 'number' && totalTokens > 0) {
          tokensUsed = totalTokens;
        }

        const deltaContent = chunk.choices?.[0]?.delta?.content;
        if (typeof deltaContent === 'string' && deltaContent.length > 0) {
          fullText += deltaContent;
          options.onDelta(deltaContent);
        }
      };

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';
        for (const line of lines) {
          processLine(line);
        }
      }

      if (buffer.trim()) {
        processLine(buffer);
      }

      if (!fullText) {
        throw new Error('LLM stream returned empty content');
      }

      return { fullText, tokensUsed };
    } finally {
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', onExternalAbort);
    }
  }

  generateMockEvaluation(
    turn: InterviewTurnRecord,
    answer: string,
    consecutiveSameFile: number,
    options?: { companyStyle?: CompanyStyle; seniority?: Seniority },
  ): TurnEvaluation {
    const isEn = options?.companyStyle === 'faang_en';
    const seniority = options?.seniority ?? 'junior';
    const seniorityAdjust = seniority === 'senior' ? -2 : seniority === 'intern' ? 2 : 0;
    const trimmed = answer.trim();
    if (trimmed.startsWith('[跳过本题]') || trimmed.toUpperCase().startsWith('[SKIP]')) {
      return isEn
        ? {
            depthScore: 1,
            coveredPoints: ['Question skipped'],
            gapSummary: `Skipped \`${turn.evidence.symbolName}\` in this round. Review the structured outline and retry when ready.`,
            action: 'next_topic',
            referenceAnswerHint: `Structure your answer in 4 parts: Clarify constraints -> walk through \`${turn.evidence.symbolName}\` -> failure/concurrency trade-offs -> testability and metrics.`,
            rubric: {
              accuracy: 0,
              edgeCases: 0,
              depthAndTradeoff: 0,
              clarity: 5,
              totalScore: 5,
              missingPoints: ['Skipped round: review the outline and practice again'],
              scoreRationale: 'This turn was skipped; moving on to the next topic with a structured guide.',
            },
          }
        : {
            depthScore: 1,
            coveredPoints: ['已跳过本题'],
            gapSummary: `本轮主动跳过了 \`${turn.evidence.symbolName}\`，建议先阅读参考思路并重新梳理实现细节。`,
            action: 'next_topic',
            referenceAnswerHint: `可按“场景约束 → \`${turn.evidence.symbolName}\` 具体实现 → 边界/并发兜底（如超时、去重、回退）→ 可观测指标”四段式作答。`,
            rubric: {
              accuracy: 0,
              edgeCases: 0,
              depthAndTradeoff: 0,
              clarity: 5,
              totalScore: 5,
              missingPoints: ['本题已跳过，建议先阅读参考思路后再复练'],
              scoreRationale: '本轮已主动跳过，系统已提供参考高分思路并切换下一题。',
            },
          };
    }
    const lower = trimmed.toLowerCase();
    const matchedKeywords = TECH_SIGNAL_WORDS.filter((kw) => lower.includes(kw));

    let depthScore = 2;
    if (trimmed.length >= 25) depthScore += 1;
    if (matchedKeywords.length >= 1) depthScore += 1;
    if (trimmed.length >= 60 && matchedKeywords.length >= 2) depthScore += 1;
    if (seniority === 'senior' && matchedKeywords.length < 2 && depthScore > 3) {
      depthScore = 3;
    }
    depthScore = Math.max(1, Math.min(5, depthScore));

    const shouldFollowUp = depthScore <= 3 && consecutiveSameFile < 2;
    const accuracy = Math.min(
      25,
      Math.max(8, 7 + depthScore * 3 + (trimmed.length >= 20 ? 2 : 0) + seniorityAdjust),
    );
    const edgeCases = Math.min(
      25,
      Math.max(
        6,
        5 +
          depthScore * 2 +
          (matchedKeywords.some((k) =>
            ['超时', '重试', '降级', '校验', 'error', 'fallback', 'timeout', 'retry', 'circuit'].includes(k),
          )
            ? 7
            : 2) +
          seniorityAdjust,
      ),
    );
    const depthAndTradeoff = Math.min(
      25,
      Math.max(6, 5 + depthScore * 3 + (trimmed.length >= 45 ? 3 : 0) + seniorityAdjust),
    );
    const clarity = Math.min(
      25,
      Math.max(
        8,
        8 + Math.min(8, Math.floor(trimmed.length / 12)) + (matchedKeywords.length > 0 ? 4 : 0),
      ),
    );
    const totalScore = Math.min(100, accuracy + edgeCases + depthAndTradeoff + clarity);

    if (isEn) {
      const coveredPoints =
        matchedKeywords.length > 0
          ? matchedKeywords.slice(0, 3).map((kw) => `Referenced engineering concept: ${kw}`)
          : ['Outlined the happy-path execution flow'];
      const gapSummary =
        depthScore <= 3
          ? `Explanation of \`${turn.evidence.symbolName}\` stayed high-level; clarify failure modes, trade-offs, and testability.`
          : 'Solid walkthrough; add concrete latency/throughput baselines or rollback strategy to raise the bar.';
      const missingPoints: string[] = [];
      if (edgeCases < 18) missingPoints.push('Missing timeout, retry, or failure-mode handling');
      if (depthAndTradeoff < 18) missingPoints.push('Missing explicit trade-off comparison between alternatives');
      if (clarity < 18) missingPoints.push('Missing testability plan or quantifiable metrics');

      return {
        depthScore,
        coveredPoints,
        gapSummary,
        action: shouldFollowUp ? 'follow_up' : 'next_topic',
        referenceAnswerHint: `Structure your response: Clarify assumptions -> walk through \`${turn.evidence.symbolName}\` -> edge/concurrency trade-offs -> testability & SLO metrics.`,
        rubric: {
          accuracy,
          edgeCases,
          depthAndTradeoff,
          clarity,
          totalScore,
          missingPoints,
          scoreRationale:
            depthScore <= 3
              ? `Covered the core flow, but lost points on edge cases, trade-offs, and measurable rigor (${totalScore}/100, tier: ${seniority}).`
              : `Well-grounded in the actual code with structured reasoning; quantify capacity/P95 impact for top tier (${totalScore}/100, tier: ${seniority}).`,
        },
      };
    }

    const coveredPoints =
      matchedKeywords.length > 0
        ? matchedKeywords.slice(0, 3).map((kw) => `提及关键工程概念：${kw}`)
        : ['给出了主流程方向'];

    const gapSummary =
      depthScore <= 3
        ? `围绕 \`${turn.evidence.symbolName}\` 的回答偏概括，缺少异常边界、并发保护或量化指标说明。`
        : '思路较完整，建议补充压测数据或权衡取舍依据。';

    const missingPoints: string[] = [];
    if (edgeCases < 18) missingPoints.push('缺少异常边界/超时降级说明');
    if (depthAndTradeoff < 18) missingPoints.push('未展开方案对比与设计取舍');
    if (clarity < 18) missingPoints.push('缺乏量化指标或复杂度分析');

    return {
      depthScore,
      coveredPoints,
      gapSummary,
      action: shouldFollowUp ? 'follow_up' : 'next_topic',
      referenceAnswerHint: `可按“场景约束 → \`${turn.evidence.symbolName}\` 具体实现 → 边界/并发兜底（如超时、去重、回退）→ 可观测指标”四段式作答。`,
      rubric: {
        accuracy,
        edgeCases,
        depthAndTradeoff,
        clarity,
        totalScore,
        missingPoints,
        scoreRationale:
          depthScore <= 3
            ? `回答覆盖了主流程，但在边界兜底与权衡量化维度失分较多（${totalScore}/100）。`
            : `回答贴合真实代码且结构完整，可补充压测指标冲击高分档（${totalScore}/100）。`,
      },
    };
  }

  generateMockQuestion(
    session: InterviewSessionState,
    turnIndex: number,
    usedKeys: Set<string>,
    options?: { mode?: 'follow_up' | 'next_topic'; previousTurn?: InterviewTurnRecord },
  ): InterviewQuestion {
    const companyStyle: CompanyStyle = session.companyStyle ?? 'general';
    const seniority: Seniority = session.seniority ?? 'junior';
    const isEn = companyStyle === 'faang_en';
    const effectiveMode: 'follow_up' | 'next_topic' = options?.mode ?? 'next_topic';
    const activeBlueprint = session.blueprint?.find((item) => item.turnIndex === turnIndex);
    const roundKind = activeBlueprint?.roundKind;
    const boundHotspot =
      activeBlueprint?.hotspotId && session.matchedHotspots?.length
        ? session.matchedHotspots.find((h) => h.id === activeBlueprint.hotspotId)
        : undefined;
    const introEvidence = turnIndex === 1 ? findIntroMatchedEvidence(session) : null;

    if (isEn) {
      const tonePrefix =
        session.strictness === 'pressure'
          ? '[Deep Dive] Skip generalities—'
          : session.strictness === 'gentle'
            ? 'Let us examine this together: '
            : '';

      if (effectiveMode === 'follow_up' && options?.previousTurn) {
        const prev = options.previousTurn;
        const lineRange = `L${prev.evidence.startLine}-L${prev.evidence.endLine}`;
        return {
          turnIndex,
          question: withConversationalOpening(
            `${tonePrefix}On \`${prev.evidence.filePath}\` (\`${prev.evidence.symbolName}\`, ${lineRange}), clarify the exact failure mode under timeout or concurrent access: which line corrupts state first, and what trade-off governs your fix?`,
            session,
            turnIndex,
            effectiveMode,
          ),
          intent: 'Follow-up deep dive on failure modes and trade-offs',
          evidence: prev.evidence,
        };
      }

      const blueprintTarget = activeBlueprint?.targetFilePath
        ? session.repoAnalysis.indexedFiles.find((f) => f.path === activeBlueprint.targetFilePath)
        : undefined;
      const blueprintSym = blueprintTarget?.symbols.find(
        (s) => s.name === activeBlueprint?.targetSymbolName,
      );
      const pickedEvidence =
        introEvidence ??
        (blueprintTarget && blueprintSym
          ? {
              filePath: blueprintTarget.path,
              symbolName: blueprintSym.name,
              startLine: blueprintSym.startLine,
              endLine: blueprintSym.endLine,
            }
          : pickFallbackEvidence(session.repoAnalysis.indexedFiles, usedKeys).evidence);
      const lineRange = `L${pickedEvidence.startLine}-L${pickedEvidence.endLine}`;

      if (roundKind === 'stress_test') {
        return {
          turnIndex,
          question: withConversationalOpening(
            `${tonePrefix}[10x Load Stress Test] If traffic to \`${pickedEvidence.symbolName}\` in \`${pickedEvidence.filePath}\` (${lineRange}) jumps 10x while an upstream dependency stalls, which constraint breaks first? Clarify your SLO assumptions and compare load-shedding vs. retry trade-offs.`,
            session,
            turnIndex,
            effectiveMode,
          ),
          intent: 'Endgame 10x traffic and failure-cascade stress test',
          evidence: pickedEvidence,
        };
      }

      if (roundKind === 'retrospective') {
        return {
          turnIndex,
          question: withConversationalOpening(
            `${tonePrefix}[Retrospective] Looking back at \`${pickedEvidence.symbolName}\` in \`${pickedEvidence.filePath}\` (${lineRange}), what is the biggest hidden pitfall or technical debt here? How would you refactor it incrementally while guaranteeing deterministic testability and safe rollback?`,
            session,
            turnIndex,
            effectiveMode,
          ),
          intent: 'Endgame pitfall retrospective and refactoring trade-offs',
          evidence: pickedEvidence,
        };
      }

      const angleEn =
        MOCK_QUESTION_ANGLES_EN[(turnIndex - 1) % MOCK_QUESTION_ANGLES_EN.length] ??
        MOCK_QUESTION_ANGLES_EN[0]!;
      return {
        turnIndex,
        question: withConversationalOpening(
          `${tonePrefix}${angleEn.template(pickedEvidence.filePath, pickedEvidence.symbolName, lineRange)} (${seniority} bar)`,
          session,
          turnIndex,
          effectiveMode,
        ),
        intent: angleEn.intent,
        evidence: pickedEvidence,
      };
    }

    const strictnessPrefix =
      session.strictness === 'pressure'
        ? '[追问] 别给笼统结论——'
        : session.strictness === 'gentle'
          ? '我们换个角度一起看：'
          : '';
    const stylePrefix = COMPANY_STYLE_PREFIX_ZH[companyStyle];

    if (effectiveMode === 'follow_up' && options?.previousTurn) {
      const prev = options.previousTurn;
      const lineRange = `L${prev.evidence.startLine}-L${prev.evidence.endLine}`;
      const followBody =
        session.interviewMode === 'realistic'
          ? `${stylePrefix}${strictnessPrefix}如果线上突然对 \`${prev.evidence.filePath}\` 的 \`${prev.evidence.symbolName}\`（${lineRange}）打来超时或并发冲突，具体哪一行状态会先出错，你打算怎么修？`
          : `${stylePrefix}${strictnessPrefix}刚才你对 \`${prev.evidence.filePath}\` 的 \`${prev.evidence.symbolName}\`（${lineRange}）解释还不够落地（${prev.evaluation?.gapSummary ?? '缺少边界说明'}）。如果线上突然出现超时或并发冲突，具体哪一行状态会先出错，你打算怎么修？`;
      return {
        turnIndex,
        question: withConversationalOpening(followBody, session, turnIndex, effectiveMode),
        intent: '针对上一轮回答漏洞进行连环深挖',
        evidence: prev.evidence,
      };
    }

    const blueprintTarget = activeBlueprint?.targetFilePath
      ? session.repoAnalysis.indexedFiles.find((f) => f.path === activeBlueprint.targetFilePath)
      : undefined;
    const blueprintSym = blueprintTarget?.symbols.find(
      (s) => s.name === activeBlueprint?.targetSymbolName,
    );
    const pickedEvidence =
      introEvidence ??
      (blueprintTarget && blueprintSym
        ? {
            filePath: blueprintTarget.path,
            symbolName: blueprintSym.name,
            startLine: blueprintSym.startLine,
            endLine: blueprintSym.endLine,
          }
        : pickFallbackEvidence(session.repoAnalysis.indexedFiles, usedKeys).evidence);
    const lineRange = `L${pickedEvidence.startLine}-L${pickedEvidence.endLine}`;

    if (roundKind === 'stress_test') {
      return {
        turnIndex,
        question: withConversationalOpening(
          `${stylePrefix}${strictnessPrefix}现在给你加压做个 10 倍流量推演：假如打到 \`${pickedEvidence.filePath}\` 的 \`${pickedEvidence.symbolName}\`（${lineRange}）的请求量突然飙升 10 倍，同时下游依赖出现超时抖动，这里最先雪崩的是什么资源？你会怎么做限流、熔断或降级取舍，并怎么量化恢复指标？`,
          session,
          turnIndex,
          effectiveMode,
        ),
        intent: '极端故障与 10 倍流量压测推演',
        evidence: pickedEvidence,
      };
    }

    if (roundKind === 'retrospective') {
      return {
        turnIndex,
        question: withConversationalOpening(
          `${stylePrefix}${strictnessPrefix}最后一轮做个踩坑复盘：回头看 \`${pickedEvidence.filePath}\` 的 \`${pickedEvidence.symbolName}\`（${lineRange}），如果重做一遍，你最想改掉的隐性技术债或架构缺陷是什么？怎样在不中断业务的前提下拆解重构并补齐离线单测？`,
          session,
          turnIndex,
          effectiveMode,
        ),
        intent: '项目踩坑复盘与架构演进取舍',
        evidence: pickedEvidence,
      };
    }

    if (boundHotspot) {
      return {
        turnIndex,
        question: withConversationalOpening(
          `${stylePrefix}${strictnessPrefix}结合 \`${pickedEvidence.filePath}\` 的 \`${pickedEvidence.symbolName}\`（${lineRange}），我们深挖一个高频考点「${boundHotspot.title}」：${boundHotspot.probeAngle}`,
          session,
          turnIndex,
          effectiveMode,
        ),
        intent: `高频考点深挖：${boundHotspot.title}`,
        evidence: pickedEvidence,
      };
    }

    const angle =
      MOCK_QUESTION_ANGLES[(turnIndex - 1) % MOCK_QUESTION_ANGLES.length] ??
      MOCK_QUESTION_ANGLES[0]!;

    return {
      turnIndex,
      question: withConversationalOpening(
        `${stylePrefix}${strictnessPrefix}${angle.template(pickedEvidence.filePath, pickedEvidence.symbolName, lineRange)}`,
        session,
        turnIndex,
        effectiveMode,
      ),
      intent: angle.intent,
      evidence: pickedEvidence,
    };
  }

  generateMockReport(session: InterviewSessionState): DiagnosticReport {
    const isEn = session.companyStyle === 'faang_en';
    const seniority = session.seniority ?? 'junior';
    const evaluatedTurns = session.turns.filter((t) => t.evaluation);
    const avgDepth =
      evaluatedTurns.length > 0
        ? evaluatedTurns.reduce((sum, t) => sum + (t.evaluation?.depthScore ?? 3), 0) /
          evaluatedTurns.length
        : 3;
    const baseScore = Math.min(92, Math.max(50, Math.round(45 + avgDepth * 9)));

    const firstTurn = session.turns[0];
    const secondTurn = session.turns[1] ?? firstTurn;
    const firstEv =
      firstTurn?.evidence ?? pickFallbackEvidence(session.repoAnalysis.indexedFiles, new Set()).evidence;
    const secondEv = secondTurn?.evidence ?? firstEv;

    const scoreToGrade = (s: number): 'S' | 'A' | 'B' | 'C' | 'D' =>
      s >= 90 ? 'S' : s >= 80 ? 'A' : s >= 70 ? 'B' : s >= 60 ? 'C' : 'D';
    const turnIndices = evaluatedTurns.map((t) => t.turnIndex);
    const codeDepth = Math.min(95, baseScore + 4);
    const edgeAndFault = Math.max(45, baseScore - 6);
    const concurrencyPerf = Math.max(45, baseScore - 3);
    const architecture = Math.min(95, baseScore + 2);
    const jdAlignment = Math.min(95, baseScore + 3);

    if (isEn) {
      return enrichDiagnosticReport(session, {
        overallScore: baseScore,
        dimensions: {
          codeDepth,
          edgeAndFault,
          concurrencyPerf,
          architecture,
          jdAlignment,
        },
        dimensionDetails: {
          codeDepth: {
            score: codeDepth,
            grade: scoreToGrade(codeDepth),
            evidenceTurns: turnIndices.slice(0, 2),
            rationale: `Solid understanding of the core path inside \`${firstEv.filePath}\`, with room to sharpen internal invariants and state transitions.`,
            improvementTip: 'Walk through the highlighted lines aloud, clarifying preconditions and return contracts before diving into optimizations.',
          },
          edgeAndFault: {
            score: edgeAndFault,
            grade: scoreToGrade(edgeAndFault),
            evidenceTurns: turnIndices.slice(0, 3),
            rationale: 'Happy-path logic is clear, though timeout thresholds, retry caps, and graceful degradation behavior lacked precision.',
            improvementTip: 'Prepare a 4-step failure playbook: timeout -> bounded retry -> typed error classification -> safe fallback.',
          },
          concurrencyPerf: {
            score: concurrencyPerf,
            grade: scoreToGrade(concurrencyPerf),
            evidenceTurns: turnIndices.slice(-2),
            rationale: 'Scaling and concurrency trade-offs under 10x traffic were mostly qualitative without latency or memory estimates.',
            improvementTip: 'Quantify time/space complexity and pair each optimization with P95 latency or cache hit-rate baselines.',
          },
          architecture: {
            score: architecture,
            grade: scoreToGrade(architecture),
            evidenceTurns: turnIndices.slice(0, 2),
            rationale: 'Current module boundaries were explained clearly, yet rejected alternatives and migration costs need sharper framing.',
            improvementTip: 'For every design decision, explicitly state: "We rejected Option B because ..., accepting the trade-off that ...".',
          },
          jdAlignment: {
            score: jdAlignment,
            grade: scoreToGrade(jdAlignment),
            evidenceTurns: turnIndices,
            rationale: `Responses aligned well with ${session.targetRole} expectations at the ${seniority} bar.`,
            improvementTip: 'Map the top 2 JD responsibilities to concrete code-grounded STAR stories with verifiable testability impact.',
          },
        },
        summary: `Completed the ${session.maxTurns}-turn English mock interview for ${session.owner}/${session.repo} (FAANG / English, ${seniority === 'intern' ? 'Intern / New Grad' : seniority === 'senior' ? 'Senior (3–5+ yrs)' : 'Junior (1–3 yrs)'}, demo mode). Switch to live model for deeper semantic review.`,
        strengths: [
          `Clear repository layout with ${session.repoAnalysis.indexedFiles.length} core modules indexed for code-grounded probing.`,
          `Anchored explanations to concrete source files such as \`${firstEv.filePath}\` with pragmatic engineering focus.`,
        ],
        blindSpots: [
          {
            title: 'Failure modes and degradation strategies need concrete thresholds',
            severity: 'high',
            analysis: `Answers around \`${firstEv.symbolName}\` focused on the happy path while leaving timeout caps, retries, and fallback behavior under-specified.`,
            suggestion: 'Prepare 3 failure drills (timeout, malformed input, concurrent write conflict) using Symptom -> Root Cause -> Mitigation -> Metric.',
            evidence: firstEv,
          },
          {
            title: 'Concurrency and 10x scaling trade-offs lack quantitative baselines',
            severity: 'medium',
            analysis: `Probing on \`${secondEv.filePath}\` stayed qualitative when projecting 10x–100x load growth and complexity limits.`,
            suggestion: 'Add reproducible benchmarks or cache hit-rate comparisons (before/after P95 latency, memory allocations, upstream calls).',
            evidence: secondEv,
          },
        ],
        starRewrites: [
          {
            title: `Hardened Core Module Reliability in ${session.repo}`,
            situation: `Core modules such as \`${firstEv.filePath}\` lacked strict boundary validation and deterministic fallback handling.`,
            task: 'Strengthen runtime resilience without breaking public API contracts.',
            action: `Refactored input validation and error boundaries around \`${firstEv.symbolName}\` and added offline unit tests.`,
            result: 'Lowered regression risk on critical paths and improved maintainability ([INSERT_REAL_METRIC]).',
            markdown: `- **${session.repo} Reliability Hardening**: Refactored validation and error boundaries around \`${firstEv.symbolName}\` in \`${firstEv.filePath}\`, adding offline unit tests to improve testability and reduce regressions ([INSERT_REAL_METRIC]).`,
          },
          {
            title: `Optimized Critical-Path Throughput in ${session.repo}`,
            situation: `Growing traffic placed redundant load on \`${secondEv.filePath}\` for ${session.targetRole} workloads.`,
            task: 'Identify bottlenecks and add low-cost caching and guardrails.',
            action: `Profiled \`${secondEv.symbolName}\` and introduced reusable caching plus explicit rate-limiting controls.`,
            result: 'Cut redundant upstream calls and stabilized tail latency under load ([INSERT_REAL_METRIC]).',
            markdown: `- **${session.repo} Performance Optimization**: Profiled \`${secondEv.symbolName}\` in \`${secondEv.filePath}\` and introduced caching and rate-limiting guardrails to stabilize tail latency ([INSERT_REAL_METRIC]).`,
          },
        ],
        englishStarRewrites: [
          {
            title: `Hardened Core Module Reliability in ${session.repo}`,
            situation: `Core modules such as \`${firstEv.filePath}\` lacked strict boundary validation and deterministic fallback handling.`,
            task: 'Strengthen runtime resilience without breaking public API contracts.',
            action: `Refactored input validation and error boundaries around \`${firstEv.symbolName}\` and added offline unit tests.`,
            result: 'Lowered regression risk on critical paths and improved maintainability ([INSERT_REAL_METRIC]).',
            markdown: `- **${session.repo} Reliability Hardening**: Refactored validation and error boundaries around \`${firstEv.symbolName}\` in \`${firstEv.filePath}\`, adding offline unit tests to improve testability and reduce regressions ([INSERT_REAL_METRIC]).`,
          },
          {
            title: `Optimized Critical-Path Throughput in ${session.repo}`,
            situation: `Growing traffic placed redundant load on \`${secondEv.filePath}\` for ${session.targetRole} workloads.`,
            task: 'Identify bottlenecks and add low-cost caching and guardrails.',
            action: `Profiled \`${secondEv.symbolName}\` and introduced reusable caching plus explicit rate-limiting controls.`,
            result: 'Cut redundant upstream calls and stabilized tail latency under load ([INSERT_REAL_METRIC]).',
            markdown: `- **${session.repo} Performance Optimization**: Profiled \`${secondEv.symbolName}\` in \`${secondEv.filePath}\` and introduced caching and rate-limiting guardrails to stabilize tail latency ([INSERT_REAL_METRIC]).`,
          },
        ],
      });
    }

    return enrichDiagnosticReport(session, {
      overallScore: baseScore,
      dimensions: {
        codeDepth,
        edgeAndFault,
        concurrencyPerf,
        architecture,
        jdAlignment,
      },
      dimensionDetails: {
        codeDepth: {
          score: codeDepth,
          grade: scoreToGrade(codeDepth),
          evidenceTurns: turnIndices.slice(0, 2),
          rationale: `对 \`${firstEv.filePath}\` 的核心实现路径有基本把握，但可更精确说明内部数据结构与状态流转。`,
          improvementTip: '复盘时对照高亮行号，逐行口述关键分支条件与返回值契约。',
        },
        edgeAndFault: {
          score: edgeAndFault,
          grade: scoreToGrade(edgeAndFault),
          evidenceTurns: turnIndices.slice(0, 3),
          rationale: '主流程表达较顺，但对依赖超时、非法输入和部分失败时的降级行为阐述不足。',
          improvementTip: '准备“超时阈值 → 重试上限 → 错误分类 → 兜底响应”四步故障剧本。',
        },
        concurrencyPerf: {
          score: concurrencyPerf,
          grade: scoreToGrade(concurrencyPerf),
          evidenceTurns: turnIndices.slice(-2),
          rationale: '对高并发竞态和百倍数据量下的复杂度变化偏定性描述，缺少量化估算。',
          improvementTip: '明确瓶颈函数的时间/空间复杂度，并补充缓存命中率或 P95 压测基线。',
        },
        architecture: {
          score: architecture,
          grade: scoreToGrade(architecture),
          evidenceTurns: turnIndices.slice(0, 2),
          rationale: '能说明现有模块划分，但缺少与其他备选方案（如推/拉、同步/异步）的权衡比较。',
          improvementTip: '每讲一个设计决策都补一句“当时放弃了方案 B，因为……代价是……”。',
        },
        jdAlignment: {
          score: jdAlignment,
          grade: scoreToGrade(jdAlignment),
          evidenceTurns: turnIndices,
          rationale: `回答围绕 ${session.targetRole} 岗位核心诉求展开，技术栈关键词匹配度良好。`,
          improvementTip: '结合 JD 中最靠前的 2 条职责，提前准备对应模块的可量化成果故事。',
        },
      },
      summary: `已完成 ${session.owner}/${session.repo} 的 ${session.maxTurns} 轮自适应模拟面试（当前为演示模式，配置真模型后可获得更深度的代码语义追问与评审）。`,
      strengths: [
        `核心项目结构清晰，已完成 ${session.repoAnalysis.indexedFiles.length} 个重点模块的符号索引。`,
        `能够针对真实代码位置（如 \`${firstEv.filePath}\`）展开解释，具备工程落地视角。`,
      ],
      blindSpots: [
        {
          title: '异常路径与降级策略阐述不够量化',
          severity: 'high',
          analysis: `围绕 \`${firstEv.symbolName}\` 的回答偏重主流程，缺少超时阈值、重试次数与故障降级后的用户可见行为。`,
          suggestion: '提前梳理 3 类高频故障（依赖超时、非法输入、并发冲突），用“现象→定位→兜底→指标”结构作答。',
          evidence: firstEv,
        },
        {
          title: '并发与性能边界缺少实测数据支撑',
          severity: 'medium',
          analysis: `在 \`${secondEv.filePath}\` 相关追问中，对规模放大 100 倍后的复杂度与瓶颈判断偏定性。`,
          suggestion: '补充关键路径的压测数据或缓存命中率对比（如优化前后 P95 耗时、API 调用次数变化）。',
          evidence: secondEv,
        },
      ],
      starRewrites: [
        {
          title: `${session.repo} 核心模块架构梳理与稳定性加固`,
          situation: `在 ${session.repo} 项目的 \`${firstEv.filePath}\` 等核心模块迭代中，缺乏统一的边界校验与故障降级规范。`,
          task: '在不破坏现有外部接口的前提下，提升核心链路的可维护性与异常容错能力。',
          action: `围绕 \`${firstEv.symbolName}\` 抽象输入校验与错误处理边界，补齐离线单元测试并收敛模块依赖。`,
          result: '核心路径缺陷回归成本明显降低，代码结构满足高内聚低耦合的工程规范（[填入实际指标]）。',
          markdown: `- **${session.repo} 核心模块稳定性加固**：针对 \`${firstEv.filePath}\` 边界校验不足问题，围绕 \`${firstEv.symbolName}\` 抽离统一校验与异常处理逻辑并补齐离线单测（[填入实际指标]）。`,
        },
        {
          title: `${session.repo} 关键路径性能与可观测性优化`,
          situation: `随着 ${session.targetRole} 场景下请求量增长，\`${secondEv.filePath}\` 所在路径面临重复计算与高延迟风险。`,
          task: '识别关键瓶颈并建立低成本的性能保护与监控机制。',
          action: `分析 \`${secondEv.symbolName}\` 调用链路，引入缓存复用、限流保护或并发控制策略并输出前后对比基线。`,
          result: '有效降低冗余开销并保障高负载下的服务稳定性（[填入实际 QPS / 延迟 / 命中率数据]）。',
          markdown: `- **${session.repo} 关键路径性能优化**：定位 \`${secondEv.filePath}\`（\`${secondEv.symbolName}\`）的冗余开销瓶颈，设计缓存复用与限流保护策略（[填入实际 QPS / 延迟 / 命中率数据]）。`,
        },
      ],
      englishStarRewrites: [
        {
          title: `Hardened Core Module Reliability in ${session.repo}`,
          situation: `Core modules such as \`${firstEv.filePath}\` lacked strict boundary validation and deterministic fallback handling.`,
          task: 'Strengthen runtime resilience without breaking public API contracts.',
          action: `Refactored input validation and error boundaries around \`${firstEv.symbolName}\` and added offline unit tests.`,
          result: 'Reduced regression risk on critical paths and improved maintainability ([INSERT_REAL_METRIC]).',
          markdown: `- **${session.repo} Reliability Hardening**: Refactored validation and error boundaries around \`${firstEv.symbolName}\` in \`${firstEv.filePath}\`, adding offline unit tests to lower regression risk ([INSERT_REAL_METRIC]).`,
        },
        {
          title: `Optimized Critical-Path Throughput in ${session.repo}`,
          situation: `Growing traffic placed redundant load on \`${secondEv.filePath}\` for ${session.targetRole} workloads.`,
          task: 'Identify bottlenecks and add low-cost caching and guardrails.',
          action: `Profiled \`${secondEv.symbolName}\` and introduced reusable caching plus strict rate-limiting controls.`,
          result: 'Cut redundant upstream calls and stabilized tail latency under load (fill in actual P95/QPS data).',
          markdown: `- **${session.repo} Performance Optimization**: Profiled \`${secondEv.symbolName}\` in \`${secondEv.filePath}\` and added caching and rate-limiting guardrails to cut redundant upstream overhead.`,
        },
      ],
    });
  }
}

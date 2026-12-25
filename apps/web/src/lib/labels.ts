import type { InterviewStrictness, LlmMode, TargetRole } from '@codegrill/shared';

export const ROLE_LABELS: Record<TargetRole, string> = {
  frontend: '前端开发',
  backend: '后端开发',
  fullstack: '全栈开发',
};

export const STRICTNESS_LABELS: Record<InterviewStrictness, string> = {
  gentle: '引导型',
  standard: '常规技术面',
  pressure: '压力深挖型',
};

export const LLM_MODE_LABELS: Record<LlmMode, string> = {
  live: '真模型',
  mock: '演示模式',
};

export const SEVERITY_LABELS: Record<'high' | 'medium' | 'low', string> = {
  high: '高风险',
  medium: '中风险',
  low: '低风险',
};

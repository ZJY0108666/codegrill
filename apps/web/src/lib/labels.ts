import type {
  CompanyStyle,
  InterviewMode,
  InterviewStrictness,
  LlmMode,
  Seniority,
  TargetRole,
} from '@codegrill/shared';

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

export const COMPANY_STYLE_LABELS: Record<CompanyStyle, string> = {
  general: '通用大厂',
  bytedance: '字节 · 底层深挖',
  ali_meituan: '阿里/美团 · 高并发',
  tencent: '腾讯 · 基础与设计',
  faang_en: '海外大厂英文面',
};

export const SENIORITY_LABELS: Record<Seniority, string> = {
  intern: '实习 / 校招',
  junior: '1–3 年',
  senior: '3–5 年资深',
};

export const INTERVIEW_MODE_LABELS: Record<InterviewMode, string> = {
  practice: '练习模式',
  realistic: '真实沉浸',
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

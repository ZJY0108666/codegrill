import type {
  CompanyStyle,
  HiringVerdict,
  HotspotCoverageStatus,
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

export const HOTSPOT_STATUS_LABELS: Record<HotspotCoverageStatus, string> = {
  mastered: '已掌握',
  partial: '部分覆盖',
  missed: '盲区待补',
};

export const HIRING_VERDICT_LABELS: Record<HiringVerdict, string> = {
  strong_hire: '强烈推荐',
  hire: '推荐录用',
  borderline: '待定 / 需补强',
  no_hire: '暂不推荐',
};

export const COMPANY_STYLE_LABELS_EN: Record<CompanyStyle, string> = {
  general: 'General Tech',
  bytedance: 'ByteDance · Deep Dive',
  ali_meituan: 'Alibaba / Meituan · High Scale',
  tencent: 'Tencent · Fundamentals & Design',
  faang_en: 'FAANG · English Interview',
};

export const SENIORITY_LABELS_EN: Record<Seniority, string> = {
  intern: 'Intern / New Grad',
  junior: '1–3 yrs (Mid)',
  senior: '3–5+ yrs (Senior)',
};

export const INTERVIEW_MODE_LABELS_EN: Record<InterviewMode, string> = {
  practice: 'Practice Mode',
  realistic: 'Realistic Mode',
};

export const SEVERITY_LABELS_EN: Record<'high' | 'medium' | 'low', string> = {
  high: 'High Risk',
  medium: 'Medium Risk',
  low: 'Low Risk',
};

export const HOTSPOT_STATUS_LABELS_EN: Record<HotspotCoverageStatus, string> = {
  mastered: 'Mastered',
  partial: 'Partial',
  missed: 'Missed',
};

export const HIRING_VERDICT_LABELS_EN: Record<HiringVerdict, string> = {
  strong_hire: 'Strong Hire',
  hire: 'Hire',
  borderline: 'Borderline',
  no_hire: 'No Hire',
};

export const DIMENSION_LABELS_EN: Record<
  'codeDepth' | 'edgeAndFault' | 'concurrencyPerf' | 'architecture' | 'jdAlignment',
  string
> = {
  codeDepth: 'Code Depth',
  edgeAndFault: 'Edge & Resilience',
  concurrencyPerf: 'Concurrency & Perf',
  architecture: 'Architecture & Trade-offs',
  jdAlignment: 'JD Alignment',
};

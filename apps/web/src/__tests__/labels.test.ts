import { describe, expect, it } from 'vitest';
import {
  COMPANY_STYLE_LABELS,
  INTERVIEW_MODE_LABELS,
  LLM_MODE_LABELS,
  ROLE_LABELS,
  SENIORITY_LABELS,
  SEVERITY_LABELS,
  STRICTNESS_LABELS,
} from '../lib/labels';

const CJK_REGEX = /[\u4e00-\u9fa5]/;

describe('Chinese UI label dictionaries', () => {
  it('maps every role, strictness, company style, seniority, mode, LLM mode, and severity key to non-empty Chinese labels', () => {
    expect(Object.keys(ROLE_LABELS).sort()).toEqual(['backend', 'frontend', 'fullstack']);
    expect(Object.keys(STRICTNESS_LABELS).sort()).toEqual(['gentle', 'pressure', 'standard']);
    expect(Object.keys(COMPANY_STYLE_LABELS).sort()).toEqual([
      'ali_meituan',
      'bytedance',
      'faang_en',
      'general',
      'tencent',
    ]);
    expect(Object.keys(SENIORITY_LABELS).sort()).toEqual(['intern', 'junior', 'senior']);
    expect(Object.keys(INTERVIEW_MODE_LABELS).sort()).toEqual(['practice', 'realistic']);
    expect(Object.keys(LLM_MODE_LABELS).sort()).toEqual(['live', 'mock']);
    expect(Object.keys(SEVERITY_LABELS).sort()).toEqual(['high', 'low', 'medium']);

    const allValues = [
      ...Object.values(ROLE_LABELS),
      ...Object.values(STRICTNESS_LABELS),
      ...Object.values(COMPANY_STYLE_LABELS),
      ...Object.values(SENIORITY_LABELS),
      ...Object.values(INTERVIEW_MODE_LABELS),
      ...Object.values(LLM_MODE_LABELS),
      ...Object.values(SEVERITY_LABELS),
    ];

    for (const label of allValues) {
      expect(label.trim().length).toBeGreaterThan(0);
      expect(CJK_REGEX.test(label)).toBe(true);
    }
  });
});

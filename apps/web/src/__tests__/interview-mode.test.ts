import { describe, expect, it } from 'vitest';
import { getWorkspaceVisibility, isRoundZeroPending } from '../lib/interview-mode';

describe('interview-mode helpers', () => {
  it('hides scores, rubric cards, hints, and signal chips in realistic mode', () => {
    expect(getWorkspaceVisibility('realistic')).toEqual({
      isRealistic: true,
      showTopAvgScore: false,
      showScoreToast: false,
      showTurnEvaluationCard: false,
      showProgressiveHints: false,
      showAnswerSignalChips: false,
    });

    for (const mode of ['practice', undefined] as const) {
      expect(getWorkspaceVisibility(mode)).toEqual({
        isRealistic: false,
        showTopAvgScore: true,
        showScoreToast: true,
        showTurnEvaluationCard: true,
        showProgressiveHints: true,
        showAnswerSignalChips: true,
      });
    }
  });

  it('detects pending Round-0 intro only when status is pending and no turns exist', () => {
    expect(isRoundZeroPending({ introStatus: 'pending', turns: [] })).toBe(true);
    expect(isRoundZeroPending({ introStatus: 'submitted', turns: [] })).toBe(false);
    expect(isRoundZeroPending({ introStatus: 'skipped', turns: [] })).toBe(false);
    expect(isRoundZeroPending({ introStatus: undefined, turns: [] })).toBe(false);
    expect(
      isRoundZeroPending({
        introStatus: 'pending',
        turns: [
          {
            turnIndex: 1,
            question: 'q',
            intent: 'i',
            evidence: { filePath: 'a.ts', symbolName: 'fn', startLine: 1, endLine: 5 },
            codeSnippet: '',
            isFollowUp: false,
          },
        ],
      }),
    ).toBe(false);
  });
});

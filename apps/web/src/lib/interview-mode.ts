import type { InterviewMode, InterviewSessionState } from '@codegrill/shared';

export interface WorkspaceVisibility {
  isRealistic: boolean;
  showTopAvgScore: boolean;
  showScoreToast: boolean;
  showTurnEvaluationCard: boolean;
  showProgressiveHints: boolean;
  showAnswerSignalChips: boolean;
}

export function getWorkspaceVisibility(mode?: InterviewMode): WorkspaceVisibility {
  const isRealistic = mode === 'realistic';
  return {
    isRealistic,
    showTopAvgScore: !isRealistic,
    showScoreToast: !isRealistic,
    showTurnEvaluationCard: !isRealistic,
    showProgressiveHints: !isRealistic,
    showAnswerSignalChips: !isRealistic,
  };
}

export function isRoundZeroPending(
  session: Pick<InterviewSessionState, 'introStatus' | 'turns'>,
): boolean {
  return session.introStatus === 'pending' && session.turns.length === 0;
}

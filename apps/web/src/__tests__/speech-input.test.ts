import { describe, expect, it } from 'vitest';
import {
  formatSpeechError,
  mergeSpeechTranscript,
  UNSUPPORTED_SPEECH_GUIDE,
} from '../lib/speech-input';

describe('speech-input helpers', () => {
  it('maps speech recognition error codes to clear Chinese guidance', () => {
    expect(UNSUPPORTED_SPEECH_GUIDE).toContain('Win+H');
    expect(formatSpeechError('not-allowed')).toContain('麦克风权限被拒绝');
    expect(formatSpeechError('service-not-allowed')).toContain('麦克风权限被拒绝');
    expect(formatSpeechError('no-speech')).toContain('未检测到人声');
    expect(formatSpeechError('audio-capture')).toContain('未检测到可用麦克风');
    expect(formatSpeechError('network')).toContain('网络');
    expect(formatSpeechError('aborted')).toBe('');
    expect(formatSpeechError('unknown-code')).toContain('语音识别暂时中断');
  });

  it('merges Chinese and English transcripts cleanly with maxLength cap', () => {
    expect(mergeSpeechTranscript('', '  先校验入参  ')).toBe('先校验入参');
    expect(mergeSpeechTranscript('先校验入参', '再写入缓存')).toBe('先校验入参再写入缓存');
    expect(mergeSpeechTranscript('useSWR', 'dedupingInterval')).toBe('useSWR dedupingInterval');
    expect(mergeSpeechTranscript('abc', 'defghi', 5)).toBe('abc d');
    expect(mergeSpeechTranscript('中文', '   ')).toBe('中文');
  });
});

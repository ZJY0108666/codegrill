import { describe, expect, it, vi } from 'vitest';
import {
  cancelSpeech,
  cleanTextForSpeech,
  isTtsSupported,
  resolveSpeechLang,
  speakText,
  type SpeechTtsEnv,
} from '../lib/speech-tts';

function createMockTtsEnv(voices: Array<{ lang: string; name: string }> = []) {
  const created: Array<{
    text: string;
    lang: string;
    rate: number;
    voice: { lang: string; name: string } | null;
    onstart: (() => void) | null;
    onend: (() => void) | null;
    onerror: (() => void) | null;
  }> = [];

  const speak = vi.fn((utterance: SpeechSynthesisUtterance) => {
    created.push(utterance as unknown as (typeof created)[number]);
  });
  const cancel = vi.fn();

  class FakeUtterance {
    text: string;
    lang = '';
    rate = 1;
    voice: SpeechSynthesisVoice | null = null;
    onstart: (() => void) | null = null;
    onend: (() => void) | null = null;
    onerror: (() => void) | null = null;
    constructor(text = '') {
      this.text = text;
    }
  }

  const env: SpeechTtsEnv = {
    speechSynthesis: {
      speak,
      cancel,
      getVoices: () => voices as unknown as SpeechSynthesisVoice[],
    },
    SpeechSynthesisUtterance: FakeUtterance as unknown as new (
      text?: string,
    ) => SpeechSynthesisUtterance,
  };

  return { env, speak, cancel, created };
}

describe('speech-tts helpers', () => {
  it('strips markdown formatting and fenced code blocks before speaking', () => {
    const raw = [
      '### 追问',
      '请看 `getCache` 与 [缓存文档](https://example.com) 的 **并发** 行为：',
      '```ts',
      'const map = new Map();',
      '```',
      '',
      '> 如果超时怎么兜底？',
    ].join('\n');

    const cleaned = cleanTextForSpeech(raw);
    expect(cleaned).not.toContain('```');
    expect(cleaned).not.toContain('const map');
    expect(cleaned).not.toContain('###');
    expect(cleaned).not.toContain('**');
    expect(cleaned).not.toContain('https://example.com');
    expect(cleaned).toContain('getCache');
    expect(cleaned).toContain('缓存文档');
    expect(cleaned).toContain('并发');
    expect(cleaned).toContain('如果超时怎么兜底？');
  });

  it('resolves speech language for faang_en, English prose, and Chinese/mixed text', () => {
    expect(resolveSpeechLang('任意文本', 'faang_en')).toBe('en-US');
    expect(
      resolveSpeechLang('Walk through how getCache avoids duplicate upstream requests.'),
    ).toBe('en-US');
    expect(resolveSpeechLang('请说明 src/cache.ts 里的 getCache 如何防止竞态？')).toBe('zh-CN');
    expect(resolveSpeechLang('Hi')).toBe('zh-CN');
  });

  it('cancels prior playback, selects matching voice, and fires callbacks', () => {
    const mock = createMockTtsEnv([
      { lang: 'zh-CN', name: 'ZH Voice' },
      { lang: 'en-US', name: 'EN Voice' },
    ]);
    const onStart = vi.fn();
    const onEnd = vi.fn();

    expect(isTtsSupported(mock.env)).toBe(true);
    const ok = speakText('How does `getCache` handle timeouts?', {
      companyStyle: 'faang_en',
      rate: 1.05,
      onStart,
      onEnd,
      env: mock.env,
    });

    expect(ok).toBe(true);
    expect(mock.cancel).toHaveBeenCalledTimes(1);
    expect(mock.speak).toHaveBeenCalledTimes(1);
    expect(mock.created[0]?.lang).toBe('en-US');
    expect(mock.created[0]?.rate).toBe(1.05);
    expect(mock.created[0]?.voice?.name).toBe('EN Voice');

    mock.created[0]?.onstart?.();
    mock.created[0]?.onend?.();
    expect(onStart).toHaveBeenCalledTimes(1);
    expect(onEnd).toHaveBeenCalledTimes(1);

    cancelSpeech(mock.env);
    expect(mock.cancel).toHaveBeenCalledTimes(2);
  });

  it('degrades safely when speechSynthesis is unavailable', () => {
    expect(isTtsSupported({})).toBe(false);
    expect(speakText('Hello world, testing fallback behavior.', { env: {} })).toBe(false);
    expect(() => cancelSpeech({})).not.toThrow();
    expect(() => cancelSpeech(undefined)).not.toThrow();
  });
});

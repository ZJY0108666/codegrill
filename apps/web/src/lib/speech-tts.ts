import type { CompanyStyle } from '@codegrill/shared';

export interface SpeechTtsEnv {
  speechSynthesis?: {
    speak: (utterance: SpeechSynthesisUtterance) => void;
    cancel: () => void;
    getVoices?: () => SpeechSynthesisVoice[];
  };
  SpeechSynthesisUtterance?: new (text?: string) => SpeechSynthesisUtterance;
}

export interface SpeakTextOptions {
  companyStyle?: CompanyStyle;
  rate?: number;
  onStart?: () => void;
  onEnd?: () => void;
  onError?: () => void;
  env?: SpeechTtsEnv;
}

const CJK_CHAR_REGEX = /[\u4e00-\u9fa5]/g;
const LATIN_CHAR_REGEX = /[A-Za-z]/g;
const MAX_SPEECH_CHARS = 1_200;

function resolveEnv(explicit?: SpeechTtsEnv): SpeechTtsEnv | undefined {
  if (explicit !== undefined) return explicit;
  if (typeof window === 'undefined') return undefined;
  return window as unknown as SpeechTtsEnv;
}

export function isTtsSupported(env?: SpeechTtsEnv): boolean {
  const target = resolveEnv(env);
  if (!target?.speechSynthesis || !target.SpeechSynthesisUtterance) {
    return false;
  }
  return (
    typeof target.speechSynthesis.speak === 'function' &&
    typeof target.speechSynthesis.cancel === 'function'
  );
}

export function cleanTextForSpeech(raw: string): string {
  const cleaned = raw
    // Drop fenced code blocks so TTS never drones through raw syntax.
    .replace(/```[\s\S]*?```/g, ' ')
    // Unwrap Markdown links to their readable label.
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    // Keep inline code identifiers readable without backticks.
    .replace(/`([^`]+)`/g, '$1')
    // Strip Markdown headings, quotes, list bullets, and emphasis markers.
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^>\s*/gm, '')
    .replace(/^\s*[-*+]\s+/gm, '')
    .replace(/(\*\*|__|~~|\*)/g, '')
    // Normalize whitespace and paragraph breaks into gentle pauses.
    .replace(/\r?\n{2,}/g, '。 ')
    .replace(/\s+/g, ' ')
    .trim();

  if (cleaned.length <= MAX_SPEECH_CHARS) {
    return cleaned;
  }
  return `${cleaned.slice(0, MAX_SPEECH_CHARS)}…`;
}

export function resolveSpeechLang(text: string, companyStyle?: CompanyStyle): 'en-US' | 'zh-CN' {
  if (companyStyle === 'faang_en') {
    return 'en-US';
  }
  const cjkCount = text.match(CJK_CHAR_REGEX)?.length ?? 0;
  const latinCount = text.match(LATIN_CHAR_REGEX)?.length ?? 0;
  if (cjkCount === 0 && latinCount >= 12) {
    return 'en-US';
  }
  return 'zh-CN';
}

export function cancelSpeech(env?: SpeechTtsEnv): void {
  const target = resolveEnv(env);
  if (!target?.speechSynthesis || typeof target.speechSynthesis.cancel !== 'function') {
    return;
  }
  try {
    target.speechSynthesis.cancel();
  } catch {
    // Ignore browser cancellation errors during teardown or inactive tabs.
  }
}

export function speakText(rawText: string, options?: SpeakTextOptions): boolean {
  const target = resolveEnv(options?.env);
  if (!isTtsSupported(target) || !target?.speechSynthesis || !target.SpeechSynthesisUtterance) {
    return false;
  }

  const text = cleanTextForSpeech(rawText);
  if (!text) {
    return false;
  }

  cancelSpeech(target);

  try {
    const utterance = new target.SpeechSynthesisUtterance(text);
    const lang = resolveSpeechLang(text, options?.companyStyle);
    utterance.lang = lang;
    utterance.rate = options?.rate ?? 1;

    const voices = target.speechSynthesis.getVoices?.() ?? [];
    const exactPrefix = lang.toLowerCase();
    const basePrefix = exactPrefix.split('-')[0] ?? exactPrefix;
    const matchedVoice =
      voices.find((v) => v.lang?.toLowerCase() === exactPrefix) ??
      voices.find((v) => v.lang?.toLowerCase().startsWith(basePrefix));
    if (matchedVoice) {
      utterance.voice = matchedVoice;
    }

    utterance.onstart = () => options?.onStart?.();
    utterance.onend = () => options?.onEnd?.();
    utterance.onerror = () => options?.onError?.();

    target.speechSynthesis.speak(utterance);
    return true;
  } catch {
    options?.onError?.();
    return false;
  }
}

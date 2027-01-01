export const QUESTION_META_DELIMITER = '<<<CODEGRILL_META>>>';

export interface ParsedStreamQuestionResult {
  protocol: 'two_stage' | 'json_fallback' | 'trailing_json_fallback' | 'unparsed';
  question: string;
  intent?: string;
  evidence?: unknown;
  rawText: string;
}

function stripMarkdownCodeFence(raw: string): string {
  const trimmed = raw.trim();
  const match = /^```(?:json)?\s*\r?\n?([\s\S]*?)\r?\n?```$/i.exec(trimmed);
  return match?.[1]?.trim() ?? trimmed;
}

function tryExtractJsonObject(raw: string): Record<string, unknown> | null {
  const cleaned = stripMarkdownCodeFence(raw);
  try {
    const parsed: unknown = JSON.parse(cleaned);
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start !== -1 && end > start) {
      try {
        const parsed: unknown = JSON.parse(cleaned.slice(start, end + 1));
        return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
          ? (parsed as Record<string, unknown>)
          : null;
      } catch {
        return null;
      }
    }
    return null;
  }
}

function tryExtractTrailingMetaJson(raw: string): {
  question: string;
  meta: Record<string, unknown>;
} | null {
  const trimmedEnd = raw.trimEnd();
  const cleanedEnd = trimmedEnd.endsWith('```')
    ? trimmedEnd.slice(0, -3).trimEnd()
    : trimmedEnd;

  const endIdx = cleanedEnd.lastIndexOf('}');
  if (endIdx === -1) return null;

  for (let i = endIdx; i >= 0; i -= 1) {
    if (cleanedEnd[i] !== '{') continue;
    const candidate = cleanedEnd.slice(i, endIdx + 1);
    try {
      const parsed: unknown = JSON.parse(candidate);
      if (
        typeof parsed === 'object' &&
        parsed !== null &&
        !Array.isArray(parsed) &&
        'evidence' in parsed
      ) {
        let prefix = cleanedEnd.slice(0, i).trimEnd();
        if (prefix.endsWith('```json')) {
          prefix = prefix.slice(0, -7).trimEnd();
        } else if (prefix.endsWith('```')) {
          prefix = prefix.slice(0, -3).trimEnd();
        }
        return {
          question: prefix.trim(),
          meta: parsed as Record<string, unknown>,
        };
      }
    } catch {
      // Keep scanning earlier '{' positions until we find a complete JSON object.
    }
  }

  return null;
}

function isJsonOrFenceStart(text: string): boolean {
  const trimmed = text.trimStart();
  return trimmed.startsWith('{') || trimmed.startsWith('```');
}

function toMetaFields(obj: Record<string, unknown>): {
  question?: string;
  intent?: string;
  evidence?: unknown;
} {
  return {
    ...(typeof obj.question === 'string' ? { question: obj.question.trim() } : {}),
    ...(typeof obj.intent === 'string' ? { intent: obj.intent.trim() } : {}),
    ...('evidence' in obj ? { evidence: obj.evidence } : {}),
  };
}

export class TwoStageQuestionStreamParser {
  private mode: 'question' | 'meta' | 'raw_json_fallback' = 'question';
  private pending = '';
  private metaBuffer = '';
  private fullRaw = '';
  private emittedQuestion = '';
  private readonly holdBackLength: number;

  constructor(
    private readonly onQuestionDelta: (delta: string) => void,
    private readonly delimiter: string = QUESTION_META_DELIMITER,
  ) {
    // Keep delimiter plus optional preceding CR/LF so neither a split delimiter nor its blank line leaks.
    this.holdBackLength = this.delimiter.length > 0 ? this.delimiter.length + 1 : 0;
  }

  getEmittedQuestion(): string {
    return this.emittedQuestion;
  }

  private emit(delta: string): void {
    if (!delta) return;
    this.emittedQuestion += delta;
    this.onQuestionDelta(delta);
  }

  push(delta: string): void {
    if (!delta) return;
    this.fullRaw += delta;

    if (this.mode === 'meta') {
      this.metaBuffer += delta;
      return;
    }

    if (this.mode === 'raw_json_fallback') {
      return;
    }

    this.pending += delta;

    if (this.delimiter.length > 0) {
      const delimIdx = this.pending.indexOf(this.delimiter);
      if (delimIdx !== -1) {
        const before = this.pending.slice(0, delimIdx);
        if (this.emittedQuestion.length === 0 && isJsonOrFenceStart(before)) {
          this.mode = 'raw_json_fallback';
          this.pending = '';
          return;
        }

        const trimmedBefore =
          this.emittedQuestion.length === 0
            ? before.trim()
            : before.replace(/[ \t\r\n]+$/, '');
        this.emit(trimmedBefore);

        this.metaBuffer = this.pending.slice(delimIdx + this.delimiter.length);
        this.pending = '';
        this.mode = 'meta';
        return;
      }
    }

    if (this.emittedQuestion.length === 0) {
      const trimmedStart = this.pending.trimStart();
      if (trimmedStart.length === 0) {
        return;
      }
      if (isJsonOrFenceStart(trimmedStart)) {
        this.mode = 'raw_json_fallback';
        this.pending = '';
        return;
      }
      // Wait if the stream only has 1-2 leading backticks so a split ```json fence won't leak.
      if (/^`{1,2}$/.test(trimmedStart)) {
        return;
      }
    }

    const safeLen = this.pending.length - this.holdBackLength;
    if (safeLen <= 0) return;

    let emitLen = safeLen;
    if (this.pending.length <= this.holdBackLength + 64) {
      while (emitLen > 0 && /[ \t\r\n]/.test(this.pending[emitLen - 1]!)) {
        emitLen -= 1;
      }
    }
    if (emitLen <= 0) return;

    const rawSlice = this.pending.slice(0, emitLen);
    this.pending = this.pending.slice(emitLen);

    const toEmit = this.emittedQuestion.length === 0 ? rawSlice.trimStart() : rawSlice;
    this.emit(toEmit);
  }

  finish(): ParsedStreamQuestionResult {
    if (this.mode === 'meta') {
      const metaObj = tryExtractJsonObject(this.metaBuffer);
      if (!metaObj) {
        return {
          protocol: 'unparsed',
          question: this.emittedQuestion.trim(),
          rawText: this.fullRaw,
        };
      }
      const fields = toMetaFields(metaObj);
      return {
        protocol: 'two_stage',
        question: this.emittedQuestion.trim() || fields.question || '',
        ...(fields.intent ? { intent: fields.intent } : {}),
        ...(fields.evidence !== undefined ? { evidence: fields.evidence } : {}),
        rawText: this.fullRaw,
      };
    }

    if (this.mode === 'raw_json_fallback' || isJsonOrFenceStart(this.fullRaw)) {
      const wholeJson = tryExtractJsonObject(this.fullRaw);
      if (wholeJson) {
        const fields = toMetaFields(wholeJson);
        if (fields.question || fields.evidence !== undefined) {
          return {
            protocol: 'json_fallback',
            question: fields.question ?? '',
            ...(fields.intent ? { intent: fields.intent } : {}),
            ...(fields.evidence !== undefined ? { evidence: fields.evidence } : {}),
            rawText: this.fullRaw,
          };
        }
      }
    }

    const trailing = tryExtractTrailingMetaJson(this.fullRaw);
    if (trailing) {
      const fields = toMetaFields(trailing.meta);
      return {
        protocol: 'trailing_json_fallback',
        question: trailing.question || fields.question || '',
        ...(fields.intent ? { intent: fields.intent } : {}),
        ...(fields.evidence !== undefined ? { evidence: fields.evidence } : {}),
        rawText: this.fullRaw,
      };
    }

    if (this.mode === 'question' && this.pending) {
      const leftover =
        this.emittedQuestion.length === 0 ? this.pending.trimStart() : this.pending;
      this.pending = '';
      this.emit(leftover);
    }

    return {
      protocol: 'unparsed',
      question: this.emittedQuestion.trim() || this.fullRaw.trim(),
      rawText: this.fullRaw,
    };
  }
}

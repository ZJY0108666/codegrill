export const STAR_PLACEHOLDER_REGEX =
  /\[(?:填入[^\]]+|补充[^\]]+|具体[^\]]+|insert[^\]]+|fill[^\]]+)\]/gi;

export type StarTextSegment =
  | { type: 'text'; value: string }
  | { type: 'placeholder'; index: number; raw: string; label: string };

export function splitStarSegments(text: string): StarTextSegment[] {
  const pattern = new RegExp(STAR_PLACEHOLDER_REGEX.source, 'gi');
  const segments: StarTextSegment[] = [];
  let lastIndex = 0;
  let placeholderIndex = 0;

  let match = pattern.exec(text);
  while (match !== null) {
    if (match.index > lastIndex) {
      segments.push({ type: 'text', value: text.slice(lastIndex, match.index) });
    }
    const raw = match[0];
    segments.push({
      type: 'placeholder',
      index: placeholderIndex,
      raw,
      label: raw.slice(1, -1),
    });
    placeholderIndex += 1;
    lastIndex = match.index + raw.length;
    match = pattern.exec(text);
  }

  if (lastIndex < text.length) {
    segments.push({ type: 'text', value: text.slice(lastIndex) });
  }
  return segments;
}

export function applyStarMetrics(text: string, values?: Record<number, string>): string {
  if (!values) return text;
  const pattern = new RegExp(STAR_PLACEHOLDER_REGEX.source, 'gi');
  let placeholderIndex = 0;
  return text.replace(pattern, (raw) => {
    const replacement = values[placeholderIndex]?.trim();
    placeholderIndex += 1;
    return replacement && replacement.length > 0 ? replacement : raw;
  });
}

export function toPlainResumeText(markdown: string, values?: Record<number, string>): string {
  const withMetrics = applyStarMetrics(markdown, values);
  return withMetrics
    .replace(/^\s*(?:[-*•])\s+/, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

export function joinAllStarsPlainText(
  stars: Array<{ markdown: string }>,
  getValues?: (idx: number) => Record<number, string> | undefined,
): string {
  return stars
    .map((star, idx) => `• ${toPlainResumeText(star.markdown, getValues?.(idx))}`)
    .join('\n');
}

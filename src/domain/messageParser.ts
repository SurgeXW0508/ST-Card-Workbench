export type MessageSegment =
  | { type: 'text'; content: string }
  | { type: 'code'; lang: string; content: string };

const FENCED_CODE_REGEX = /```([a-zA-Z0-9_+-]*)\r?\n([\s\S]*?)```/g;

/**
 * Splits message text into safe text and fenced code block segments for template
 * rendering without `v-html`.
 */
export function parseMessageSegments(rawText: string): MessageSegment[] {
  if (!rawText) return [];

  const segments: MessageSegment[] = [];
  let lastIndex = 0;

  FENCED_CODE_REGEX.lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = FENCED_CODE_REGEX.exec(rawText)) !== null) {
    if (match.index > lastIndex) {
      segments.push({
        type: 'text',
        content: rawText.slice(lastIndex, match.index),
      });
    }

    segments.push({
      type: 'code',
      lang: (match[1] || 'text').trim(),
      content: match[2].replace(/\r?\n$/, ''),
    });

    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < rawText.length) {
    segments.push({
      type: 'text',
      content: rawText.slice(lastIndex),
    });
  }

  return segments;
}

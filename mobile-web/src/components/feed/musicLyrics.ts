export type LyricLine = {
  timeSeconds: number;
  text: string;
};

const LRC_TIMESTAMP = /\[(\d{2}):(\d{2})(?:\.(\d{1,3}))?\]/g;
const LRC_TIMESTAMP_TEST = /\[\d{2}:\d{2}(?:\.\d{1,3})?\]/;

const toSeconds = (minutes: string, seconds: string, ms: string | undefined): number => {
  const parsedMinutes = Number.parseInt(minutes, 10);
  const parsedSeconds = Number.parseInt(seconds, 10);
  const parsedMs = ms ? Number.parseInt(ms.padEnd(3, "0"), 10) : 0;
  return parsedMinutes * 60 + parsedSeconds + parsedMs / 1000;
};

const normalizeInlineDualLanguage = (value: string): string => {
  const text = String(value || "").trim();
  if (!text) return "";

  // Some metadata stores original + translation on one line separated by thin spaces.
  // When scripts differ, split into two visual lines so they scroll/highlight together.
  const match = text.match(/^(.*?)[\u2000-\u200A\u202F\u205F\u3000]+(.*)$/);
  if (!match) return text;

  const left = match[1].trim();
  const right = match[2].trim();
  if (!left || !right) return text;

  const hasLatin = (segment: string) => /[A-Za-z]/.test(segment);
  const hasCjk = (segment: string) => /[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff]/.test(segment);
  const splitByLanguage =
    (hasLatin(left) && hasCjk(right)) || (hasCjk(left) && hasLatin(right));

  return splitByLanguage ? `${left}\n${right}` : text;
};

const mergeTimestampSiblings = (lines: LyricLine[]): LyricLine[] => {
  if (lines.length <= 1) return lines;

  const merged: LyricLine[] = [];
  for (const line of lines) {
    const previous = merged[merged.length - 1];
    if (previous && Math.abs(previous.timeSeconds - line.timeSeconds) < 0.001) {
      if (previous.text !== line.text) {
        const nextText = `${previous.text}\n${line.text}`;
        previous.text = nextText;
      }
      continue;
    }
    merged.push({ ...line });
  }
  return merged;
};

export const parseLyrics = (rawLyrics: string | null | undefined): LyricLine[] => {
  const normalized = String(rawLyrics || "").trim();
  if (!normalized) return [];

  const lines: LyricLine[] = [];
  const rows = normalized.split(/\r?\n/).map((row) => row.trim());
  const hasTimestamp = rows.some((row) => LRC_TIMESTAMP_TEST.test(row));

  if (!hasTimestamp) {
    return rows
      .filter(Boolean)
      .map((text, index) => ({
        timeSeconds: index * 4,
        text: normalizeInlineDualLanguage(text),
      }));
  }

  for (const row of rows) {
    const matches = Array.from(row.matchAll(LRC_TIMESTAMP));
    if (matches.length === 0) continue;
    const text = normalizeInlineDualLanguage(row.replace(LRC_TIMESTAMP, "").trim());
    if (!text) continue;
    for (const match of matches) {
      lines.push({
        timeSeconds: toSeconds(match[1], match[2], match[3]),
        text,
      });
    }
  }

  lines.sort((a, b) => a.timeSeconds - b.timeSeconds);
  return mergeTimestampSiblings(lines);
};

export const findCurrentLyricIndex = (
  lyrics: LyricLine[],
  playbackSeconds: number
): number => {
  if (lyrics.length === 0 || playbackSeconds < 0) return -1;
  for (let idx = lyrics.length - 1; idx >= 0; idx -= 1) {
    if (playbackSeconds >= lyrics[idx].timeSeconds) return idx;
  }
  return -1;
};

export const formatMediaTime = (seconds: number): string => {
  if (!Number.isFinite(seconds) || seconds <= 0) return "0:00";
  const minutes = Math.floor(seconds / 60);
  const remainder = Math.floor(seconds % 60);
  return `${minutes}:${String(remainder).padStart(2, "0")}`;
};

export interface LyricLine {
  time: number;
  timeMs: number;
  original: string;
  translation?: string;
}

/** Check whether a filename represents a FLAC audio file. */
export function isFlacFile(fileName: string | null | undefined): boolean {
  if (!fileName) return false;
  return fileName.toLowerCase().endsWith('.flac');
}

/** Detect whether a string contains CJK characters. */
export function containsCjk(text: string): boolean {
  return /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af]/.test(text);
}

/** Split lyric text into original and translated parts when both are present. */
export function splitLyricText(text: string): { original: string; translation?: string } {
  const trimmed = text.trim();
  if (!trimmed) return { original: '' };

  if (trimmed.includes('\n')) {
    const parts = trimmed
      .split(/\r?\n+/)
      .map((p) => p.trim())
      .filter(Boolean);
    if (parts.length <= 1) return { original: parts[0] ?? '' };
    return { original: parts[0], translation: parts.slice(1).join('\n') };
  }

  const firstCjkIndex = trimmed.search(/[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af]/);
  if (firstCjkIndex <= 0) return { original: trimmed };

  const original = trimmed.slice(0, firstCjkIndex).trim();
  const translation = trimmed.slice(firstCjkIndex).trim();
  if (!original || !translation) return { original: trimmed };
  return { original, translation };
}

/** Parse plain text or LRC-formatted lyrics into timed lyric lines. */
export function parseLyrics(lyricsText: string | null): LyricLine[] {
  if (!lyricsText) return [];

  const text = lyricsText.trim();
  if (!text) return [];

  const hasTimestamps = /\[\d{2}:\d{2}(?:\.\d{2,3})?\]/.test(text);
  if (!hasTimestamps) {
    return text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .map((line, index) => {
        const { original, translation } = splitLyricText(line);
        const timeMs = index * 4000;
        return { timeMs, time: timeMs / 1000, original, translation };
      });
  }

  const parsed: Array<{ timeMs: number; original: string; translation?: string }> = [];
  const timestampRegex = /\[(\d{2}):(\d{2})(?:\.(\d{2,3}))?\]/g;

  for (const rawLine of text.split(/\r?\n/)) {
    const matches = [...rawLine.matchAll(timestampRegex)];
    if (matches.length === 0) continue;

    const lineText = rawLine.replace(timestampRegex, '').trim();
    if (!lineText) continue;

    const { original, translation } = splitLyricText(lineText);

    for (const match of matches) {
      const minutes = parseInt(match[1], 10);
      const seconds = parseInt(match[2], 10);
      const ms = match[3] ? parseInt(match[3].padEnd(3, '0'), 10) : 0;
      const timeMs = minutes * 60 * 1000 + seconds * 1000 + ms;
      parsed.push({ timeMs, original, translation });
    }
  }

  parsed.sort((a, b) => a.timeMs - b.timeMs);

  const merged: LyricLine[] = [];
  for (const entry of parsed) {
    const last = merged[merged.length - 1];
    if (last && last.timeMs === entry.timeMs) {
      if (entry.translation) {
        last.original = entry.original || last.original;
        last.translation = entry.translation;
        continue;
      }

      if (!last.translation) {
        const lastLooksCjk = containsCjk(last.original);
        const entryLooksCjk = containsCjk(entry.original);

        if (entryLooksCjk && !lastLooksCjk) {
          last.translation = entry.original;
        } else if (!entryLooksCjk && lastLooksCjk) {
          last.translation = last.original;
          last.original = entry.original;
        } else {
          last.translation = entry.original;
        }
      }
      continue;
    }

    merged.push({
      timeMs: entry.timeMs,
      time: entry.timeMs / 1000,
      original: entry.original,
      translation: entry.translation,
    });
  }

  return merged.filter((l) => l.original || l.translation);
}

/** Find the lyric line that should be active for the current playback position. */
export function findCurrentLyricIndex(lyrics: LyricLine[], position: number): number {
  if (lyrics.length === 0) return -1;

  for (let i = lyrics.length - 1; i >= 0; i--) {
    if (position >= lyrics[i].time) {
      return i;
    }
  }
  return -1;
}

import {
  isFlacFile,
  containsCjk,
  splitLyricText,
  parseLyrics,
  findCurrentLyricIndex,
} from '../musicPlayerHelpers';

describe('musicPlayerHelpers', () => {
  it('isFlacFile detects .flac case-insensitively', () => {
    expect(isFlacFile('song.flac')).toBe(true);
    expect(isFlacFile('SONG.FLAC')).toBe(true);
    expect(isFlacFile('song.mp3')).toBe(false);
    expect(isFlacFile(null)).toBe(false);
  });

  it('containsCjk identifies CJK characters', () => {
    expect(containsCjk('hello world')).toBe(false);
    expect(containsCjk('hello 世界')).toBe(true);
    expect(containsCjk('こんにちは')).toBe(true);
  });

  it('splitLyricText handles inline bilingual text', () => {
    expect(splitLyricText('Hello 世界')).toEqual({
      original: 'Hello',
      translation: '世界',
    });

    expect(splitLyricText('世界 hello')).toEqual({
      original: '世界 hello',
    });
  });

  it('splitLyricText handles multi-line text', () => {
    expect(splitLyricText('Line 1\nLine 2\nLine 3')).toEqual({
      original: 'Line 1',
      translation: 'Line 2\nLine 3',
    });
  });

  it('parseLyrics parses plain text with estimated timing', () => {
    const lines = parseLyrics('First\nSecond');
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatchObject({ timeMs: 0, time: 0, original: 'First' });
    expect(lines[1]).toMatchObject({ timeMs: 4000, time: 4, original: 'Second' });
  });

  it('parseLyrics parses LRC timestamps and milliseconds', () => {
    const lines = parseLyrics('[00:01.50]Hello\n[00:05.000]World');
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatchObject({ timeMs: 1500, time: 1.5, original: 'Hello' });
    expect(lines[1]).toMatchObject({ timeMs: 5000, time: 5, original: 'World' });
  });

  it('parseLyrics merges duplicate timestamps for bilingual lines', () => {
    const lines = parseLyrics('[00:10.00]Hello\n[00:10.00]你好');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      timeMs: 10000,
      original: 'Hello',
      translation: '你好',
    });
  });

  it('parseLyrics handles reverse duplicate order (CJK first)', () => {
    const lines = parseLyrics('[00:12.00]你好\n[00:12.00]Hello');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      timeMs: 12000,
      original: 'Hello',
      translation: '你好',
    });
  });

  it('findCurrentLyricIndex returns active index by playback position', () => {
    const lyrics = [
      { time: 1, timeMs: 1000, original: 'a' },
      { time: 3, timeMs: 3000, original: 'b' },
      { time: 5, timeMs: 5000, original: 'c' },
    ];

    expect(findCurrentLyricIndex([], 2)).toBe(-1);
    expect(findCurrentLyricIndex(lyrics, 0.5)).toBe(-1);
    expect(findCurrentLyricIndex(lyrics, 3)).toBe(1);
    expect(findCurrentLyricIndex(lyrics, 4.9)).toBe(1);
    expect(findCurrentLyricIndex(lyrics, 5)).toBe(2);
  });
});

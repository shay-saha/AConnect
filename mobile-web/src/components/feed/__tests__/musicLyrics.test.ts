import {
  findCurrentLyricIndex,
  formatMediaTime,
  parseLyrics,
} from "@/components/feed/musicLyrics";

describe("musicLyrics", () => {
  it("parses timestamped LRC lyrics into sorted lines", () => {
    const lines = parseLyrics(
      "[00:10.00]Second line\n[00:03.50]First line\n[00:16]Third line"
    );

    expect(lines).toEqual([
      { timeSeconds: 3.5, text: "First line" },
      { timeSeconds: 10, text: "Second line" },
      { timeSeconds: 16, text: "Third line" },
    ]);
  });

  it("falls back to synthetic timings when no timestamps are present", () => {
    const lines = parseLyrics("Line A\nLine B\nLine C");

    expect(lines).toEqual([
      { timeSeconds: 0, text: "Line A" },
      { timeSeconds: 4, text: "Line B" },
      { timeSeconds: 8, text: "Line C" },
    ]);
  });

  it("finds the active lyric line based on playback time", () => {
    const lines = [
      { timeSeconds: 0, text: "A" },
      { timeSeconds: 6, text: "B" },
      { timeSeconds: 12, text: "C" },
    ];

    expect(findCurrentLyricIndex(lines, -1)).toBe(-1);
    expect(findCurrentLyricIndex(lines, 0.1)).toBe(0);
    expect(findCurrentLyricIndex(lines, 6.2)).toBe(1);
    expect(findCurrentLyricIndex(lines, 20)).toBe(2);
  });

  it("returns -1 when playback is before the first timed line", () => {
    const lines = [{ timeSeconds: 5, text: "A" }];
    expect(findCurrentLyricIndex(lines, 1)).toBe(-1);
  });

  it("formats media time as m:ss", () => {
    expect(formatMediaTime(0)).toBe("0:00");
    expect(formatMediaTime(9.9)).toBe("0:09");
    expect(formatMediaTime(75.2)).toBe("1:15");
  });

  it("splits inline dual-language lyrics into two visual lines", () => {
    const lines = parseLyrics(
      "[00:12.00]When I was young I'd listen to the radio 我还年轻的时候， 喜欢听收音机"
    );

    expect(lines).toEqual([
      {
        timeSeconds: 12,
        text: "When I was young I'd listen to the radio\n我还年轻的时候， 喜欢听收音机",
      },
    ]);
  });

  it("merges same-timestamp original and translation as one highlighted lyric unit", () => {
    const lines = parseLyrics("[00:08.00]Hello world\n[00:08.00]你好，世界");

    expect(lines).toEqual([
      {
        timeSeconds: 8,
        text: "Hello world\n你好，世界",
      },
    ]);
    expect(findCurrentLyricIndex(lines, 8.2)).toBe(0);
  });
});

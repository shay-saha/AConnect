import { FAMOUS_SAYINGS, pickNextSayingIndex } from "@/lib/welcome/sayings";

describe("sayings", () => {
  it("contains the configured set of sayings", () => {
    expect(FAMOUS_SAYINGS).toHaveLength(5);
  });

  it("returns 0 for a single item set", () => {
    expect(
      pickNextSayingIndex({
        previousIndex: null,
        total: 1,
      })
    ).toBe(0);
  });

  it("avoids repeating the previous index when random picks the same value", () => {
    const next = pickNextSayingIndex({
      previousIndex: 2,
      total: 5,
      random: () => 0.4,
    });
    expect(next).toBe(3);
  });

  it("returns random candidate when no previous index is available", () => {
    const next = pickNextSayingIndex({
      previousIndex: null,
      total: 5,
      random: () => 0.6,
    });
    expect(next).toBe(3);
  });
});

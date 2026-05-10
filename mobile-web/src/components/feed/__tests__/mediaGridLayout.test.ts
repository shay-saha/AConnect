import {
  getHiddenImageCount,
  getImageGridLayout,
  getVisibleImageCount,
} from "@/components/feed/mediaGridLayout";

describe("mediaGridLayout", () => {
  it("maps image count to the expected layout strategy", () => {
    expect(getImageGridLayout(0)).toBeNull();
    expect(getImageGridLayout(1)).toBe("single");
    expect(getImageGridLayout(2)).toBe("two");
    expect(getImageGridLayout(3)).toBe("three");
    expect(getImageGridLayout(4)).toBe("fourPlus");
    expect(getImageGridLayout(9)).toBe("fourPlus");
  });

  it("caps visible images at 4 and reports hidden count", () => {
    expect(getVisibleImageCount(0)).toBe(0);
    expect(getVisibleImageCount(3)).toBe(3);
    expect(getVisibleImageCount(4)).toBe(4);
    expect(getVisibleImageCount(6)).toBe(4);

    expect(getHiddenImageCount(2)).toBe(0);
    expect(getHiddenImageCount(4)).toBe(0);
    expect(getHiddenImageCount(5)).toBe(1);
    expect(getHiddenImageCount(9)).toBe(5);
  });
});

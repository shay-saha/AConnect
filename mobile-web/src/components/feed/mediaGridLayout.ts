export type ImageGridLayout = "single" | "two" | "three" | "fourPlus";

export const getImageGridLayout = (count: number): ImageGridLayout | null => {
  if (count <= 0) return null;
  if (count === 1) return "single";
  if (count === 2) return "two";
  if (count === 3) return "three";
  return "fourPlus";
};

export const getVisibleImageCount = (count: number): number => {
  if (count <= 0) return 0;
  return Math.min(count, 4);
};

export const getHiddenImageCount = (count: number): number => {
  if (count <= 4) return 0;
  return count - 4;
};

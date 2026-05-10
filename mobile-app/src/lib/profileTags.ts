import { normalizeMemberType } from "./memberType";

export interface ParsedProfileTags {
  interests: string[];
  hasAlumniBadge: boolean;
  hasStudentTag: boolean;
}

/**
 * Collapse repeated whitespace while preserving the original tag text.
 */
const normalizeSpacing = (value: string) => value.trim().replace(/\s+/g, " ");

/**
 * Build a case-insensitive lookup key for profile tags.
 */
const toTagKey = (value: string) => normalizeSpacing(value).toLowerCase();

/**
 * Separate interest tags from member-type markers on a profile.
 */
export const parseProfileTags = (
  input: unknown,
  memberType?: string | null
): ParsedProfileTags => {
  const normalizedMemberType = normalizeMemberType(memberType);
  if (!Array.isArray(input)) {
    return {
      interests: [],
      hasAlumniBadge: normalizedMemberType === "alumni",
      hasStudentTag: normalizedMemberType === "student",
    };
  }

  const interests: string[] = [];
  const seenInterestKeys = new Set<string>();
  let hasAlumniBadge = normalizedMemberType === "alumni";
  let hasStudentTag = normalizedMemberType === "student";

  for (const value of input) {
    if (typeof value !== "string") continue;

    const cleaned = normalizeSpacing(value);
    if (!cleaned) continue;

    const key = toTagKey(cleaned);
    if (normalizeMemberType(key) === "alumni") {
      hasAlumniBadge = true;
      continue;
    }
    if (normalizeMemberType(key) === "student") {
      hasStudentTag = true;
      continue;
    }

    if (seenInterestKeys.has(key)) continue;
    seenInterestKeys.add(key);
    interests.push(cleaned);
  }

  return { interests, hasAlumniBadge, hasStudentTag };
};

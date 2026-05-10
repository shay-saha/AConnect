import { normalizeMemberType } from "@/lib/memberType";

export type ParsedProfileTags = {
  interests: string[];
  hasAlumniBadge: boolean;
};

const ALUMNI_MARKERS = new Set(["alumni", "alumni_badge", "badge_alumni"]);
const STUDENT_MARKERS = new Set(["student"]);

const toTitle = (value: string): string => {
  return value
    .replace(/[_-]+/g, " ")
    .trim()
    .split(/\s+/)
    .map((part) =>
      part.length === 0 ? part : `${part[0].toUpperCase()}${part.slice(1)}`
    )
    .join(" ");
};

export const parseProfileTags = (
  tags?: string[] | null,
  memberType?: string | null
): ParsedProfileTags => {
  const normalizedMemberType = normalizeMemberType(memberType);
  if (!Array.isArray(tags)) {
    return { interests: [], hasAlumniBadge: normalizedMemberType === "alumni" };
  }

  const hasAlumniBadge =
    normalizedMemberType === "alumni" ||
    tags.some((tag) => ALUMNI_MARKERS.has(String(tag).toLowerCase().trim()));

  const interests = tags
    .filter((tag) => {
      const normalizedTag = String(tag).toLowerCase().trim();
      return !ALUMNI_MARKERS.has(normalizedTag) && !STUDENT_MARKERS.has(normalizedTag);
    })
    .map((tag) => toTitle(String(tag)));

  return { interests, hasAlumniBadge };
};

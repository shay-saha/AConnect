export type MemberType = "student" | "alumni";

const MEMBER_TYPES = new Set<MemberType>(["student", "alumni"]);

/**
 * Normalize unknown input into a supported member type value.
 */
export const normalizeMemberType = (value: unknown): MemberType | null => {
  if (typeof value !== "string") return null;
  const normalized = value.trim().toLowerCase();
  return MEMBER_TYPES.has(normalized as MemberType)
    ? (normalized as MemberType)
    : null;
};

/**
 * Check whether an input resolves to the alumni member type.
 */
export const isAlumniMemberType = (value: unknown): boolean =>
  normalizeMemberType(value) === "alumni";

/**
 * Determine alumni status from the profile's explicit member type or tags.
 */
export const isAlumniProfile = (profile: {
  memberType?: unknown;
  tags?: unknown;
} | null | undefined): boolean => {
  const normalizedMemberType = normalizeMemberType(profile?.memberType);
  if (normalizedMemberType === "alumni") return true;
  if (normalizedMemberType === "student") return false;

  if (!Array.isArray(profile?.tags)) return false;
  return profile.tags.some((value) => normalizeMemberType(value) === "alumni");
};

/**
 * Split a mixed tag list into the canonical member type and remaining tags.
 */
export const splitMemberTypeAndTags = (
  values: Iterable<string>
): { memberType: MemberType | null; tags: string[] } => {
  const tags: string[] = [];
  const seenTags = new Set<string>();
  let memberType: MemberType | null = null;

  for (const value of values) {
    const trimmed = String(value || "").trim();
    if (!trimmed) continue;

    const normalizedMemberType = normalizeMemberType(trimmed);
    if (normalizedMemberType) {
      memberType = normalizedMemberType;
      continue;
    }

    const dedupeKey = trimmed.toLowerCase();
    if (seenTags.has(dedupeKey)) continue;
    seenTags.add(dedupeKey);
    tags.push(trimmed);
  }

  return { memberType, tags };
};

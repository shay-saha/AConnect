export type MemberType = "student" | "alumni";

const MEMBER_TYPES = new Set<MemberType>(["student", "alumni"]);

export const normalizeMemberType = (value: unknown): MemberType | null => {
  if (typeof value !== "string") return null;
  const normalized = value.trim().toLowerCase();
  return MEMBER_TYPES.has(normalized as MemberType)
    ? (normalized as MemberType)
    : null;
};

export const isAlumniMemberType = (value: unknown): boolean =>
  normalizeMemberType(value) === "alumni";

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

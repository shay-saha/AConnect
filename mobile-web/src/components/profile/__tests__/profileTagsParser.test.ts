import { parseProfileTags } from "@/lib/profileTags";

describe("profileTagsParser", () => {
  it("parses interests and alumni badge from tags", () => {
    const parsed = parseProfileTags(["web_dev", "ai_ml", "alumni_badge"]);
    expect(parsed.hasAlumniBadge).toBe(true);
    expect(parsed.interests).toEqual(["Web Dev", "Ai Ml"]);
  });

  it("uses memberType for alumni badge and keeps role out of interests", () => {
    const parsed = parseProfileTags(["web_dev", "student"], "alumni");
    expect(parsed.hasAlumniBadge).toBe(true);
    expect(parsed.interests).toEqual(["Web Dev"]);
  });

  it("returns empty defaults when tags are missing", () => {
    const parsed = parseProfileTags(undefined);
    expect(parsed.hasAlumniBadge).toBe(false);
    expect(parsed.interests).toEqual([]);
  });

  it("recognizes alternate alumni marker values", () => {
    const parsed = parseProfileTags(["badge_alumni", "cyber_security"]);
    expect(parsed.hasAlumniBadge).toBe(true);
    expect(parsed.interests).toEqual(["Cyber Security"]);
  });
});

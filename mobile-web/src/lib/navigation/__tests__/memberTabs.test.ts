import {
  getActiveMemberTab,
  resolveAuthenticatedRoute,
  shouldShowMemberTabs,
} from "@/lib/navigation/memberTabs";

describe("memberTabs", () => {
  it("routes authenticated users with membership to feed", () => {
    expect(resolveAuthenticatedRoute(true)).toBe("/feed");
  });

  it("routes authenticated users without membership to join", () => {
    expect(resolveAuthenticatedRoute(false)).toBe("/join");
  });

  it("maps main member routes to tabs", () => {
    expect(getActiveMemberTab("/feed")).toBe("feed");
    expect(getActiveMemberTab("/groups")).toBe("group");
    expect(getActiveMemberTab("/friends")).toBe("friends");
    expect(getActiveMemberTab("/profile")).toBeNull();
  });

  it("hides tabs for non-main routes", () => {
    expect(getActiveMemberTab("/profile/edit")).toBeNull();
    expect(getActiveMemberTab("/group/abc123")).toBeNull();
    expect(getActiveMemberTab("/chat/dm_u1_u2")).toBeNull();
    expect(shouldShowMemberTabs("/join")).toBe(false);
  });
});

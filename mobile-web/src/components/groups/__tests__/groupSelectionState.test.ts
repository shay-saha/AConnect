import {
  getInitialSelectedGroupId,
  normalizePastGroups,
  selectGroupById,
  type ShuffleGroupSummary,
} from "@/components/groups/groupSelectionState";

describe("groupSelectionState", () => {
  const activeGroup: ShuffleGroupSummary = {
    $id: "g-active",
    roundNumber: 8,
    active: true,
    members: ["u1", "u2"],
  };

  const pastGroups: ShuffleGroupSummary[] = [
    { $id: "g-old", roundNumber: 2, active: false, members: [] },
    { $id: "g-newer", roundNumber: 7, active: false, members: [] },
  ];

  it("sorts past groups by round descending", () => {
    const sorted = normalizePastGroups(pastGroups);
    expect(sorted.map((group) => group.$id)).toEqual(["g-newer", "g-old"]);
  });

  it("prefers active group as initial selection", () => {
    const selectedId = getInitialSelectedGroupId({
      activeGroup,
      pastGroups,
    });
    expect(selectedId).toBe("g-active");
  });

  it("falls back to newest past group when active group is absent", () => {
    const selectedId = getInitialSelectedGroupId({
      activeGroup: null,
      pastGroups,
    });
    expect(selectedId).toBe("g-newer");
  });

  it("selects group by id from active or past collections", () => {
    expect(selectGroupById("g-active", activeGroup, pastGroups)?.$id).toBe("g-active");
    expect(selectGroupById("g-old", activeGroup, pastGroups)?.$id).toBe("g-old");
    expect(selectGroupById("missing", activeGroup, pastGroups)).toBeNull();
  });
});

export type ShuffleGroupSummary = {
  $id: string;
  roundNumber?: number;
  active?: boolean;
  members?: string[];
  $createdAt?: string;
};

const byRoundDesc = (left: ShuffleGroupSummary, right: ShuffleGroupSummary): number => {
  return (right.roundNumber || 0) - (left.roundNumber || 0);
};

export const normalizePastGroups = (groups: ShuffleGroupSummary[]): ShuffleGroupSummary[] => {
  return [...groups].sort(byRoundDesc);
};

export const getInitialSelectedGroupId = (input: {
  activeGroup: ShuffleGroupSummary | null;
  pastGroups: ShuffleGroupSummary[];
}): string | null => {
  if (input.activeGroup?.$id) return input.activeGroup.$id;
  const sortedPast = normalizePastGroups(input.pastGroups);
  return sortedPast[0]?.$id || null;
};

export const selectGroupById = (
  groupId: string | null,
  activeGroup: ShuffleGroupSummary | null,
  pastGroups: ShuffleGroupSummary[]
): ShuffleGroupSummary | null => {
  if (!groupId) return null;
  if (activeGroup?.$id === groupId) return activeGroup;
  return pastGroups.find((group) => group.$id === groupId) || null;
};

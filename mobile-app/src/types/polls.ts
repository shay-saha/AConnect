export type PollResultsVisibility = "after_vote" | "always" | "after_close";

export interface PollData {
  postId: string;
  communityId: string;
  authorId: string;
  title: string;
  options: string[];
  voteCounts: number[];
  totalVotes: number;
  resultsVisibility: PollResultsVisibility;
  allowUnvote: boolean;
  closesAt?: string | null;
}

export interface PollVoteDoc {
  $id: string;
  postId: string;
  communityId: string;
  userId: string;
  optionIndex: number;
}

export interface PollFeedState {
  pollsByPostId: Record<string, PollData>;
  userVotesByPostId: Record<string, number | null>;
}

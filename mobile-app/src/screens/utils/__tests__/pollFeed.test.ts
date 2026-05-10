import {
  applyPollVoteSnapshot,
  buildPollFeedState,
  computeOptimisticPollVote,
  isPollClosed,
  shouldShowPollResults,
} from "../pollFeed";

describe("pollFeed utils", () => {
  const posts = [
    { $id: "post_poll_1" },
    { $id: "post_article_1" },
  ];

  it("builds poll feed state from poll + vote docs", () => {
    const state = buildPollFeedState({
      posts,
      pollDocs: [{
        $id: "post_poll_1",
        communityId: "community_1",
        authorId: "admin_1",
        title: "Favorite stack?",
        options: ["Node", "Go"],
        voteCounts: [2, 1],
        totalVotes: 3,
        resultsVisibility: "after_vote",
        allowUnvote: true,
      }],
      voteDocs: [{
        $id: "post_poll_1_user_1",
        postId: "post_poll_1",
        communityId: "community_1",
        userId: "user_1",
        optionIndex: 0,
      }],
    });

    expect(state.pollsByPostId.post_poll_1).toBeTruthy();
    expect(state.userVotesByPostId.post_poll_1).toBe(0);
    expect(state.pollsByPostId.post_poll_1.voteCounts).toEqual([2, 1]);
  });

  it("handles optimistic vote create, switch and unvote", () => {
    const poll = {
      postId: "post_poll_1",
      communityId: "community_1",
      authorId: "admin_1",
      title: "Favorite stack?",
      options: ["Node", "Go"],
      voteCounts: [2, 1],
      totalVotes: 3,
      resultsVisibility: "after_vote" as const,
      allowUnvote: true,
      closesAt: null,
    };

    const createVote = computeOptimisticPollVote({
      poll,
      currentSelection: null,
      tappedIndex: 1,
    });
    expect(createVote.nextSelection).toBe(1);
    expect(createVote.nextPoll.voteCounts).toEqual([2, 2]);
    expect(createVote.nextPoll.totalVotes).toBe(4);

    const switchVote = computeOptimisticPollVote({
      poll,
      currentSelection: 0,
      tappedIndex: 1,
    });
    expect(switchVote.nextSelection).toBe(1);
    expect(switchVote.nextPoll.voteCounts).toEqual([1, 2]);
    expect(switchVote.nextPoll.totalVotes).toBe(3);

    const unvote = computeOptimisticPollVote({
      poll,
      currentSelection: 1,
      tappedIndex: 1,
    });
    expect(unvote.nextSelection).toBeNull();
    expect(unvote.nextPoll.voteCounts).toEqual([2, 0]);
    expect(unvote.nextPoll.totalVotes).toBe(2);
  });

  it("applies authoritative snapshot and visibility rules", () => {
    const poll = {
      postId: "post_poll_1",
      communityId: "community_1",
      authorId: "admin_1",
      title: "Favorite stack?",
      options: ["Node", "Go"],
      voteCounts: [0, 0],
      totalVotes: 0,
      resultsVisibility: "after_vote" as const,
      allowUnvote: true,
      closesAt: null,
    };

    const snapshot = applyPollVoteSnapshot({
      poll,
      selectedOptionIndex: 0,
      voteCounts: [5, 3],
      totalVotes: 8,
    });

    expect(snapshot.selectedOptionIndex).toBe(0);
    expect(snapshot.poll.voteCounts).toEqual([5, 3]);
    expect(snapshot.poll.totalVotes).toBe(8);

    expect(shouldShowPollResults(snapshot.poll, null)).toBe(false);
    expect(shouldShowPollResults(snapshot.poll, 0)).toBe(true);
  });

  it("uses close time for closed-state and after_close visibility", () => {
    const now = Date.now();
    const closedPoll = {
      postId: "post_poll_1",
      communityId: "community_1",
      authorId: "admin_1",
      title: "Favorite stack?",
      options: ["Node", "Go"],
      voteCounts: [5, 3],
      totalVotes: 8,
      resultsVisibility: "after_close" as const,
      allowUnvote: true,
      closesAt: new Date(now - 10_000).toISOString(),
    };
    const openPoll = {
      ...closedPoll,
      closesAt: new Date(now + 10_000).toISOString(),
    };

    expect(isPollClosed(closedPoll, now)).toBe(true);
    expect(isPollClosed(openPoll, now)).toBe(false);
    expect(shouldShowPollResults(closedPoll, null)).toBe(true);
    expect(shouldShowPollResults(openPoll, null)).toBe(false);
  });
});

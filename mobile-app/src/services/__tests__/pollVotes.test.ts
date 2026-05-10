const mockCreateExecution = jest.fn();

jest.mock("../../lib/appwrite", () => ({
  functions: {
    createExecution: (...args: unknown[]) => mockCreateExecution(...args),
  },
  POLL_VOTE_FUNCTION_ID: "poll_vote_func",
}));

import { submitPollVote } from "../pollVotes";

/**
 * Verify poll vote submissions normalize function responses correctly.
 */
describe("submitPollVote", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("executes poll_vote function and parses snapshot", async () => {
    mockCreateExecution.mockResolvedValueOnce({
      responseBody: JSON.stringify({
        ok: true,
        postId: "post_1",
        selectedOptionIndex: 1,
        voteCounts: [2, 5],
        totalVotes: 7,
      }),
    });

    const result = await submitPollVote("post_1", 1);

    expect(mockCreateExecution).toHaveBeenCalledWith({
      functionId: "poll_vote_func",
      body: JSON.stringify({ action: "submitVote", postId: "post_1", optionIndex: 1 }),
      async: false,
    });

    expect(result).toEqual({
      postId: "post_1",
      selectedOptionIndex: 1,
      voteCounts: [2, 5],
      totalVotes: 7,
    });
  });

  it("throws when function reports failure", async () => {
    mockCreateExecution.mockResolvedValueOnce({
      responseBody: JSON.stringify({
        ok: false,
        error: "not allowed",
      }),
    });

    await expect(submitPollVote("post_1", 0)).rejects.toThrow("not allowed");
  });

  it("falls back to safe defaults for malformed response payload", async () => {
    mockCreateExecution.mockResolvedValueOnce({
      responseBody: "not-json",
    });

    const result = await submitPollVote("post_1", null);

    expect(result).toEqual({
      postId: "post_1",
      selectedOptionIndex: null,
      voteCounts: [],
      totalVotes: 0,
    });
  });
});

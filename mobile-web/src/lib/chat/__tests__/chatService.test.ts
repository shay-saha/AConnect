import {
  fetchConversationMessages,
  sendTextMessage,
  submitMessageReport,
  subscribeToConversationMessages,
} from "@/lib/chat/chatService";

jest.mock("@/lib/appwrite", () => ({
  client: {
    subscribe: jest.fn(),
  },
  functions: {
    createExecution: jest.fn(),
  },
  databases: {
    createDocument: jest.fn(),
    listDocuments: jest.fn(),
  },
  SUBMIT_REPORT_FUNCTION_ID: "submit_report",
  ID: {
    unique: jest.fn(() => "msg-1"),
  },
  Query: {
    equal: jest.fn((field: string, value: string) => ({ field, value })),
    orderAsc: jest.fn((field: string) => ({ orderAsc: field })),
    limit: jest.fn((value: number) => ({ limit: value })),
  },
}));

jest.mock("@/lib/collections", () => ({
  DATABASE_ID: "db-id",
  MESSAGES_COLLECTION_ID: "messages",
}));

const {
  client: { subscribe: mockSubscribe },
  functions: { createExecution: mockCreateExecution },
  databases: { createDocument: mockCreateDocument, listDocuments: mockListDocuments },
  ID: { unique: mockIdUnique },
  Query: {
    equal: mockQueryEqual,
    orderAsc: mockQueryOrderAsc,
    limit: mockQueryLimit,
  },
} = jest.requireMock("@/lib/appwrite");

describe("chatService", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("fetches conversation messages from server with expected queries", async () => {
    mockListDocuments.mockResolvedValueOnce({
      documents: [{ $id: "m1", conversationId: "conv-1", body: "hello" }],
    });

    const result = await fetchConversationMessages("conv-1", 25);

    expect(mockQueryEqual).toHaveBeenCalledWith("conversationId", "conv-1");
    expect(mockQueryOrderAsc).toHaveBeenCalledWith("$createdAt");
    expect(mockQueryLimit).toHaveBeenCalledWith(25);
    expect(mockListDocuments).toHaveBeenCalledTimes(1);
    expect(result).toHaveLength(1);
    expect(result[0].$id).toBe("m1");
  });

  it("sends text-only message payload with type=text", async () => {
    mockCreateDocument.mockResolvedValueOnce({});
    mockIdUnique.mockReturnValueOnce("msg-text-1");

    const id = await sendTextMessage({
      conversationId: "conv-1",
      communityId: "community-1",
      senderId: "user-1",
      body: "  hello world  ",
    });

    expect(id).toBe("msg-text-1");
    expect(mockCreateDocument).toHaveBeenCalledTimes(1);
    const payload = mockCreateDocument.mock.calls[0][3];
    expect(payload).toEqual({
      conversationId: "conv-1",
      communityId: "community-1",
      senderId: "user-1",
      body: "hello world",
      type: "text",
    });
  });

  it("falls back when schema has no `type` attribute", async () => {
    mockIdUnique.mockReturnValueOnce("msg-text-2");
    mockCreateDocument
      .mockRejectedValueOnce(new Error('Unknown attribute: "type"'))
      .mockResolvedValueOnce({});

    await sendTextMessage({
      conversationId: "conv-2",
      communityId: "community-2",
      senderId: "user-2",
      body: "hello",
    });

    expect(mockCreateDocument).toHaveBeenCalledTimes(2);
    expect(mockCreateDocument.mock.calls[1][3]).toEqual({
      conversationId: "conv-2",
      communityId: "community-2",
      senderId: "user-2",
      body: "hello",
    });
  });

  it("submits message report through submit_report function", async () => {
    mockCreateExecution.mockResolvedValueOnce({
      responseBody: JSON.stringify({ ok: true, reportId: "r1" }),
    });

    await submitMessageReport({
      messageId: "m1",
      conversationId: "conv-1",
      reporterId: "user-1",
      reason: "harmful content",
      communityId: "community-1",
    });

    expect(mockCreateExecution).toHaveBeenCalledTimes(1);
    const [functionId, rawBody, isAsync] = mockCreateExecution.mock.calls[0];
    expect(functionId).toBe("submit_report");
    expect(isAsync).toBe(false);
    expect(JSON.parse(rawBody)).toEqual({
      messageId: "m1",
      conversationId: "conv-1",
      communityId: "community-1",
      reason: "harmful content",
    });
  });

  it("rejects report submission when reason is empty", async () => {
    await expect(
      submitMessageReport({
        messageId: "m1",
        conversationId: "conv-1",
        reporterId: "user-1",
        reason: "   ",
        communityId: "community-1",
      })
    ).rejects.toThrow("Report reason is required.");

    expect(mockCreateExecution).not.toHaveBeenCalled();
  });

  it("surfaces policy rejection message from submit_report function", async () => {
    mockCreateExecution.mockResolvedValueOnce({
      responseBody: JSON.stringify({
        ok: false,
        error: "This message is under active review, please refrain from spam reporting",
      }),
    });

    await expect(
      submitMessageReport({
        messageId: "m1",
        conversationId: "conv-1",
        reporterId: "u3",
        reason: "harmful",
        communityId: "community-1",
      })
    ).rejects.toThrow(
      "This message is under active review, please refrain from spam reporting"
    );

    expect(mockCreateExecution).toHaveBeenCalledTimes(1);
  });

  it("maps missing function error to actionable setup error", async () => {
    mockCreateExecution.mockRejectedValueOnce(
      new Error("Function with the requested ID could not be found")
    );

    await expect(
      submitMessageReport({
        messageId: "m1",
        conversationId: "conv-1",
        reporterId: "u1",
        reason: "harmful",
        communityId: "community-1",
      })
    ).rejects.toThrow("Report submit function not found");
  });

  it("filters realtime callback to matching conversation", () => {
    let callback: ((event: { payload?: { conversationId?: string } }) => void) | null = null;
    const unsubscribe = jest.fn();
    mockSubscribe.mockImplementationOnce((_channel: unknown, cb: unknown) => {
      callback = cb as (event: { payload?: { conversationId?: string } }) => void;
      return unsubscribe;
    });

    const onEvent = jest.fn();
    const stop = subscribeToConversationMessages("conv-77", onEvent);

    expect(callback).not.toBeNull();
    callback!({ payload: { conversationId: "conv-other" } });
    callback!({ payload: { conversationId: "conv-77" } });

    expect(onEvent).toHaveBeenCalledTimes(1);
    stop();
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });
});

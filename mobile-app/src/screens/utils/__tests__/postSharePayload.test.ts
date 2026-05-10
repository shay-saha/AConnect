import {
  buildPostSharePayload,
  parsePostSharePayload,
  serializePostSharePayload,
} from "../postSharePayload";

describe("postSharePayload", () => {
  it("builds payload with trimmed preview", () => {
    const payload = buildPostSharePayload({
      postId: "post_1",
      title: "Hello",
      content: "  body  ",
      communityId: "community_1",
      sharedAt: "2026-02-01T00:00:00.000Z",
    });

    expect(payload).toEqual({
      postId: "post_1",
      title: "Hello",
      preview: "body",
      communityId: "community_1",
      sharedAt: "2026-02-01T00:00:00.000Z",
    });
  });

  it("serializes and parses valid payload", () => {
    const raw = serializePostSharePayload({
      postId: "post_1",
      title: "Post title",
      communityId: "community_1",
      preview: "snippet",
      sharedAt: "2026-02-01T00:00:00.000Z",
    });

    expect(parsePostSharePayload(raw)).toEqual({
      postId: "post_1",
      title: "Post title",
      communityId: "community_1",
      preview: "snippet",
      sharedAt: "2026-02-01T00:00:00.000Z",
    });
  });

  it("returns null for malformed content", () => {
    expect(parsePostSharePayload("not-json")).toBeNull();
    expect(parsePostSharePayload(JSON.stringify({ postId: "", title: "" }))).toBeNull();
  });
});

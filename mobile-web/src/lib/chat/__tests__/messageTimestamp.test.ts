import { formatChatTime, getChatDateMarker } from "@/lib/chat/messageTimestamp";

describe("messageTimestamp", () => {
  const now = new Date(2026, 1, 20, 12, 0, 0, 0).getTime();

  it("always shows time for valid timestamps", () => {
    const messageDate = new Date(now - 6 * 60 * 60 * 1000);
    expect(formatChatTime(messageDate.toISOString(), now)).toBe(
      messageDate.toLocaleTimeString("en-US", {
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      })
    );
  });

  it("returns weekday marker for messages older than 24 hours but within 7 days", () => {
    const messageDate = new Date(now - 2 * 24 * 60 * 60 * 1000);
    expect(getChatDateMarker(messageDate.toISOString(), now)).toEqual({
      key: "2026-02-18",
      label: messageDate.toLocaleDateString("en-US", {
        weekday: "long",
      }),
    });
  });

  it("returns month/day marker for messages older than 7 days in current year", () => {
    const messageDate = new Date(now - 10 * 24 * 60 * 60 * 1000);
    expect(getChatDateMarker(messageDate.toISOString(), now)).toEqual({
      key: "2026-02-10",
      label: messageDate.toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
      }),
    });
  });

  it("returns month/day/year marker for messages from prior years", () => {
    const messageDate = new Date(now - 400 * 24 * 60 * 60 * 1000);
    expect(getChatDateMarker(messageDate.toISOString(), now)).toEqual({
      key: "2025-01-16",
      label: messageDate.toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
      }),
    });
  });

  it("returns no marker for messages within 24 hours", () => {
    const messageDate = new Date(now - 5 * 60 * 60 * 1000);
    expect(getChatDateMarker(messageDate.toISOString(), now)).toEqual({
      key: "2026-02-20",
      label: "Today",
    });
  });

  it("returns today marker for same-day messages even when previous message may be from another day", () => {
    const messageDate = new Date("2026-02-20T00:10:00.000Z");
    expect(getChatDateMarker(messageDate.toISOString(), now)).toEqual({
      key: "2026-02-20",
      label: "Today",
    });
  });

  it("handles invalid timestamps", () => {
    expect(formatChatTime("not-a-date", now)).toBe("not-a-date");
    expect(getChatDateMarker("not-a-date", now)).toBeNull();
  });
});

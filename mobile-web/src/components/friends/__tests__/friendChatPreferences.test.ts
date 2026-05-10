import {
  clearReminderForConversation,
  getPinnedStorageKey,
  getReminderStorageKey,
  isReconnectReminderDue,
  parsePinnedConversationIds,
  parseReminderDaysMap,
  serializePinnedConversationIds,
  setReminderDaysForConversation,
  togglePinnedConversationId,
} from "@/components/friends/friendChatPreferences";

describe("friendChatPreferences", () => {
  it("builds per-user storage keys", () => {
    expect(getPinnedStorageKey("user-1")).toBe("pinnedConversationIds_user-1");
    expect(getReminderStorageKey("user-1")).toBe("conversationReminders_user-1");
  });

  it("parses and serializes pinned ids", () => {
    const raw = serializePinnedConversationIds(new Set(["dm_a_b", "dm_a_c"]));
    const parsed = parsePinnedConversationIds(raw);
    expect(parsed.has("dm_a_b")).toBe(true);
    expect(parsed.has("dm_a_c")).toBe(true);
  });

  it("toggles pinned ids immutably", () => {
    const first = togglePinnedConversationId(new Set<string>(), "dm_a_b");
    expect(first.has("dm_a_b")).toBe(true);
    const second = togglePinnedConversationId(first, "dm_a_b");
    expect(second.has("dm_a_b")).toBe(false);
  });

  it("parses reminder days and clamps values", () => {
    const parsed = parseReminderDaysMap(
      JSON.stringify({
        dm_a_b: 0,
        dm_a_c: 14,
        dm_a_d: 800,
      })
    );
    expect(parsed.dm_a_b).toBe(1);
    expect(parsed.dm_a_c).toBe(14);
    expect(parsed.dm_a_d).toBe(365);
  });

  it("sets and clears reminders", () => {
    const set = setReminderDaysForConversation({}, "dm_a_b", 7);
    expect(set.dm_a_b).toBe(7);

    const cleared = clearReminderForConversation(set, "dm_a_b");
    expect(cleared.dm_a_b).toBeUndefined();
  });

  it("calculates reconnect due state", () => {
    const now = Date.UTC(2026, 1, 20, 0, 0, 0);
    const twoDaysAgo = new Date(now - 2 * 24 * 60 * 60 * 1000).toISOString();
    expect(isReconnectReminderDue(twoDaysAgo, 1, now)).toBe(true);
    expect(isReconnectReminderDue(twoDaysAgo, 7, now)).toBe(false);
    expect(isReconnectReminderDue(null, 7, now)).toBe(true);
    expect(isReconnectReminderDue("not-a-date", 7, now)).toBe(true);
  });
});

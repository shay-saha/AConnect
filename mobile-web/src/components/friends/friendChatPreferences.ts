export type ReminderDaysByConversationId = Record<string, number>;

const PINNED_KEY_PREFIX = "pinnedConversationIds_";
const REMINDER_KEY_PREFIX = "conversationReminders_";
const DEFAULT_GUEST_ID = "guest";
const MIN_REMINDER_DAYS = 1;
const MAX_REMINDER_DAYS = 365;
const ONE_DAY_MS = 24 * 60 * 60 * 1000;

const normalizeUserId = (value: string | null | undefined): string => {
  const normalized = String(value || "").trim();
  return normalized || DEFAULT_GUEST_ID;
};

const clampReminderDays = (value: number): number => {
  const rounded = Math.floor(value);
  if (!Number.isFinite(rounded)) return MIN_REMINDER_DAYS;
  return Math.min(MAX_REMINDER_DAYS, Math.max(MIN_REMINDER_DAYS, rounded));
};

export const getPinnedStorageKey = (userId: string | null | undefined): string =>
  `${PINNED_KEY_PREFIX}${normalizeUserId(userId)}`;

export const getReminderStorageKey = (userId: string | null | undefined): string =>
  `${REMINDER_KEY_PREFIX}${normalizeUserId(userId)}`;

export const parsePinnedConversationIds = (raw: string | null): Set<string> => {
  if (!raw) return new Set<string>();

  try {
    const parsed = JSON.parse(raw);
    const values = Array.isArray(parsed)
      ? parsed
      : Array.isArray(parsed?.pinnedConversationIds)
        ? parsed.pinnedConversationIds
        : [];

    return new Set(values.filter((value: unknown): value is string => typeof value === "string"));
  } catch {
    return new Set<string>();
  }
};

export const serializePinnedConversationIds = (ids: Set<string>): string =>
  JSON.stringify({ pinnedConversationIds: Array.from(ids) });

export const parseReminderDaysMap = (raw: string | null): ReminderDaysByConversationId => {
  if (!raw) return {};

  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {};
    }

    const next: ReminderDaysByConversationId = {};
    const source = parsed as Record<string, unknown>;
    for (const [conversationId, value] of Object.entries(source)) {
      if (!conversationId.trim()) continue;
      if (typeof value !== "number") continue;
      if (!Number.isFinite(value)) continue;

      // Backward compatibility with older "timestamp" format.
      if (value > 1_000_000_000_000) {
        const inferredDays = Math.round((value - Date.now()) / ONE_DAY_MS);
        next[conversationId] = clampReminderDays(inferredDays || MIN_REMINDER_DAYS);
        continue;
      }

      next[conversationId] = clampReminderDays(value);
    }

    return next;
  } catch {
    return {};
  }
};

export const serializeReminderDaysMap = (value: ReminderDaysByConversationId): string =>
  JSON.stringify(value);

export const togglePinnedConversationId = (
  pinnedIds: Set<string>,
  conversationId: string
): Set<string> => {
  const normalizedId = String(conversationId || "").trim();
  if (!normalizedId) return new Set(pinnedIds);

  const next = new Set(pinnedIds);
  if (next.has(normalizedId)) {
    next.delete(normalizedId);
  } else {
    next.add(normalizedId);
  }
  return next;
};

export const setReminderDaysForConversation = (
  reminders: ReminderDaysByConversationId,
  conversationId: string,
  reminderDays: number
): ReminderDaysByConversationId => {
  const normalizedId = String(conversationId || "").trim();
  if (!normalizedId) return { ...reminders };

  return {
    ...reminders,
    [normalizedId]: clampReminderDays(reminderDays),
  };
};

export const clearReminderForConversation = (
  reminders: ReminderDaysByConversationId,
  conversationId: string
): ReminderDaysByConversationId => {
  const normalizedId = String(conversationId || "").trim();
  if (!normalizedId || !Object.prototype.hasOwnProperty.call(reminders, normalizedId)) {
    return { ...reminders };
  }

  const next = { ...reminders };
  delete next[normalizedId];
  return next;
};

export const isReconnectReminderDue = (
  lastInteractionAt: string | null | undefined,
  reminderDays: number | null | undefined,
  nowMs: number = Date.now()
): boolean => {
  if (typeof reminderDays !== "number" || !Number.isFinite(reminderDays)) return false;
  if (!lastInteractionAt) return true;

  const interactionMs = new Date(lastInteractionAt).getTime();
  if (!Number.isFinite(interactionMs)) return true;

  return nowMs - interactionMs >= clampReminderDays(reminderDays) * ONE_DAY_MS;
};

const ONE_DAY_MS = 24 * 60 * 60 * 1000;
const SEVEN_DAYS_MS = 7 * ONE_DAY_MS;

/**
 * Format a chat timestamp as a local time label.
 */
export const formatChatTime = (
  value: string,
  nowMs: number = Date.now()
): string => {
  const date = new Date(value);
  const messageMs = date.getTime();
  if (!Number.isFinite(messageMs)) return value;

  const ageMs = nowMs - messageMs;
  if (!Number.isFinite(ageMs)) return value;

  return date.toLocaleTimeString("en-US", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
};

export type ChatDateMarker = {
  key: string;
  label: string;
};

/**
 * Convert a date into the stable day key used for chat grouping.
 */
const toDayKey = (date: Date): string => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

/**
 * Build the date marker label used to separate chat messages by day.
 */
export const getChatDateMarker = (
  value: string,
  nowMs: number = Date.now()
): ChatDateMarker | null => {
  const date = new Date(value);
  const messageMs = date.getTime();
  if (!Number.isFinite(messageMs)) return null;

  const nowDate = new Date(nowMs);
  const messageDayKey = toDayKey(date);
  const nowDayKey = toDayKey(nowDate);
  if (messageDayKey === nowDayKey) {
    return {
      key: messageDayKey,
      label: "Today",
    };
  }

  const ageMs = nowMs - messageMs;
  if (!Number.isFinite(ageMs)) return null;

  if (ageMs <= SEVEN_DAYS_MS) {
    return {
      key: messageDayKey,
      label: date.toLocaleDateString("en-US", { weekday: "long" }),
    };
  }

  const isCurrentYear = date.getFullYear() === nowDate.getFullYear();
  return {
    key: messageDayKey,
    label: date.toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: isCurrentYear ? undefined : "numeric",
    }),
  };
};

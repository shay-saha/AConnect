const SLOT_DURATION_MS = 60 * 60 * 1000;
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export type BookingDateRange = {
  start: Date;
  end: Date;
};

type SlotLike = {
  StartTime?: unknown;
  EndTime?: unknown;
  startTime?: unknown;
  endTime?: unknown;
};

type BookingLike = {
  StartTime?: unknown;
  EndTime?: unknown;
  SlotIds?: unknown;
};

export const parseBookingDateTime = (value: unknown): Date | null => {
  if (value == null) return null;
  if (typeof value === "string" && value.trim().length === 0) return null;

  const date = value instanceof Date ? new Date(value.getTime()) : new Date(value as string | number);
  const timestamp = date.getTime();
  if (!Number.isFinite(timestamp) || timestamp <= 0) return null;

  return date;
};

const normalizeSlotIds = (value: unknown): string[] => {
  if (!Array.isArray(value)) return [];
  return value.map((slotId) => String(slotId ?? "").trim()).filter(Boolean);
};

const combineDateRanges = (ranges: BookingDateRange[]): BookingDateRange | null => {
  if (ranges.length === 0) return null;

  const sorted = [...ranges].sort((left, right) => left.start.getTime() - right.start.getTime());
  const start = sorted[0]?.start ?? null;
  const end = sorted.reduce<Date | null>((latest, range) => {
    if (!latest || range.end.getTime() > latest.getTime()) return range.end;
    return latest;
  }, null);

  if (!start || !end || end.getTime() <= start.getTime()) return null;
  return { start, end };
};

const deriveBookingEndFromSlotCount = (start: Date | null, slotIds: unknown): Date | null => {
  if (!start) return null;
  const slotCount = normalizeSlotIds(slotIds).length;
  if (slotCount < 1) return null;
  return new Date(start.getTime() + slotCount * SLOT_DURATION_MS);
};

export const getSlotDateRange = (slot: SlotLike | null | undefined): BookingDateRange | null => {
  const start = parseBookingDateTime(slot?.StartTime ?? slot?.startTime ?? null);
  const explicitEnd = parseBookingDateTime(slot?.EndTime ?? slot?.endTime ?? null);
  const end = explicitEnd ?? (start ? new Date(start.getTime() + SLOT_DURATION_MS) : null);

  if (!start || !end || end.getTime() <= start.getTime()) return null;
  return { start, end };
};

export const getBookingDateRange = (
  booking: BookingLike | null | undefined,
  slotsById?: Record<string, SlotLike | null | undefined>
): BookingDateRange | null => {
  const slotIds = normalizeSlotIds(booking?.SlotIds);
  if (slotsById && slotIds.length > 0) {
    const slotRanges = slotIds
      .map((slotId) => getSlotDateRange(slotsById[slotId]))
      .filter((range): range is BookingDateRange => Boolean(range));

    if (slotRanges.length === slotIds.length) {
      return combineDateRanges(slotRanges);
    }
  }

  const start = parseBookingDateTime(booking?.StartTime ?? null);
  const explicitEnd = parseBookingDateTime(booking?.EndTime ?? null);
  const end = explicitEnd ?? deriveBookingEndFromSlotCount(start, booking?.SlotIds);

  if (!start || !end || end.getTime() <= start.getTime()) return null;
  return { start, end };
};

const formatUtcDateLabel = (date: Date): string => {
  const weekday = WEEKDAYS[date.getUTCDay()];
  const day = String(date.getUTCDate()).padStart(2, "0");
  const month = MONTHS[date.getUTCMonth()];
  const year = date.getUTCFullYear();
  return `${weekday} ${day} ${month} ${year}`;
};

export const formatUtcTimeFromDate = (date: Date | null | undefined): string => {
  if (!date) return "--:--";
  return date.toISOString().slice(11, 16);
};

export const formatUtcDateRange = (range: BookingDateRange | null): string => {
  if (!range) return "Time unavailable";

  const startLabel = formatUtcDateLabel(range.start);
  const endLabel = formatUtcDateLabel(range.end);
  const startTime = formatUtcTimeFromDate(range.start);
  const endTime = formatUtcTimeFromDate(range.end);

  const sameUtcDay =
    range.start.getUTCFullYear() === range.end.getUTCFullYear() &&
    range.start.getUTCMonth() === range.end.getUTCMonth() &&
    range.start.getUTCDate() === range.end.getUTCDate();

  if (sameUtcDay) {
    return `${startLabel} (${startTime}-${endTime})`;
  }

  return `${startLabel} (${startTime}) - ${endLabel} (${endTime})`;
};

const formatLocalTimeFromDate = (date: Date | null | undefined): string => {
  if (!date) return "--:--";
  try {
    return date.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", hour12: false });
  } catch {
    return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
  }
};

export const formatLocalTimeRange = (range: BookingDateRange | null): string => {
  if (!range) return "--:--";
  return `${formatLocalTimeFromDate(range.start)}-${formatLocalTimeFromDate(range.end)}`;
};

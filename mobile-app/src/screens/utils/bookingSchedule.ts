type BookingTimeLike = {
  StartTime?: string | null;
};

/**
 * Read a booking's start time as a timestamp in milliseconds.
 */
export const getBookingStartTimeMs = (booking: BookingTimeLike | null | undefined): number | null => {
  const startTime = typeof booking?.StartTime === "string" ? booking.StartTime : "";
  const timestamp = new Date(startTime).getTime();
  return Number.isFinite(timestamp) ? timestamp : null;
};

/**
 * Check whether a booking starts after the provided reference time.
 */
export const isBookingInFuture = (
  booking: BookingTimeLike | null | undefined,
  now = Date.now()
): boolean => {
  const startTimeMs = getBookingStartTimeMs(booking);
  if (startTimeMs === null) return false;
  return startTimeMs > now;
};

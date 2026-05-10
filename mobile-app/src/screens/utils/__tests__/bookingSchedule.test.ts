import { getBookingStartTimeMs, isBookingInFuture } from "../bookingSchedule";

describe("bookingSchedule", () => {
  it("returns a timestamp for a valid booking start time", () => {
    const booking = { StartTime: "2026-03-10T15:30:00.000Z" };

    expect(getBookingStartTimeMs(booking)).toBe(Date.parse("2026-03-10T15:30:00.000Z"));
  });

  it("returns null for an invalid booking start time", () => {
    expect(getBookingStartTimeMs({ StartTime: "not-a-date" })).toBeNull();
    expect(getBookingStartTimeMs({ StartTime: null })).toBeNull();
  });

  it("treats future bookings as cancellable and past bookings as not cancellable", () => {
    const now = Date.parse("2026-03-10T12:00:00.000Z");

    expect(isBookingInFuture({ StartTime: "2026-03-10T12:00:01.000Z" }, now)).toBe(true);
    expect(isBookingInFuture({ StartTime: "2026-03-10T11:59:59.000Z" }, now)).toBe(false);
  });

  it("treats a booking starting exactly now as not in the future", () => {
    const now = Date.parse("2026-03-10T12:00:00.000Z");

    expect(isBookingInFuture({ StartTime: "2026-03-10T12:00:00.000Z" }, now)).toBe(false);
  });
});

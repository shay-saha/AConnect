import {
  formatLocalTimeRange,
  formatUtcDateRange,
  getBookingDateRange,
  getSlotDateRange,
  parseBookingDateTime,
} from "../bookingDateTime";

describe("bookingDateTime", () => {
  it("treats null and epoch-zero timestamps as invalid", () => {
    expect(parseBookingDateTime(null)).toBeNull();
    expect(parseBookingDateTime("")).toBeNull();
    expect(parseBookingDateTime("1970-01-01T00:00:00.000Z")).toBeNull();
  });

  it("derives a one-hour slot end time when the stored end is missing", () => {
    const range = getSlotDateRange({
      StartTime: "2026-03-01T13:00:00.000Z",
      EndTime: null,
    });

    expect(range).not.toBeNull();
    expect(range?.start.toISOString()).toBe("2026-03-01T13:00:00.000Z");
    expect(range?.end.toISOString()).toBe("2026-03-01T14:00:00.000Z");
  });

  it("derives a booking end time from slot count when the stored end is epoch zero", () => {
    const range = getBookingDateRange({
      StartTime: "2026-03-01T13:00:00.000Z",
      EndTime: "1970-01-01T00:00:00.000Z",
      SlotIds: ["slot-1", "slot-2"],
    });

    expect(range).not.toBeNull();
    expect(range?.start.toISOString()).toBe("2026-03-01T13:00:00.000Z");
    expect(range?.end.toISOString()).toBe("2026-03-01T15:00:00.000Z");
  });

  it("prefers slot documents and repairs their missing end times", () => {
    const range = getBookingDateRange(
      {
        StartTime: "2026-03-01T13:00:00.000Z",
        EndTime: "1970-01-01T00:00:00.000Z",
        SlotIds: ["slot-1", "slot-2"],
      },
      {
        "slot-1": { StartTime: "2026-03-01T13:00:00.000Z", EndTime: null },
        "slot-2": { StartTime: "2026-03-01T14:00:00.000Z", EndTime: null },
      }
    );

    expect(formatUtcDateRange(range)).toBe("Sun 01 Mar 2026 (13:00-15:00)");
    expect(formatLocalTimeRange(range)).not.toBe("--:--");
  });
});

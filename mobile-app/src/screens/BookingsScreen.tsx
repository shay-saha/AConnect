import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  BackHandler,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useAuth } from "../lib/AuthContext";
import { parseProfileTags } from "../lib/profileTags";
import { isAlumniProfile } from "../lib/memberType";
import ProfileViewerScreen from "./ProfileViewerScreen";
import ProfileAvatar from "../components/ProfileAvatar";
import {
  approveBooking,
  cancelBookingAsAlumni,
  cancelBooking,
  ensureSlots,
  ensureSlotsAhead,
  expireMyPendingBookings,
  listAlumniBookingsForRange,
  listAlumniBookingsPage,
  listAlumniPendingBookings,
  listAlumniProfiles,
  listOpenSlotsForAlumni,
  listSlotsForAlumni,
  listStudentBookings,
  AvailabilitySlotDoc,
  ProfileDoc,
  rejectBooking,
  requestBooking,
  repairMyBookingTimes,
  setAvailabilitySlotState,
} from "../services/bookings";
import { isBookingInFuture } from "./utils/bookingSchedule";
import {
  formatLocalTimeRange,
  formatUtcDateRange,
  formatUtcTimeFromDate,
  getBookingDateRange,
  getSlotDateRange,
} from "./utils/bookingDateTime";
import {
  databases,
  DATABASE_ID,
  PROFILES_COLLECTION_ID,
  AVAILABILITY_SLOTS_COLLECTION_ID,
  storage,
  STORAGE_BUCKET_ID,
} from "../lib/appwrite";

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/**
 * UTC helpers:
 * - Slots/bookings are stored as ISO strings in Appwrite.
 * - We keep slot grouping and comparisons in UTC to avoid DST/timezone drift.
 */
function startOfUtcDay(date: Date) {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), 0, 0, 0, 0));
}

function addUtcDays(date: Date, days: number) {
  return new Date(date.getTime() + days * MS_PER_DAY);
}

function toDateKeyUtc(iso: string) {
  return String(iso).slice(0, 10);
}

/**
 * Local-time helpers (calendar UI):
 * - The alumni week grid is presented in local time for readability.
 * - Use "24h format".
 */
function startOfLocalWeek(date: Date) {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  const day = d.getDay();
  d.setDate(d.getDate() - day);
  return d;
}

function addLocalDays(date: Date, days: number) {
  const d = new Date(date);
  d.setDate(d.getDate() + days);
  return d;
}

function formatLocalDayShort(date: Date) {
  const label = WEEKDAYS[date.getDay()] ?? "";
  const day = String(date.getDate()).padStart(2, "0");
  return `${label} ${day}`;
}

/**
 * Fetch docs on-demand for UI decoration (names/avatars, multi-slot display).
 */
async function fetchProfileById(userId: string) {
  const doc = await databases.getDocument(DATABASE_ID, PROFILES_COLLECTION_ID, userId);
  return doc as unknown as ProfileDoc;
}

async function fetchSlotById(slotId: string) {
  const doc = await databases.getDocument(DATABASE_ID, AVAILABILITY_SLOTS_COLLECTION_ID, slotId);
  return doc as any;
}

type StudentTab = "browse" | "myBookings";
type AlumniTab = "requests" | "all" | "calendar";
type AlumniRequestSort = "latest" | "oldest" | "closest";
type MyBookingsStatusKey = "pending" | "approved" | "rejected" | "cancelled" | "expired";

const MY_BOOKINGS_LIMITS = [5, 10, 15, 20] as const;
const ALUMNI_ALL_LIMITS = [...MY_BOOKINGS_LIMITS] as const;
type AlumniAllLimit = (typeof ALUMNI_ALL_LIMITS)[number];
const MY_BOOKINGS_LIMIT_MENU_WIDTH = 160;
const MY_BOOKINGS_LIMIT_ITEM_HEIGHT = 48;
const MY_BOOKINGS_LIMIT_MENU_GAP = 8;
const MY_BOOKINGS_LIMIT_SCREEN_MARGIN = 12;
const MY_BOOKINGS_SCROLL_BOTTOM_PADDING = 48;
const NOTE_PREVIEW_LIMIT = 50;
const CALENDAR_TIME_COL_WIDTH = 56;
const CALENDAR_DAY_COL_WIDTH = 140;
const CALENDAR_HOUR_HEIGHT = 64;
const CALENDAR_MIN_WEEK_OFFSET = -2;
const CALENDAR_MAX_WEEK_OFFSET = 1;

/**
 * Map backend booking status values to the badge UI used across the screen.
 */
function getStudentBookingStatusBadge(status: unknown) {
  const raw = String(status || "").toLowerCase();
  if (raw === "confirmed" || raw === "approved") {
    return {
      label: "Approved",
      containerClass: "bg-green-500/10 border border-green-500/20",
      textClass: "text-green-200",
    };
  }
  if (raw === "pending") {
    return {
      label: "Pending",
      containerClass: "bg-[#01294D] border border-[#5eb3f8]/30",
      textClass: "text-[#5eb3f8]",
    };
  }
  if (raw === "rejected") {
    return {
      label: "Rejected",
      containerClass: "bg-red-500/10 border border-red-500/20",
      textClass: "text-red-200",
    };
  }
  if (raw === "cancelled" || raw === "expired") {
    return {
      label: raw === "expired" ? "Expired" : "Cancelled",
      containerClass: "bg-white/5 border border-white/10",
      textClass: "text-slate-300",
    };
  }

  return {
    label: raw ? raw.charAt(0).toUpperCase() + raw.slice(1) : "Unknown",
    containerClass: "bg-white/5 border border-white/10",
    textClass: "text-slate-300",
  };
}

function truncateToChars(input: string, maxChars: number) {
  const s = String(input ?? "");
  if (maxChars <= 0) return "";
  if (s.length <= maxChars) return s;
  if (maxChars === 1) return "…";
  return `${s.slice(0, maxChars - 1)}…`;
}

function getAvatarUrl(avatarUrl?: string | null): string | null {
  if (!avatarUrl) return null;
  if (avatarUrl.startsWith("http")) return avatarUrl;
  try {
    return storage.getFileViewURL(STORAGE_BUCKET_ID, avatarUrl).toString();
  } catch {
    return null;
  }
}

/**
 * Concurrency-limited helper for bulk approve/reject flows.
 */
async function settleInBatches<T>(
  items: T[],
  concurrency: number,
  worker: (item: T) => Promise<void>
): Promise<Array<{ item: T; ok: true } | { item: T; ok: false; error: unknown }>> {
  const results: ({ item: T; ok: true } | { item: T; ok: false; error: unknown })[] = [];
  const batchSize = Math.max(1, Math.floor(concurrency || 1));

  for (let i = 0; i < items.length; i += batchSize) {
    const batch = items.slice(i, i + batchSize);
    const settled = await Promise.allSettled(batch.map((item) => worker(item)));
    for (let j = 0; j < settled.length; j++) {
      const r = settled[j];
      const item = batch[j];
      if (r.status === "fulfilled") results.push({ item, ok: true });
      else results.push({ item, ok: false, error: r.reason });
    }
  }

  return results;
}

function useAndroidBack(shouldHandle: boolean, onBack: () => void) {
  useEffect(() => {
    if (Platform.OS !== "android" || !shouldHandle) return;

    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      onBack();
      return true;
    });

    return () => subscription.remove();
  }, [onBack, shouldHandle]);
}

/**
 * Render the booking flows for students and alumni, including calendar management.
 */
export default function BookingsScreen() {
  const { user, profile } = useAuth();
  const { height: windowHeight, width: windowWidth } = useWindowDimensions();

  const expireTickInFlightRef = useRef(false);

  const expireUnsupportedRef = useRef(false);
  const legacyTimeRepairRef = useRef<string | null>(null);
  const calendarHeaderScrollRef = useRef<any>(null);
  const calendarGridScrollRef = useRef<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [submitConfirmOpen, setSubmitConfirmOpen] = useState(false);

  const [studentTab, setStudentTab] = useState<StudentTab>("browse");
  const [alumniTab, setAlumniTab] = useState<AlumniTab>("requests");

  const [alumniRequestSort, setAlumniRequestSort] = useState<AlumniRequestSort>("latest");
  const [alumniRequestSortOpen, setAlumniRequestSortOpen] = useState(false);
  const [alumniRequestSortAnchorHeight, setAlumniRequestSortAnchorHeight] = useState(0);
  const [myBookingsLimit, setMyBookingsLimit] = useState<(typeof MY_BOOKINGS_LIMITS)[number]>(10);
  const [myBookingsLimitOpen, setMyBookingsLimitOpen] = useState(false);
  const myBookingsLimitButtonRef = useRef<any>(null);
  const [myBookingsLimitAnchor, setMyBookingsLimitAnchor] = useState<{
    x: number;
    y: number;
    width: number;
    height: number;
  } | null>(null);
  const [alumniAllLimit, setAlumniAllLimit] = useState<AlumniAllLimit>(10);
  const [alumniAllLimitOpen, setAlumniAllLimitOpen] = useState(false);
  const alumniAllLimitButtonRef = useRef<any>(null);
  const [alumniAllLimitAnchor, setAlumniAllLimitAnchor] = useState<{
    x: number;
    y: number;
    width: number;
    height: number;
  } | null>(null);
  const [myBookingsStatusFilters, setMyBookingsStatusFilters] = useState<MyBookingsStatusKey[]>([
    "pending",
    "approved",
    "rejected",
    "cancelled",
    "expired",
  ]);
  const [myBookingsStatusFilterOpen, setMyBookingsStatusFilterOpen] = useState(false);
  const [myBookingsStatusFilterAnchorHeight, setMyBookingsStatusFilterAnchorHeight] = useState(0);
  const [alumniAllStatusFilters, setAlumniAllStatusFilters] = useState<MyBookingsStatusKey[]>([
    "approved",
    "rejected",
    "cancelled",
    "expired",
  ]);
  const [alumniAllStatusFilterOpen, setAlumniAllStatusFilterOpen] = useState(false);
  const [alumniAllStatusFilterAnchorHeight, setAlumniAllStatusFilterAnchorHeight] = useState(0);

  const [alumniList, setAlumniList] = useState<ProfileDoc[]>([]);
  const [selectedAlumni, setSelectedAlumni] = useState<ProfileDoc | null>(null);
  const [viewingProfileId, setViewingProfileId] = useState<string | null>(null);
  const [openSlots, setOpenSlots] = useState<any[]>([]);
  const [selectedSlotIds, setSelectedSlotIds] = useState<string[]>([]);
  const [selectedDateKey, setSelectedDateKey] = useState<string | null>(null);
  const [alumniSearch, setAlumniSearch] = useState("");
  const [message, setMessage] = useState("");
  const [expandedInterestsByProfileId, setExpandedInterestsByProfileId] = useState<Record<string, boolean>>({});
  const [cancelTargetId, setCancelTargetId] = useState<string | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelSubmitting, setCancelSubmitting] = useState(false);
  const [rejectTargetIds, setRejectTargetIds] = useState<string[]>([]);
  const [rejectReason, setRejectReason] = useState("");
  const [rejectSubmitting, setRejectSubmitting] = useState(false);

  const [alumniRequestsSelectMode, setAlumniRequestsSelectMode] = useState(false);
  const [selectedAlumniRequestIds, setSelectedAlumniRequestIds] = useState<string[]>([]);
  const [alumniRequestsSubmitting, setAlumniRequestsSubmitting] = useState(false);

  const [alumniCalendarShowConfirmed, setAlumniCalendarShowConfirmed] = useState(true);
  const [alumniCalendarShowPending, setAlumniCalendarShowPending] = useState(true);
  const [alumniCalendarEditAvailability, setAlumniCalendarEditAvailability] = useState(false);
  const [alumniCalendarWeekOffset, setAlumniCalendarWeekOffset] = useState(0);
  const [calendarSelectedBooking, setCalendarSelectedBooking] = useState<any | null>(null);
  const [calendarSelectedSlot, setCalendarSelectedSlot] = useState<AvailabilitySlotDoc | null>(null);
  const [alumniCalendarSlots, setAlumniCalendarSlots] = useState<AvailabilitySlotDoc[]>([]);
  const [availabilitySubmitting, setAvailabilitySubmitting] = useState(false);

  const [studentBookings, setStudentBookings] = useState<any[]>([]);
  const [alumniPendingBookingsDocs, setAlumniPendingBookingsDocs] = useState<any[]>([]);
  const [alumniAllBookingsDocs, setAlumniAllBookingsDocs] = useState<any[]>([]);
  const [alumniAllLoading, setAlumniAllLoading] = useState(false);
  const [alumniAllLoadingMore, setAlumniAllLoadingMore] = useState(false);
  const [alumniAllHasMore, setAlumniAllHasMore] = useState(false);
  const [alumniAllCursorAfter, setAlumniAllCursorAfter] = useState<string | null>(null);
  const alumniAllRequestIdRef = useRef(0);
  const [alumniCalendarBookingsDocs, setAlumniCalendarBookingsDocs] = useState<any[]>([]);
  const [expandedAlumniNoteById, setExpandedAlumniNoteById] = useState<Record<string, boolean>>({});
  const [expandedAlumniRejectReasonById, setExpandedAlumniRejectReasonById] = useState<Record<string, boolean>>({});
  const [expandedStudentNoteById, setExpandedStudentNoteById] = useState<Record<string, boolean>>({});

  const [profilesById, setProfilesById] = useState<Record<string, ProfileDoc>>({});
  const [slotsById, setSlotsById] = useState<Record<string, any>>({});

  const meIsAlumni = useMemo(
    () => isAlumniProfile(profile),
    [profile]
  );

  useEffect(() => {
    if (!selectedAlumni) setSubmitConfirmOpen(false);
  }, [selectedAlumni]);

  useEffect(() => {
    setAlumniRequestSortOpen(false);
    setAlumniAllStatusFilterOpen(false);
    setAlumniAllLimitOpen(false);
    setRejectTargetIds([]);
    setRejectReason("");
    setCalendarSelectedBooking(null);
    setCalendarSelectedSlot(null);
    if (alumniTab !== "requests") {
      setAlumniRequestsSelectMode(false);
      setSelectedAlumniRequestIds([]);
    }
  }, [alumniTab]);

  useEffect(() => {
    setMyBookingsLimitOpen(false);
    setMyBookingsStatusFilterOpen(false);
  }, [studentTab]);

  const backToAlumniRequests = useCallback(() => {
    setAlumniTab("requests");
  }, []);

  const backToStudentBrowse = useCallback(() => {
    setStudentTab("browse");
  }, []);

  const closeSelectedAlumni = useCallback(() => {
    setSelectedAlumni(null);
    setOpenSlots([]);
    setSelectedSlotIds([]);
    setSelectedDateKey(null);
  }, []);

  const closeViewingProfile = useCallback(() => {
    setViewingProfileId(null);
  }, []);

  const handleCancelBack = useCallback(() => {
    if (cancelSubmitting) return;
    setCancelTargetId(null);
    setCancelReason("");
  }, [cancelSubmitting]);

  const handleRejectBack = useCallback(() => {
    if (rejectSubmitting) return;
    setRejectTargetIds([]);
    setRejectReason("");
  }, [rejectSubmitting]);

  const handleCalendarSlotBack = useCallback(() => {
    if (availabilitySubmitting) return;
    setCalendarSelectedSlot(null);
  }, [availabilitySubmitting]);

  const closeCalendarSelectedBooking = useCallback(() => {
    setCalendarSelectedBooking(null);
  }, []);

  const closeAlumniAllStatusFilter = useCallback(() => {
    setAlumniAllStatusFilterOpen(false);
  }, []);

  const closeAlumniRequestSort = useCallback(() => {
    setAlumniRequestSortOpen(false);
  }, []);

  const closeMyBookingsStatusFilter = useCallback(() => {
    setMyBookingsStatusFilterOpen(false);
  }, []);

  const closeAlumniAllLimit = useCallback(() => {
    setAlumniAllLimitOpen(false);
  }, []);

  const closeMyBookingsLimit = useCallback(() => {
    setMyBookingsLimitOpen(false);
  }, []);

  const closeSubmitConfirm = useCallback(() => {
    setSubmitConfirmOpen(false);
  }, []);

  useAndroidBack(meIsAlumni && alumniTab !== "requests", backToAlumniRequests);
  useAndroidBack(!meIsAlumni && studentTab !== "browse", backToStudentBrowse);
  useAndroidBack(!meIsAlumni && studentTab === "browse" && !!selectedAlumni, closeSelectedAlumni);
  useAndroidBack(!!viewingProfileId, closeViewingProfile);
  useAndroidBack(!!cancelTargetId, handleCancelBack);
  useAndroidBack(rejectTargetIds.length > 0, handleRejectBack);
  useAndroidBack(!!calendarSelectedSlot, handleCalendarSlotBack);
  useAndroidBack(!!calendarSelectedBooking, closeCalendarSelectedBooking);
  useAndroidBack(alumniAllStatusFilterOpen, closeAlumniAllStatusFilter);
  useAndroidBack(alumniRequestSortOpen, closeAlumniRequestSort);
  useAndroidBack(myBookingsStatusFilterOpen, closeMyBookingsStatusFilter);
  useAndroidBack(alumniAllLimitOpen, closeAlumniAllLimit);
  useAndroidBack(myBookingsLimitOpen, closeMyBookingsLimit);
  useAndroidBack(submitConfirmOpen, closeSubmitConfirm);

  const openMyBookingsLimitMenu = useCallback(() => {
    setMyBookingsLimitOpen(true);
    requestAnimationFrame(() => {
      myBookingsLimitButtonRef.current?.measureInWindow?.(
        (x: number, y: number, width: number, height: number) => setMyBookingsLimitAnchor({ x, y, width, height })
      );
    });
  }, []);

  const openAlumniAllLimitMenu = useCallback(() => {
    setAlumniAllLimitOpen(true);
    requestAnimationFrame(() => {
      alumniAllLimitButtonRef.current?.measureInWindow?.(
        (x: number, y: number, width: number, height: number) => setAlumniAllLimitAnchor({ x, y, width, height })
      );
    });
  }, []);

  const alumniRequestSortLabel = useMemo(() => {
    if (alumniRequestSort === "latest") return "Most recent";
    if (alumniRequestSort === "oldest") return "Least recent";
    return "Upcoming date";
  }, [alumniRequestSort]);

  const myBookingsStatusFilterDisplay = useMemo(() => {
    const selected = new Set(myBookingsStatusFilters);
    const order: MyBookingsStatusKey[] = ["pending", "approved", "rejected", "cancelled", "expired"];
    const selectedOrdered = order.filter((k) => selected.has(k));

    const labelFor = (k: MyBookingsStatusKey) => {
      if (k === "pending") return "Pending";
      if (k === "approved") return "Approved";
      if (k === "rejected") return "Rejected";
      if (k === "cancelled") return "Cancelled";
      return "Expired";
    };

    if (selectedOrdered.length === 0) return { primary: "None", extra: 0 };
    if (selectedOrdered.length === 5) return { primary: "All", extra: 0 };
    if (selectedOrdered.length === 1) return { primary: labelFor(selectedOrdered[0]), extra: 0 };
    return { primary: labelFor(selectedOrdered[0]), extra: selectedOrdered.length - 1 };
  }, [myBookingsStatusFilters]);

  const alumniAllStatusFilterDisplay = useMemo(() => {
    const selected = new Set(alumniAllStatusFilters);
    const order: MyBookingsStatusKey[] = ["pending", "approved", "rejected", "cancelled", "expired"];
    const selectedOrdered = order.filter((k) => selected.has(k));

    const labelFor = (k: MyBookingsStatusKey) => {
      if (k === "pending") return "Pending";
      if (k === "approved") return "Approved";
      if (k === "rejected") return "Rejected";
      if (k === "cancelled") return "Cancelled";
      return "Expired";
    };

    if (selectedOrdered.length === 0) return { primary: "None", extra: 0 };
    if (selectedOrdered.length === 5) return { primary: "All", extra: 0 };
    if (selectedOrdered.length === 1) return { primary: labelFor(selectedOrdered[0]), extra: 0 };
    return { primary: labelFor(selectedOrdered[0]), extra: selectedOrdered.length - 1 };
  }, [alumniAllStatusFilters]);

  const sortedAlumniPendingBookings = useMemo(() => {
    const list = [...(alumniPendingBookingsDocs || [])];
    const now = Date.now();

    const createdMs = (b: any) => {
      const created = new Date(b?.$createdAt ?? "").getTime();
      if (!Number.isNaN(created)) return created;
      const start = new Date(b?.StartTime ?? "").getTime();
      return Number.isNaN(start) ? 0 : start;
    };

    const startMs = (b: any) => {
      const t = new Date(b?.StartTime ?? "").getTime();
      return Number.isNaN(t) ? Number.POSITIVE_INFINITY : t;
    };

    if (alumniRequestSort === "latest") {
      list.sort((a, b) => createdMs(b) - createdMs(a));
    } else if (alumniRequestSort === "oldest") {
      list.sort((a, b) => createdMs(a) - createdMs(b));
    } else {
      list.sort((a, b) => {
        const aStart = startMs(a);
        const bStart = startMs(b);
        const aFuture = aStart >= now;
        const bFuture = bStart >= now;
        if (aFuture !== bFuture) return aFuture ? -1 : 1;
        return Math.abs(aStart - now) - Math.abs(bStart - now);
      });
    }

    return list;
  }, [alumniPendingBookingsDocs, alumniRequestSort]);

  const alumniCalendarWeekStart = useMemo(() => {
    const base = startOfLocalWeek(new Date());
    const offset = Math.min(CALENDAR_MAX_WEEK_OFFSET, Math.max(CALENDAR_MIN_WEEK_OFFSET, alumniCalendarWeekOffset));
    return addLocalDays(base, offset * 7);
  }, [alumniCalendarWeekOffset]);

  const alumniCalendarWeekEnd = useMemo(() => addLocalDays(alumniCalendarWeekStart, 7), [alumniCalendarWeekStart]);

  const alumniCalendarDays = useMemo(() => {
    return Array.from({ length: 7 }, (_, i) => {
      const date = addLocalDays(alumniCalendarWeekStart, i);
      const start = new Date(date);
      start.setHours(0, 0, 0, 0);
      const end = addLocalDays(start, 1);
      return { date, start, end };
    });
  }, [alumniCalendarWeekStart]);

  const alumniCalendarBookings = useMemo(() => {
    const wantConfirmed = alumniCalendarShowConfirmed;
    const wantPending = alumniCalendarShowPending;
    if (!wantConfirmed && !wantPending) return [];

    return (alumniCalendarBookingsDocs || []).filter((b: any) => {
      const raw = String(b?.Status || "").toLowerCase();
      const isConfirmed = raw === "confirmed" || raw === "approved";
      const isPending = raw === "pending";

      if (isConfirmed && !wantConfirmed) return false;
      if (isPending && !wantPending) return false;
      if (!isConfirmed && !isPending) return false;

      const range = getBookingDateRange(b, slotsById);
      if (!range) return false;
      return range.end.getTime() > alumniCalendarWeekStart.getTime() && range.start.getTime() < alumniCalendarWeekEnd.getTime();
    });
  }, [alumniCalendarBookingsDocs, alumniCalendarShowConfirmed, alumniCalendarShowPending, alumniCalendarWeekEnd, alumniCalendarWeekStart, slotsById]);

  const alumniCalendarAvailabilitySlots = useMemo(() => {
    const showOpen = alumniCalendarEditAvailability;
    const list = (alumniCalendarSlots || []).filter((s) => {
      const range = getSlotDateRange(s);
      if (!range) return false;
      return range.end.getTime() > alumniCalendarWeekStart.getTime() && range.start.getTime() < alumniCalendarWeekEnd.getTime();
    });

    return list.filter((s) => {
      const st = String(s?.State || "").toLowerCase();
      if (st === "blocked") return true;
      if (showOpen && st === "open") return true;
      return false;
    });
  }, [alumniCalendarEditAvailability, alumniCalendarSlots, alumniCalendarWeekEnd, alumniCalendarWeekStart]);

  /**
   * Calculate the visible hour range for the alumni week calendar.
   */
  const alumniCalendarHourRange = useMemo(() => {
    let minHour = 9;
    let maxHour = 18;

    const consider = (range: { start: Date; end: Date } | null) => {
      if (!range) return;
      minHour = Math.min(minHour, range.start.getHours());
      maxHour = Math.max(maxHour, range.end.getHours() + (range.end.getMinutes() > 0 ? 1 : 0));
    };

    for (const b of alumniCalendarBookings) consider(getBookingDateRange(b, slotsById));
    for (const s of alumniCalendarAvailabilitySlots) consider(getSlotDateRange(s));

    minHour = Math.max(9, Math.min(minHour, 20));
    maxHour = Math.max(minHour + 1, Math.min(maxHour, 22));
    return { startHour: minHour, endHour: maxHour };
  }, [alumniCalendarAvailabilitySlots, alumniCalendarBookings, slotsById]);

  const alumniCalendarBlocksByDay = useMemo(() => {
    const { startHour, endHour } = alumniCalendarHourRange;
    const rangeMinutes = (endHour - startHour) * 60;

    type Interval = { booking: any; startMin: number; endMin: number; col?: number };

    const dayIntervals: Interval[][] = Array.from({ length: 7 }, () => []);

    for (const booking of alumniCalendarBookings) {
      const range = getBookingDateRange(booking, slotsById);
      if (!range) continue;
      const { start, end } = range;

      for (let i = 0; i < alumniCalendarDays.length; i += 1) {
        const day = alumniCalendarDays[i];
        const clipStart = start.getTime() < day.start.getTime() ? day.start : start;
        const clipEnd = end.getTime() > day.end.getTime() ? day.end : end;
        if (clipEnd.getTime() <= clipStart.getTime()) continue;

        const startMinRaw = clipStart.getHours() * 60 + clipStart.getMinutes() - startHour * 60;
        const endMinRaw = clipEnd.getHours() * 60 + clipEnd.getMinutes() - startHour * 60;
        const startMin = Math.max(0, Math.min(startMinRaw, rangeMinutes));
        const endMin = Math.max(0, Math.min(endMinRaw, rangeMinutes));
        if (endMin <= startMin) continue;

        dayIntervals[i].push({ booking, startMin, endMin });
      }
    }

    const blocks = dayIntervals.map((intervals) => {
      const sorted = [...intervals].sort((a, b) => {
        if (a.startMin !== b.startMin) return a.startMin - b.startMin;
        return (b.endMin - b.startMin) - (a.endMin - a.startMin);
      });

      const active: { endMin: number; col: number }[] = [];
      let maxCols = 1;

      for (const it of sorted) {
        for (let j = active.length - 1; j >= 0; j -= 1) {
          if (active[j].endMin <= it.startMin) active.splice(j, 1);
        }
        const used = new Set(active.map((a) => a.col));
        let col = 0;
        while (used.has(col)) col += 1;
        it.col = col;
        active.push({ endMin: it.endMin, col });
        maxCols = Math.max(maxCols, active.length);
      }

      return {
        maxCols,
        blocks: sorted.map((it) => ({
          booking: it.booking,
          top: (it.startMin / 60) * CALENDAR_HOUR_HEIGHT,
          height: ((it.endMin - it.startMin) / 60) * CALENDAR_HOUR_HEIGHT,
          col: it.col ?? 0,
          cols: maxCols,
        })),
      };
    });

    return { startHour, endHour, blocks };
  }, [alumniCalendarBookings, alumniCalendarDays, alumniCalendarHourRange, slotsById]);

  const alumniCalendarAvailabilityBlocksByDay = useMemo(() => {
    const { startHour, endHour } = alumniCalendarHourRange;
    const rangeMinutes = (endHour - startHour) * 60;

    const dayBlocks: Array<Array<{ slot: AvailabilitySlotDoc; top: number; height: number }>> = Array.from(
      { length: 7 },
      () => []
    );

    for (const slot of alumniCalendarAvailabilitySlots) {
      const range = getSlotDateRange(slot);
      if (!range) continue;
      const { start, end } = range;

      for (let i = 0; i < alumniCalendarDays.length; i += 1) {
        const day = alumniCalendarDays[i];
        const clipStart = start.getTime() < day.start.getTime() ? day.start : start;
        const clipEnd = end.getTime() > day.end.getTime() ? day.end : end;
        if (clipEnd.getTime() <= clipStart.getTime()) continue;

        const startMinRaw = clipStart.getHours() * 60 + clipStart.getMinutes() - startHour * 60;
        const endMinRaw = clipEnd.getHours() * 60 + clipEnd.getMinutes() - startHour * 60;
        const startMin = Math.max(0, Math.min(startMinRaw, rangeMinutes));
        const endMin = Math.max(0, Math.min(endMinRaw, rangeMinutes));
        if (endMin <= startMin) continue;

        dayBlocks[i].push({
          slot,
          top: (startMin / 60) * CALENDAR_HOUR_HEIGHT,
          height: ((endMin - startMin) / 60) * CALENDAR_HOUR_HEIGHT,
        });
      }
    }

    for (const blocks of dayBlocks) {
      blocks.sort((a, b) => (a.top - b.top) || (b.height - a.height));
    }

    return dayBlocks;
  }, [alumniCalendarAvailabilitySlots, alumniCalendarDays, alumniCalendarHourRange]);

  const refreshAlumniCalendarSlots = useCallback(async () => {
    if (!user) return;
    const fromIso = alumniCalendarWeekStart.toISOString();
    const toIso = alumniCalendarWeekEnd.toISOString();
    const docs = await listSlotsForAlumni({ alumniId: user.$id, fromIso, toIso, limit: 800 });
    setAlumniCalendarSlots(docs);
  }, [alumniCalendarWeekEnd, alumniCalendarWeekStart, user]);

  useEffect(() => {
    if (!meIsAlumni || !user) return;
    if (alumniTab !== "calendar") return;
    let cancelled = false;

    (async () => {
      try {
        await ensureSlotsAhead(user.$id, 14);
      } catch {}

      try {
        const fromIso = alumniCalendarWeekStart.toISOString();
        const toIso = alumniCalendarWeekEnd.toISOString();
        const [slotDocs, bookingDocs] = await Promise.all([
          listSlotsForAlumni({ alumniId: user.$id, fromIso, toIso, limit: 800 }),
          listAlumniBookingsForRange({ alumniId: user.$id, fromIso, toIso, limit: 500 }),
        ]);
        if (!cancelled) {
          setAlumniCalendarSlots(slotDocs);
          setAlumniCalendarBookingsDocs(bookingDocs);
        }
      } catch {}
    })();

    return () => {
      cancelled = true;
    };
  }, [alumniCalendarWeekEnd, alumniCalendarWeekStart, alumniTab, meIsAlumni, user]);

  useEffect(() => {
    if (!alumniRequestsSelectMode) return;
    const allowed = new Set((alumniPendingBookingsDocs || []).map((b: any) => String(b?.$id)));
    setSelectedAlumniRequestIds((prev) => prev.filter((id) => allowed.has(String(id))));
  }, [alumniPendingBookingsDocs, alumniRequestsSelectMode]);

  const filteredAlumniList = useMemo(() => {
    const q = alumniSearch.trim().toLowerCase();
    if (!q) return alumniList;
    return alumniList.filter((a) => {
      if (String(a.displayName || "").toLowerCase().includes(q)) return true;
      return parseProfileTags(a.tags).interests.some((tag) => tag.toLowerCase().includes(q));
    });
  }, [alumniList, alumniSearch]);

  /**
   * Build the visible student booking list using status filters and page size.
   */
  const visibleStudentBookings = useMemo(() => {
    const selected = new Set(myBookingsStatusFilters);
    const statusKey = (status: unknown): MyBookingsStatusKey | null => {
      const raw = String(status || "").toLowerCase();
      if (raw === "confirmed" || raw === "approved") return "approved";
      if (raw === "pending") return "pending";
      if (raw === "rejected") return "rejected";
      if (raw === "cancelled") return "cancelled";
      if (raw === "expired") return "expired";
      return null;
    };
    const statusMatches = (status: unknown) => {
      const key = statusKey(status);
      if (!key) return false;
      return selected.has(key);
    };

    const createdMs = (b: any) => {
      const created = new Date(b?.$createdAt ?? "").getTime();
      if (!Number.isNaN(created)) return created;
      const start = new Date(b?.StartTime ?? "").getTime();
      return Number.isNaN(start) ? 0 : start;
    };

    return [...studentBookings]
      .filter((b) => statusMatches(b?.Status))
      .sort((a, b) => createdMs(b) - createdMs(a))
      .slice(0, myBookingsLimit);
  }, [myBookingsLimit, myBookingsStatusFilters, studentBookings]);

  /**
   * Build the visible alumni booking list using status filters.
   */
  const visibleAlumniAllBookings = useMemo(() => {
    const selected = new Set(alumniAllStatusFilters);
    const statusKey = (status: unknown): MyBookingsStatusKey | null => {
      const raw = String(status || "").toLowerCase();
      if (raw === "confirmed" || raw === "approved") return "approved";
      if (raw === "pending") return "pending";
      if (raw === "rejected") return "rejected";
      if (raw === "cancelled") return "cancelled";
      if (raw === "expired") return "expired";
      return null;
    };
    const statusMatches = (status: unknown) => {
      const key = statusKey(status);
      if (!key) return false;
      return selected.has(key);
    };

    const createdMs = (b: any) => {
      const created = new Date(b?.$createdAt ?? "").getTime();
      if (!Number.isNaN(created)) return created;
      const start = new Date(b?.StartTime ?? "").getTime();
      return Number.isNaN(start) ? 0 : start;
    };

    return [...alumniAllBookingsDocs]
      .filter((b) => statusMatches(b?.Status))
      .sort((a, b) => createdMs(b) - createdMs(a));
  }, [alumniAllBookingsDocs, alumniAllStatusFilters]);

  const refreshStudentBookings = useCallback(async () => {
    if (!user) return;
    const docs = await listStudentBookings(user.$id);
    setStudentBookings(docs);
  }, [user]);

  const refreshAlumniPendingBookings = useCallback(async () => {
    if (!user) return;
    const docs = await listAlumniPendingBookings(user.$id);
    setAlumniPendingBookingsDocs(docs);
  }, [user]);

  const refreshAlumniCalendarBookings = useCallback(async () => {
    if (!user) return;
    const fromIso = alumniCalendarWeekStart.toISOString();
    const toIso = alumniCalendarWeekEnd.toISOString();
    const docs = await listAlumniBookingsForRange({ alumniId: user.$id, fromIso, toIso, limit: 500 });
    setAlumniCalendarBookingsDocs(docs);
  }, [alumniCalendarWeekEnd, alumniCalendarWeekStart, user]);

  const refreshAlumniAllBookings = useCallback(async () => {
    const alumniId = user?.$id;
    if (!alumniId) return;
    const requestId = ++alumniAllRequestIdRef.current;
    setError(null);
    setAlumniAllLoading(true);
    setAlumniAllLoadingMore(false);
    try {
      const page = await listAlumniBookingsPage({ alumniId, limit: alumniAllLimit, cursorAfter: null });
      if (requestId !== alumniAllRequestIdRef.current) return;
      setAlumniAllBookingsDocs(page.documents || []);
      setAlumniAllCursorAfter(page.nextCursor || null);
      setAlumniAllHasMore(!!page.hasMore);
    } catch (e: any) {
      const msg = String(e?.message || e);
      setError(msg || "Failed to load requests.");
    } finally {
      setAlumniAllLoading(false);
    }
  }, [alumniAllLimit, user?.$id]);

  const loadMoreAlumniAllBookings = useCallback(async () => {
    const alumniId = user?.$id;
    if (!alumniId) return;
    if (alumniAllLoading || alumniAllLoadingMore) return;
    if (!alumniAllHasMore) return;

    setError(null);
    setAlumniAllLoadingMore(true);
    try {
      const page = await listAlumniBookingsPage({ alumniId, limit: alumniAllLimit, cursorAfter: alumniAllCursorAfter });
      const nextDocs = page.documents || [];
      setAlumniAllBookingsDocs((prev) => [...prev, ...nextDocs]);
      setAlumniAllCursorAfter(page.nextCursor || null);
      setAlumniAllHasMore(!!page.hasMore);
    } catch (e: any) {
      const msg = String(e?.message || e);
      setError(msg || "Failed to load more requests.");
    } finally {
      setAlumniAllLoadingMore(false);
    }
  }, [alumniAllCursorAfter, alumniAllHasMore, alumniAllLimit, alumniAllLoading, alumniAllLoadingMore, user?.$id]);

  useEffect(() => {
    if (!meIsAlumni || !user?.$id) return;
    if (alumniTab !== "all") return;
    void refreshAlumniAllBookings();
  }, [alumniAllLimit, alumniTab, meIsAlumni, refreshAlumniAllBookings, user?.$id]);

  const refreshAlumniList = useCallback(async () => {
    const docs = await listAlumniProfiles(200);
    setAlumniList(docs);
  }, []);

  const refreshSlots = useCallback(
    async (alumniId: string) => {
      const now = new Date();
      const fromIso = now.toISOString();
      const toIso = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString();
      const docs = await listOpenSlotsForAlumni({ alumniId, fromIso, toIso, limit: 300 });
      setOpenSlots(docs);
    },
    []
  );

  const calendarDays = useMemo(() => {
    const base = startOfUtcDay(new Date());
    return Array.from({ length: 7 }, (_, i) => {
      const d = addUtcDays(base, i);
      const key = d.toISOString().slice(0, 10);
      return {
        key,
        weekday: WEEKDAYS[d.getUTCDay()],
        day: d.getUTCDate(),
        month: MONTHS[d.getUTCMonth()],
      };
    });
  }, []);

  const slotsByDateKey = useMemo(() => {
    const map: Record<string, any[]> = {};
    for (const slot of openSlots) {
      const key = toDateKeyUtc(slot.StartTime);
      (map[key] ||= []).push(slot);
    }
    for (const key of Object.keys(map)) {
      map[key].sort((a, b) => String(a.StartTime).localeCompare(String(b.StartTime)));
    }
    return map;
  }, [openSlots]);

  const openSlotsById = useMemo(() => {
    const map: Record<string, any> = {};
    for (const s of openSlots) {
      const id = String(s?.$id || "");
      if (!id) continue;
      map[id] = s;
    }
    return map;
  }, [openSlots]);

  const confirmRequestSlots = useMemo(() => {
    const byId = new Map<string, any>();
    for (const s of openSlots) {
      if (s?.$id) byId.set(String(s.$id), s);
    }

    const list = selectedSlotIds
      .map((id) => slotsById[id] || byId.get(id))
      .filter(Boolean)
      .sort((a: any, b: any) => String(a.StartTime || "").localeCompare(String(b.StartTime || "")));

    return list;
  }, [openSlots, selectedSlotIds, slotsById]);

  useEffect(() => {
    if (!selectedAlumni) {
      setSelectedDateKey(null);
      return;
    }

    if (selectedDateKey && calendarDays.some((d) => d.key === selectedDateKey)) {
      return;
    }

    const firstWithSlots = calendarDays.find((d) => (slotsByDateKey[d.key]?.length ?? 0) > 0);
    setSelectedDateKey(firstWithSlots?.key || calendarDays[0]?.key || null);
  }, [calendarDays, selectedAlumni, selectedDateKey, slotsByDateKey]);

  /**
   * Refresh the screen's primary datasets for the current member role.
   */
  const refresh = useCallback(async () => {
    setError(null);
    setLoading(true);
    try {
      if (meIsAlumni && user) {
        await refreshAlumniPendingBookings();

        void ensureSlots(user.$id).catch((e: any) => {
          const msg = String(e?.message || e);
          console.warn("[Bookings] ensureSlots failed:", msg);
          setError(msg);
        });
        void expireMyPendingBookings().catch((e: any) => {
          const msg = String(e?.message || e);
          console.warn("[Bookings] expireMyPending failed:", msg);
          setError(msg);
          if (msg.toLowerCase().includes("outdated") || msg.toLowerCase().includes("unknown action")) {
            expireUnsupportedRef.current = true;
          }
        });
      } else {
        await Promise.all([refreshAlumniList(), refreshStudentBookings()]);

        void expireMyPendingBookings().catch((e: any) => {
          const msg = String(e?.message || e);
          console.warn("[Bookings] expireMyPending failed:", msg);
          setError(msg);
          if (msg.toLowerCase().includes("outdated") || msg.toLowerCase().includes("unknown action")) {
            expireUnsupportedRef.current = true;
          }
        });
      }

      if (user && legacyTimeRepairRef.current !== user.$id) {
        legacyTimeRepairRef.current = user.$id;
        void repairMyBookingTimes().then((response: any) => {
          const repairedBookings = Number(response?.result?.repairedBookings ?? 0);
          const repairedSlots = Number(response?.result?.repairedSlots ?? 0);
          if (repairedBookings < 1 && repairedSlots < 1) return;

          if (meIsAlumni) {
            void refreshAlumniPendingBookings();
            if (alumniTab === "all") void refreshAlumniAllBookings();
            if (alumniTab === "calendar") void Promise.all([refreshAlumniCalendarBookings(), refreshAlumniCalendarSlots()]);
            return;
          }

          void refreshStudentBookings();
        }).catch((e: any) => {
          const msg = String(e?.message || e);
          console.warn("[Bookings] repairMyBookingTimes failed:", msg);
        });
      }
    } catch (e: any) {
      setError(e?.message || "Failed to load bookings.");
    } finally {
      setLoading(false);
    }
  }, [
    alumniTab,
    meIsAlumni,
    refreshAlumniAllBookings,
    refreshAlumniCalendarBookings,
    refreshAlumniCalendarSlots,
    refreshAlumniList,
    refreshAlumniPendingBookings,
    refreshStudentBookings,
    user,
  ]);

  useEffect(() => {
    void refresh();
  }, [meIsAlumni, user?.$id]);

  /**
   * Run periodic expiry syncs while bookings are visible and relevant.
   */
  useEffect(() => {
    if (!user) return;
    if (!meIsAlumni && studentTab !== "myBookings") return;
    let cancelled = false;

    const tick = async () => {
      if (cancelled) return;
      if (expireUnsupportedRef.current) return;
      if (expireTickInFlightRef.current) return;
      expireTickInFlightRef.current = true;
      try {
        await expireMyPendingBookings();
      } catch (e: any) {
        const msg = String(e?.message || e);
        console.warn("[Bookings] background expireMyPending failed:", msg);
        if (msg.toLowerCase().includes("outdated") || msg.toLowerCase().includes("unknown action")) {
          expireUnsupportedRef.current = true;
        }
      } finally {
        expireTickInFlightRef.current = false;
      }

	      if (cancelled) return;
      try {
        if (meIsAlumni) {
          await refreshAlumniPendingBookings();
          if (alumniTab === "calendar") await Promise.all([refreshAlumniCalendarBookings(), refreshAlumniCalendarSlots()]);
        } else {
          await refreshStudentBookings();
        }
      } catch (e: any) {}
    };

    const id = setInterval(() => {
      void tick();
    }, 60_000);

    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [alumniTab, meIsAlumni, refreshAlumniCalendarBookings, refreshAlumniCalendarSlots, refreshAlumniPendingBookings, refreshStudentBookings, studentTab, user]);

  /**
   * Preload profile documents needed to decorate booking lists.
   */
  useEffect(() => {
    const ids = new Set<string>();
    for (const b of studentBookings) ids.add(b.AlumniId);
    for (const b of alumniPendingBookingsDocs) ids.add(b.StudentId);
    for (const b of alumniAllBookingsDocs) ids.add(b.StudentId);
    for (const b of alumniCalendarBookingsDocs) ids.add(b.StudentId);

    const missing = Array.from(ids).filter((id) => !profilesById[id]);
    if (missing.length === 0) return;

    let cancelled = false;
    (async () => {
      try {
        const fetched: Record<string, ProfileDoc> = {};
        for (const id of missing.slice(0, 30)) {
          try {
            const p = await fetchProfileById(id);
            fetched[id] = p;
          } catch {}
        }
        if (!cancelled && Object.keys(fetched).length > 0) {
          setProfilesById((prev) => ({ ...prev, ...fetched }));
        }
      } catch {}
    })();

    return () => {
      cancelled = true;
    };
  }, [alumniAllBookingsDocs, alumniCalendarBookingsDocs, alumniPendingBookingsDocs, profilesById, studentBookings]);

  /**
   * Preload slot documents used for detailed multi-slot booking displays.
   */
  useEffect(() => {
    const ids = new Set<string>();
    const allBookings = [
      ...studentBookings,
      ...alumniPendingBookingsDocs,
      ...alumniAllBookingsDocs,
      ...alumniCalendarBookingsDocs,
    ];
    for (const b of allBookings) {
      const slotIds = Array.isArray(b.SlotIds) ? b.SlotIds : [];
      for (const id of slotIds) ids.add(id);
    }

    const missing = Array.from(ids).filter((id) => !slotsById[id]);
    if (missing.length === 0) return;

    let cancelled = false;
    (async () => {
      try {
        const fetched: Record<string, any> = {};
        for (const id of missing.slice(0, 50)) {
          try {
            const s = await fetchSlotById(id);
            fetched[id] = s;
          } catch {}
        }
        if (!cancelled && Object.keys(fetched).length > 0) {
          setSlotsById((prev) => ({ ...prev, ...fetched }));
        }
      } catch {}
    })();

    return () => {
      cancelled = true;
    };
  }, [alumniAllBookingsDocs, alumniCalendarBookingsDocs, alumniPendingBookingsDocs, slotsById, studentBookings]);

  /**
   * Render one or more booking time ranges, preferring slot-level data when available.
   */
  const renderBookingTimes = useCallback(
    (booking: any, showCalendarIcon = false) => {
      const slotIds = Array.isArray(booking.SlotIds) ? booking.SlotIds : [];
      const slotEntries = slotIds
        .map((id: string) => {
          const slot = slotsById[id];
          const range = getSlotDateRange(slot);
          return slot && range ? { slot, range } : null;
        })
        .filter(Boolean) as Array<{ slot: any; range: { start: Date; end: Date } }>;

      if (slotEntries.length === 0 || slotEntries.length !== slotIds.length) {
        const bookingLabel = formatUtcDateRange(getBookingDateRange(booking, slotsById));
        if (!showCalendarIcon) {
          return <Text className="text-slate-300 text-sm mt-1">{bookingLabel}</Text>;
        }

        return (
          <View className="flex-row items-center mt-1">
            <View className="w-8 items-center mr-2">
              <Ionicons name="calendar-outline" size={16} color="#94a3b8" />
            </View>
            <Text className="text-slate-300 text-sm">{bookingLabel}</Text>
          </View>
        );
      }

      const sorted = [...slotEntries].sort((a, b) => a.range.start.getTime() - b.range.start.getTime());
      return (
        <View className="mt-1">
          {sorted.map((entry) =>
            showCalendarIcon ? (
              <View key={entry.slot.$id} className="flex-row items-center">
                <View className="w-8 items-center mr-2">
                  <Ionicons name="calendar-outline" size={16} color="#94a3b8" />
                </View>
                <Text className="text-slate-300 text-sm">{formatUtcDateRange(entry.range)}</Text>
              </View>
            ) : (
              <Text key={entry.slot.$id} className="text-slate-300 text-sm">
                {formatUtcDateRange(entry.range)}
              </Text>
            )
          )}
        </View>
      );
    },
    [slotsById]
  );

  const toggleSlot = useCallback(
    (slot: any) => {
      const slotId = String(slot?.$id || slot || "");
      if (!slotId) return;

      if (selectedSlotIds.includes(slotId)) {
        setSelectedSlotIds((prev) => prev.filter((x) => x !== slotId));
        return;
      }

      if (selectedSlotIds.length >= 2) return;

      if (selectedSlotIds.length === 1) {
        const first = openSlotsById[String(selectedSlotIds[0])] || null;
        const second = openSlotsById[slotId] || slot || null;

        const firstRange = getSlotDateRange(first);
        const secondRange = getSlotDateRange(second);
        const aStart = firstRange?.start.getTime() ?? Number.NaN;
        const aEnd = firstRange?.end.getTime() ?? Number.NaN;
        const bStart = secondRange?.start.getTime() ?? Number.NaN;
        const bEnd = secondRange?.end.getTime() ?? Number.NaN;

        const valid = !Number.isNaN(aStart) && !Number.isNaN(aEnd) && !Number.isNaN(bStart) && !Number.isNaN(bEnd);
        const consecutive = valid && (aEnd === bStart || bEnd === aStart);
        if (!consecutive) {
          setError("To book 2 slots, select consecutive times.");
          return;
        }
      }

      setSelectedSlotIds((prev) => [...prev, slotId]);
    },
    [openSlotsById, selectedSlotIds]
  );

  const handleSelectAlumni = useCallback(async (alumni: ProfileDoc) => {
    setSelectedAlumni(alumni);
    setSelectedSlotIds([]);
    setSelectedDateKey(null);
    setMessage("");
    setError(null);
    setLoading(true);
    try {
      await ensureSlots(alumni.$id);
      await refreshSlots(alumni.$id);
    } catch (e: any) {
      setError(e?.message || "Failed to load availability.");
    } finally {
      setLoading(false);
    }
  }, [refreshSlots]);

  const handleSubmitRequest = useCallback(async () => {
    if (!selectedAlumni || selectedSlotIds.length === 0) return;
    setError(null);
    setLoading(true);
    try {
      await requestBooking({
        alumniId: selectedAlumni.$id,
        slotIds: selectedSlotIds,
        message: message.trim() ? message.trim() : undefined,
      });
      setSelectedSlotIds([]);
      setMessage("");
      await Promise.all([refreshSlots(selectedAlumni.$id), refreshStudentBookings()]);
    } catch (e: any) {
      setError(e?.message || "Request failed.");
    } finally {
      setLoading(false);
    }
  }, [message, refreshSlots, refreshStudentBookings, selectedAlumni, selectedSlotIds]);

  const handleCancel = useCallback((bookingId: string) => {
    setCancelTargetId(bookingId);
    setCancelReason("");
  }, []);

  const handleConfirmCancel = useCallback(async () => {
    if (!cancelTargetId) return;
    const reason = cancelReason.trim();
    if (!reason) return;

    setError(null);
    setCancelSubmitting(true);
    try {
      if (meIsAlumni) {
        await cancelBookingAsAlumni(cancelTargetId, reason);
        setCancelTargetId(null);
        setCancelReason("");

        const refreshes: Promise<any>[] = [];
        if (alumniTab === "calendar") refreshes.push(refreshAlumniCalendarBookings(), refreshAlumniCalendarSlots());
        if (alumniTab === "all") refreshes.push(refreshAlumniAllBookings());
        if (alumniTab === "requests") refreshes.push(refreshAlumniPendingBookings());
        await Promise.allSettled(refreshes);
      } else {
        await cancelBooking(cancelTargetId, reason);
        setCancelTargetId(null);
        setCancelReason("");
        await refreshStudentBookings();
      }
    } catch (e: any) {
      setError(e?.message || "Cancel failed.");
    } finally {
      setCancelSubmitting(false);
    }
  }, [
    alumniTab,
    cancelReason,
    cancelTargetId,
    meIsAlumni,
    refreshAlumniAllBookings,
    refreshAlumniCalendarBookings,
    refreshAlumniCalendarSlots,
    refreshAlumniPendingBookings,
    refreshStudentBookings,
  ]);

	  const handleApprove = useCallback(async (bookingId: string) => {
	    setError(null);
	    setLoading(true);
	    try {
	      await approveBooking(bookingId);
	      await refreshAlumniPendingBookings();
	      if (alumniTab === "calendar") await Promise.all([refreshAlumniCalendarBookings(), refreshAlumniCalendarSlots()]);
	      if (alumniTab === "all") await refreshAlumniAllBookings();
	    } catch (e: any) {
	      setError(e?.message || "Approve failed.");
	    } finally {
	      setLoading(false);
	    }
	  }, [alumniTab, refreshAlumniAllBookings, refreshAlumniCalendarBookings, refreshAlumniCalendarSlots, refreshAlumniPendingBookings]);

  const handleOpenReject = useCallback((bookingId: string) => {
    setRejectTargetIds([bookingId]);
    setRejectReason("");
  }, []);

	  const handleReject = useCallback(async () => {
	    const ids = (rejectTargetIds || []).map((id) => String(id)).filter(Boolean);
	    if (ids.length === 0) return;
	    const reason = rejectReason.trim();
	    if (!reason) return;

    setError(null);
    setRejectSubmitting(true);
    try {
      const results = await settleInBatches(ids, 5, async (id) => {
        await rejectBooking(id, reason);
      });
      const failed = results.filter((r) => !r.ok);

	      setRejectTargetIds([]);
	      setRejectReason("");
	      setAlumniRequestsSelectMode(false);
	      setSelectedAlumniRequestIds([]);
	      await refreshAlumniPendingBookings();
	      if (alumniTab === "calendar") await Promise.all([refreshAlumniCalendarBookings(), refreshAlumniCalendarSlots()]);
	      if (alumniTab === "all") await refreshAlumniAllBookings();

	      if (failed.length > 0) {
	        setError(`Rejected ${ids.length - failed.length}/${ids.length}. Failed: ${failed.length}`);
	      }
    } catch (e: any) {
      setError(e?.message || "Reject failed.");
    } finally {
      setRejectSubmitting(false);
    }
	  }, [alumniTab, refreshAlumniAllBookings, refreshAlumniCalendarBookings, refreshAlumniCalendarSlots, refreshAlumniPendingBookings, rejectReason, rejectTargetIds]);

  const toggleExpandedAlumniNote = useCallback((bookingId: string) => {
    setExpandedAlumniNoteById((prev) => ({ ...prev, [bookingId]: !prev[bookingId] }));
  }, []);

  const toggleExpandedAlumniRejectReason = useCallback((bookingId: string) => {
    setExpandedAlumniRejectReasonById((prev) => ({ ...prev, [bookingId]: !prev[bookingId] }));
  }, []);

  const toggleExpandedStudentNote = useCallback((bookingId: string) => {
    setExpandedStudentNoteById((prev) => ({ ...prev, [bookingId]: !prev[bookingId] }));
  }, []);

  const toggleExpandedInterests = useCallback((profileId: string) => {
    setExpandedInterestsByProfileId((prev) => ({ ...prev, [profileId]: !prev[profileId] }));
  }, []);

  const toggleSelectAlumniRequest = useCallback((bookingId: string) => {
    const id = String(bookingId);
    setSelectedAlumniRequestIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      return [...prev, id];
    });
  }, []);

  const selectAllAlumniRequests = useCallback(() => {
    setSelectedAlumniRequestIds((prev) => {
      const all = sortedAlumniPendingBookings.map((b: any) => String(b?.$id)).filter(Boolean);
      const prevSet = new Set(prev.map((id) => String(id)));
      const allSelected = all.length > 0 && all.every((id) => prevSet.has(id));
      return allSelected ? [] : all;
    });
  }, [sortedAlumniPendingBookings]);

	  const handleApproveSelected = useCallback(async () => {
	    const ids = (selectedAlumniRequestIds || []).map((id) => String(id)).filter(Boolean);
	    if (ids.length === 0) return;
	    setError(null);
	    setAlumniRequestsSubmitting(true);
    try {
      const results = await settleInBatches(ids, 5, async (id) => {
        await approveBooking(id);
      });
      const failed = results.filter((r) => !r.ok);

	      setAlumniRequestsSelectMode(false);
	      setSelectedAlumniRequestIds([]);
	      await refreshAlumniPendingBookings();
	      if (alumniTab === "calendar") await Promise.all([refreshAlumniCalendarBookings(), refreshAlumniCalendarSlots()]);
	      if (alumniTab === "all") await refreshAlumniAllBookings();

	      if (failed.length > 0) {
	        setError(`Approved ${ids.length - failed.length}/${ids.length}. Failed: ${failed.length}`);
	      }
    } catch (e: any) {
      setError(e?.message || "Bulk approve failed.");
    } finally {
      setAlumniRequestsSubmitting(false);
    }
	  }, [alumniTab, refreshAlumniAllBookings, refreshAlumniCalendarBookings, refreshAlumniCalendarSlots, refreshAlumniPendingBookings, selectedAlumniRequestIds]);

  const openRejectSelected = useCallback(() => {
    const ids = (selectedAlumniRequestIds || []).map((id) => String(id)).filter(Boolean);
    if (ids.length === 0) return;
    setRejectTargetIds(ids);
    setRejectReason("");
  }, [selectedAlumniRequestIds]);

  const updateAvailabilitySlotState = useCallback(
    async (slotId: string, nextState: "open" | "blocked") => {
      setError(null);
      setAvailabilitySubmitting(true);
      try {
        await setAvailabilitySlotState(slotId, nextState);
        setCalendarSelectedSlot((prev) => (prev && String(prev.$id) === String(slotId) ? { ...prev, State: nextState } : prev));
        await refreshAlumniCalendarSlots();
      } catch (e: any) {
        setError(e?.message || "Failed to update availability.");
      } finally {
        setAvailabilitySubmitting(false);
      }
    },
    [refreshAlumniCalendarSlots]
  );

  const updateAvailabilityForLocalDay = useCallback(
    async (dayStartLocal: Date, fromState: "open" | "blocked", toState: "open" | "blocked") => {
      setError(null);
      setAvailabilitySubmitting(true);
      try {
        const start = new Date(dayStartLocal);
        start.setHours(0, 0, 0, 0);
        const end = addLocalDays(start, 1);

        const ids = (alumniCalendarSlots || [])
          .filter((s) => {
            const st = String(s?.State || "").toLowerCase();
            if (st !== fromState) return false;
            const t = new Date(s?.StartTime ?? "").getTime();
            if (Number.isNaN(t)) return false;
            return t >= start.getTime() && t < end.getTime();
          })
          .map((s) => String(s.$id))
          .filter(Boolean);

        if (ids.length === 0) return;

        await settleInBatches(ids, 6, async (id) => {
          await setAvailabilitySlotState(id, toState);
        });

        setCalendarSelectedSlot((prev) => {
          if (!prev) return prev;
          const prevStart = new Date(prev?.StartTime ?? "").getTime();
          if (Number.isNaN(prevStart)) return prev;
          const inDay = prevStart >= start.getTime() && prevStart < end.getTime();
          const st = String(prev?.State || "").toLowerCase();
          if (!inDay || st !== fromState) return prev;
          return { ...prev, State: toState };
        });

        await refreshAlumniCalendarSlots();
      } catch (e: any) {
        setError(e?.message || "Failed to update availability.");
      } finally {
        setAvailabilitySubmitting(false);
      }
    },
    [alumniCalendarSlots, refreshAlumniCalendarSlots]
  );

  const alumniRequestsSelectedCount = selectedAlumniRequestIds.length;
  const alumniRequestsPendingCount = sortedAlumniPendingBookings.length;
  const alumniRequestsBusy = alumniRequestsSubmitting || rejectSubmitting;

  if (viewingProfileId) {
    return <ProfileViewerScreen userId={viewingProfileId} onBack={() => setViewingProfileId(null)} />;
  }

  if (!user) {
    return (
      <View className="flex-1 bg-[#000814] items-center justify-center">
        <Text className="text-slate-300">Please sign in.</Text>
      </View>
    );
  }

  return (
    <View className="flex-1 bg-[#000814]">
      <View className="bg-[#050C19] border-b border-white/10 px-4 pt-12 pb-4">
        <Text className="text-white font-bold text-xl">Bookings</Text>
      </View>

      {error && (
        <View className="px-4 py-3 bg-red-500/10 border-b border-red-500/20">
          <Text className="text-red-200 text-sm">{error}</Text>
        </View>
      )}

      {loading ? (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator size="large" color="#5eb3f8" />
        </View>
      ) : meIsAlumni ? (
        <View className="flex-1">
	          <View className="flex-row border-b border-white/10">
	            <TouchableOpacity
	              onPress={() => setAlumniTab("requests")}
	              className={`flex-1 py-3 items-center ${alumniTab === "requests" ? "border-b-2 border-[#5eb3f8]" : ""}`}
	            >
	              <Text className={`${alumniTab === "requests" ? "text-[#5eb3f8]" : "text-slate-400"}`}>Requests</Text>
	            </TouchableOpacity>
	            <TouchableOpacity
	              onPress={() => setAlumniTab("all")}
	              className={`flex-1 py-3 items-center ${alumniTab === "all" ? "border-b-2 border-[#5eb3f8]" : ""}`}
	            >
	              <Text className={`${alumniTab === "all" ? "text-[#5eb3f8]" : "text-slate-400"}`}>All requests</Text>
	            </TouchableOpacity>
	            <TouchableOpacity
	              onPress={() => setAlumniTab("calendar")}
	              className={`flex-1 py-3 items-center ${alumniTab === "calendar" ? "border-b-2 border-[#5eb3f8]" : ""}`}
	            >
	              <Text className={`${alumniTab === "calendar" ? "text-[#5eb3f8]" : "text-slate-400"}`}>Calendar</Text>
	            </TouchableOpacity>
	          </View>

          {alumniTab === "requests" && (
            <View className="px-4 py-3 border-b border-white/10">
              <View className="flex-row items-center justify-between">
                <TouchableOpacity
                  onPress={() => {
                    if (alumniRequestsBusy) return;
                    setAlumniRequestSortOpen(false);
                    setAlumniRequestsSelectMode((v) => {
                      const next = !v;
                      if (!next) setSelectedAlumniRequestIds([]);
                      return next;
                    });
                  }}
                  className="flex-row items-center px-3 py-2 rounded-xl bg-white/5 border border-white/10"
                  disabled={alumniRequestsBusy}
                >
                  <Ionicons name={alumniRequestsSelectMode ? "close" : "checkbox-outline"} size={18} color="#94a3b8" />
                  <Text className="text-slate-200 text-sm font-semibold ml-2">
                    {alumniRequestsSelectMode ? "Cancel" : "Select"}
                  </Text>
                </TouchableOpacity>

                <View className="relative">
                  <TouchableOpacity
                    onPress={() => setAlumniRequestSortOpen((v) => !v)}
                    className="flex-row items-center px-3 py-2 rounded-xl bg-white/5 border border-white/10"
                    onLayout={(e) => setAlumniRequestSortAnchorHeight(e.nativeEvent.layout.height)}
                  >
                    <Ionicons name="filter-outline" size={18} color="#94a3b8" />
                    <Text className="text-slate-200 text-sm font-semibold ml-2">{alumniRequestSortLabel}</Text>
                    <Ionicons
                      name={alumniRequestSortOpen ? "chevron-up" : "chevron-down"}
                      size={16}
                      color="#94a3b8"
                      style={{ marginLeft: 6 }}
                    />
                  </TouchableOpacity>

                  {alumniRequestSortOpen && (
                    <View
                      style={{ top: alumniRequestSortAnchorHeight + 8, elevation: 10 }}
                      className="absolute right-0 w-56 self-end rounded-xl bg-[#050C19] border border-white/10 overflow-hidden z-50"
                    >
                      {(
                        [
                          { key: "latest", label: "Most recent" },
                          { key: "oldest", label: "Least recent" },
                          { key: "closest", label: "Upcoming" },
                        ] as const
                      ).map((opt, idx, arr) => {
                        const selected = alumniRequestSort === opt.key;
                        return (
                          <View key={opt.key}>
                            <TouchableOpacity
                              onPress={() => {
                                setAlumniRequestSort(opt.key);
                                setAlumniRequestSortOpen(false);
                              }}
                              className="px-4 py-3 flex-row items-center justify-between"
                            >
                              <Text className="text-slate-200">{opt.label}</Text>
                              {selected ? <Ionicons name="checkmark" size={18} color="#5eb3f8" /> : null}
                            </TouchableOpacity>
                            {idx < arr.length - 1 ? <View className="h-px bg-white/10" /> : null}
                          </View>
                        );
                      })}
                    </View>
                  )}
                </View>
              </View>

              {alumniRequestsSelectMode && (
                <View className="mt-3">
                  <View className="flex-row items-center justify-between">
                    <TouchableOpacity
                      onPress={selectAllAlumniRequests}
                      className="px-3 py-2 rounded-xl bg-white/5 border border-white/10"
                      disabled={alumniRequestsBusy || alumniRequestsPendingCount === 0}
                    >
                      <Text className="text-slate-200 text-sm font-semibold">
                        {alumniRequestsPendingCount > 0 && alumniRequestsSelectedCount === alumniRequestsPendingCount
                          ? "Clear all"
                          : "Select all"}
                      </Text>
                    </TouchableOpacity>

                    <Text className="text-slate-300 text-sm">
                      Selected: <Text className="text-slate-200 font-semibold">{alumniRequestsSelectedCount}</Text>
                    </Text>
                  </View>

                  <View className="flex-row mt-3">
                    <TouchableOpacity
                      onPress={handleApproveSelected}
                      disabled={alumniRequestsBusy || alumniRequestsSelectedCount === 0}
                      className={`flex-1 mr-2 py-2 rounded-lg items-center ${
                        alumniRequestsBusy || alumniRequestsSelectedCount === 0 ? "bg-[#01294D]/40" : "bg-[#01294D]"
                      }`}
                    >
                      <Text className="text-[#5eb3f8] font-semibold">
                        {alumniRequestsSubmitting ? "Approving..." : `Approve (${alumniRequestsSelectedCount})`}
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={openRejectSelected}
                      disabled={alumniRequestsBusy || alumniRequestsSelectedCount === 0}
                      className={`flex-1 ml-2 py-2 rounded-lg items-center border ${
                        alumniRequestsBusy || alumniRequestsSelectedCount === 0
                          ? "bg-red-500/10 border-red-500/20"
                          : "bg-red-500/20 border-red-500/30"
                      }`}
                    >
                      <Text className="text-red-200 font-semibold">
                        {rejectSubmitting ? "Rejecting..." : `Reject (${alumniRequestsSelectedCount})`}
                      </Text>
                    </TouchableOpacity>
                  </View>
                </View>
              )}
            </View>
          )}

          {alumniTab === "all" && (
            <View className="px-4 py-3 border-b border-white/10">
              <View className="flex-row items-center justify-between">
                <View />
                <View className="relative">
                  <TouchableOpacity
                    onPress={() => setAlumniAllStatusFilterOpen((v) => !v)}
                    className="flex-row items-center px-3 py-2 rounded-xl bg-white/5 border border-white/10"
                    onLayout={(e) => setAlumniAllStatusFilterAnchorHeight(e.nativeEvent.layout.height)}
                  >
                    <Ionicons name="filter-outline" size={18} color="#94a3b8" />
                    <View className="flex-row items-center ml-2">
                      <Text className="text-slate-200 text-sm font-semibold">{alumniAllStatusFilterDisplay.primary}</Text>
                      {alumniAllStatusFilterDisplay.extra > 0 ? (
                        <View className="ml-2 px-2 py-0.5 rounded-full bg-white/10 border border-white/10">
                          <Text className="text-slate-200 text-xs font-semibold">+{alumniAllStatusFilterDisplay.extra}</Text>
                        </View>
                      ) : null}
                    </View>
                    <Ionicons
                      name={alumniAllStatusFilterOpen ? "chevron-up" : "chevron-down"}
                      size={16}
                      color="#94a3b8"
                      style={{ marginLeft: 6 }}
                    />
                  </TouchableOpacity>

                  {alumniAllStatusFilterOpen && (
                    <View
                      style={{ top: alumniAllStatusFilterAnchorHeight + 8, elevation: 10 }}
                      className="absolute right-0 w-56 self-end rounded-xl bg-[#050C19] border border-white/10 overflow-hidden z-50"
                    >
	                      {(
	                        [
	                          { key: "pending", label: "Pending" },
	                          { key: "approved", label: "Approved" },
	                          { key: "rejected", label: "Rejected" },
	                          { key: "cancelled", label: "Cancelled" },
	                          { key: "expired", label: "Expired" },
	                        ] as const
	                      ).map((opt, idx, arr) => {
	                        const selected = alumniAllStatusFilters.includes(opt.key);
	                        return (
                          <View key={opt.key}>
                            <TouchableOpacity
                              onPress={() => {
                                setAlumniAllStatusFilters((prev) => {
                                  if (prev.includes(opt.key)) return prev.filter((x) => x !== opt.key);
                                  return [...prev, opt.key];
                                });
                              }}
                              className="px-4 py-3 flex-row items-center justify-between"
                            >
                              <Text className="text-slate-200">{opt.label}</Text>
                              {selected ? <Ionicons name="checkmark" size={18} color="#5eb3f8" /> : null}
                            </TouchableOpacity>
                            {idx < arr.length - 1 ? <View className="h-px bg-white/10" /> : null}
                          </View>
                        );
                      })}
                    </View>
                  )}
                </View>
              </View>
            </View>
          )}

          {alumniTab === "calendar" && (
            <View className="px-4 py-3 border-b border-white/10">
              <View className="flex-row items-center justify-between">
                <TouchableOpacity
                  onPress={() => setAlumniCalendarWeekOffset((v) => Math.max(CALENDAR_MIN_WEEK_OFFSET, v - 1))}
                  disabled={alumniCalendarWeekOffset <= CALENDAR_MIN_WEEK_OFFSET}
                  className={`w-10 h-10 rounded-xl border items-center justify-center ${
                    alumniCalendarWeekOffset <= CALENDAR_MIN_WEEK_OFFSET ? "bg-white/3 border-white/5" : "bg-white/5 border-white/10"
                  }`}
                >
                  <Ionicons name="chevron-back" size={18} color="#94a3b8" />
                </TouchableOpacity>

                <View className="items-center">
                  <Text className="text-slate-200 text-sm font-semibold">Week</Text>
                  <Text className="text-slate-400 text-xs mt-0.5">
                    {formatLocalDayShort(alumniCalendarWeekStart)} - {formatLocalDayShort(addLocalDays(alumniCalendarWeekStart, 6))}
                  </Text>
                </View>

                <TouchableOpacity
                  onPress={() => setAlumniCalendarWeekOffset((v) => Math.min(CALENDAR_MAX_WEEK_OFFSET, v + 1))}
                  disabled={alumniCalendarWeekOffset >= CALENDAR_MAX_WEEK_OFFSET}
                  className={`w-10 h-10 rounded-xl border items-center justify-center ${
                    alumniCalendarWeekOffset >= CALENDAR_MAX_WEEK_OFFSET ? "bg-white/3 border-white/5" : "bg-white/5 border-white/10"
                  }`}
                >
                  <Ionicons name="chevron-forward" size={18} color="#94a3b8" />
                </TouchableOpacity>
              </View>

              <View className="flex-row mt-3" style={{ gap: 10 }}>
                <TouchableOpacity
                  onPress={() => setAlumniCalendarShowConfirmed((v) => !v)}
                  className={`flex-1 py-2 rounded-xl border items-center ${
                    alumniCalendarShowConfirmed ? "bg-green-500/15 border-green-500/25" : "bg-white/5 border-white/10"
                  }`}
                >
                  <Text className={`text-sm font-semibold ${alumniCalendarShowConfirmed ? "text-green-200" : "text-slate-200"}`}>
                    Confirmed
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => setAlumniCalendarShowPending((v) => !v)}
                  className={`flex-1 py-2 rounded-xl border items-center ${
                    alumniCalendarShowPending ? "bg-[#01294D] border-[#5eb3f8]/30" : "bg-white/5 border-white/10"
                  }`}
                >
                  <Text className={`text-sm font-semibold ${alumniCalendarShowPending ? "text-[#5eb3f8]" : "text-slate-200"}`}>
                    Pending
                  </Text>
                </TouchableOpacity>
              </View>

              <TouchableOpacity
                onPress={() => setAlumniCalendarEditAvailability((v) => !v)}
                className={`mt-2 py-2 rounded-xl border items-center ${
                  alumniCalendarEditAvailability ? "bg-white/10 border-white/20" : "bg-white/5 border-white/10"
                }`}
              >
                <Text className={`text-sm font-semibold ${alumniCalendarEditAvailability ? "text-white" : "text-slate-200"}`}>
                  Set time off
                </Text>
              </TouchableOpacity>

              {!alumniCalendarShowConfirmed && !alumniCalendarShowPending ? (
                <Text className="text-slate-500 text-xs mt-2">Select at least one filter.</Text>
              ) : null}

              {alumniCalendarEditAvailability ? (
                <Text className="text-slate-500 text-xs mt-2">Tap a slot to mark it off or available.</Text>
              ) : null}
            </View>
          )}

          {alumniTab === "calendar" ? (
            (() => {
              const { startHour, endHour, blocks } = alumniCalendarBlocksByDay;
              const availabilityBlocks = alumniCalendarAvailabilityBlocksByDay;
              const hourCount = Math.max(1, endHour - startHour);
              const hours = Array.from({ length: hourCount }, (_, i) => startHour + i);
              const gridHeight = hourCount * CALENDAR_HOUR_HEIGHT;

              const isEmpty = blocks.every((d) => (d?.blocks?.length ?? 0) === 0);
              if (!alumniCalendarShowConfirmed && !alumniCalendarShowPending) {
                return (
                  <View className="flex-1 items-center justify-center px-6">
                    <Text className="text-slate-400 text-center">Turn on a filter to view your calendar.</Text>
                  </View>
                );
              }

	              return (
	                <View className="flex-1 px-4 py-4">
	                  <View className="flex-row items-end">
	                    <View style={{ width: CALENDAR_TIME_COL_WIDTH }} />
	                    <ScrollView
	                      ref={calendarHeaderScrollRef}
	                      horizontal
	                      scrollEnabled={false}
	                      showsHorizontalScrollIndicator={false}
	                      className="flex-1"
	                      contentContainerStyle={{ paddingBottom: 8 }}
	                    >
	                      <View className="flex-row">
	                        {alumniCalendarDays.map((d, idx) => (
	                          <View key={`cal_hdr_${idx}`} style={{ width: CALENDAR_DAY_COL_WIDTH }} className="px-1">
	                            <Text className="text-slate-200 text-xs font-semibold text-center">
	                              {formatLocalDayShort(d.date)}
	                            </Text>
	                          </View>
	                        ))}
	                      </View>
	                    </ScrollView>
	                  </View>

	                  <ScrollView
	                    className="mt-2"
	                    contentContainerStyle={{ paddingBottom: 12 }}
	                    onScrollBeginDrag={() => {
	                      setCalendarSelectedBooking(null);
	                      setCalendarSelectedSlot(null);
	                    }}
	                  >
	                    <View className="flex-row">
	                      <View style={{ width: CALENDAR_TIME_COL_WIDTH }} className="pr-2">
	                        {hours.map((h) => (
	                          <View key={`cal_time_${h}`} style={{ height: CALENDAR_HOUR_HEIGHT }} className="justify-start">
	                            <Text className="text-slate-500 text-xs">{String(h).padStart(2, "0")}:00</Text>
	                          </View>
	                        ))}
	                      </View>

	                      <ScrollView
	                        ref={calendarGridScrollRef}
	                        horizontal
	                        nestedScrollEnabled
	                        showsHorizontalScrollIndicator={false}
	                        className="flex-1"
	                        scrollEventThrottle={16}
	                        onScroll={(e) => {
	                          const x = e.nativeEvent.contentOffset.x;
	                          calendarHeaderScrollRef.current?.scrollTo?.({ x, animated: false });
	                        }}
	                      >
	                        <View className="flex-row">
	                          {alumniCalendarDays.map((_, dayIdx) => {
	                            const dayData = blocks[dayIdx] || { maxCols: 1, blocks: [] };
	                            const dayAvailability = availabilityBlocks[dayIdx] || [];
	                            const innerWidth = CALENDAR_DAY_COL_WIDTH - 8;
	                            return (
	                              <View
	                                key={`cal_day_${dayIdx}`}
	                                style={{ width: CALENDAR_DAY_COL_WIDTH, height: gridHeight }}
	                                className="border-l border-white/10"
	                              >
	                                <View style={{ height: gridHeight }} className="relative">
	                                  {hours.slice(1).map((h, i) => (
	                                    <View
	                                      key={`cal_line_${dayIdx}_${h}`}
	                                      style={{
	                                        position: "absolute",
	                                        top: (i + 1) * CALENDAR_HOUR_HEIGHT,
	                                        left: 0,
	                                        right: 0,
	                                        height: 1,
	                                      }}
	                                      className="bg-white/10"
	                                    />
	                                  ))}

	                                  {dayAvailability.map((blk, i) => {
	                                    const slot = blk.slot;
	                                    const st = String(slot?.State || "").toLowerCase();
	                                    const isBlocked = st === "blocked";
	                                    const containerClass = isBlocked
	                                      ? "bg-slate-700/25 border border-slate-500/25"
	                                      : "bg-transparent border border-[#5eb3f8]/80";

	                                    return (
	                                      <Pressable
	                                        key={`cal_slot_${dayIdx}_${String(slot?.$id || i)}`}
	                                        onPress={() => {
	                                          setCalendarSelectedBooking(null);
	                                          setCalendarSelectedSlot(slot);
	                                        }}
	                                        style={{
	                                          position: "absolute",
	                                          top: blk.top,
	                                          left: 4,
	                                          right: 4,
	                                          height: Math.max(18, blk.height),
	                                          borderStyle: isBlocked ? "solid" : "dotted",
	                                        }}
	                                        className={`rounded-lg px-2 py-1 ${containerClass}`}
	                                      >
	                                        {isBlocked ? (
	                                          <Text className="text-slate-200 text-[10px] font-semibold" numberOfLines={1}>
	                                            Off
	                                          </Text>
	                                        ) : null}
	                                      </Pressable>
	                                    );
	                                  })}

	                                  {dayData.blocks.map((blk: any, i: number) => {
	                                    const booking = blk.booking;
	                                    const rawStatus = String(booking?.Status || "").toLowerCase();
	                                    const isConfirmed = rawStatus === "confirmed" || rawStatus === "approved";
	                                    const student = profilesById[booking?.StudentId];
	                                    const cols = Math.max(1, blk.cols || dayData.maxCols || 1);
	                                    const colWidth = innerWidth / cols;
	                                    const left = 4 + (blk.col || 0) * colWidth;
	                                    const width = Math.max(24, colWidth - 6);

	                                    const containerClass = isConfirmed
	                                      ? "bg-green-500/15 border border-green-500/25"
	                                      : "bg-[#01294D] border border-[#5eb3f8]/30";

	                                    return (
	                                      <Pressable
	                                        key={`cal_blk_${dayIdx}_${i}`}
	                                        onPress={() => {
	                                          setCalendarSelectedSlot(null);
	                                          setCalendarSelectedBooking(booking);
	                                        }}
	                                        style={{
	                                          position: "absolute",
	                                          top: blk.top,
	                                          left,
	                                          width,
	                                          height: Math.max(22, blk.height),
	                                        }}
	                                        className={`rounded-lg px-2 py-1 ${containerClass}`}
	                                      >
	                                        <Text className="text-slate-200 text-[11px] font-semibold" numberOfLines={1}>
	                                          {student?.displayName || "Student"}
	                                        </Text>
	                                        <Text className="text-slate-400 text-[10px]" numberOfLines={1}>
	                                          {formatLocalTimeRange(getBookingDateRange(booking, slotsById))}
	                                        </Text>
	                                      </Pressable>
	                                    );
	                                  })}
	                                </View>
	                              </View>
	                            );
	                          })}
	                        </View>
	                      </ScrollView>
	                    </View>
	                  </ScrollView>
                </View>
              );
            })()
          ) : (
            <ScrollView
              className="flex-1 px-4 py-4"
              contentContainerStyle={{ paddingBottom: MY_BOOKINGS_SCROLL_BOTTOM_PADDING }}
              onScrollBeginDrag={() => {
                setAlumniAllLimitOpen(false);
                setAlumniAllStatusFilterOpen(false);
                setAlumniRequestSortOpen(false);
              }}
            >
		            {(alumniTab === "requests" ? sortedAlumniPendingBookings : visibleAlumniAllBookings).map((b: any) => {
              const student = profilesById[b.StudentId];
              const badge = getStudentBookingStatusBadge(b.Status);
              const alumniRequestId = String(b.$id);
              const isSelected = alumniTab === "requests" && alumniRequestsSelectMode && selectedAlumniRequestIds.includes(alumniRequestId);
	              const studentAvatarUrl = getAvatarUrl(student?.avatarUrl);
                const bookingTimes = renderBookingTimes(b, true);
	              return (
		                <Pressable
		                  key={b.$id}
		                  className={`mb-3 p-4 rounded-xl border ${
		                    isSelected ? "bg-[#01294D]/40 border-[#5eb3f8]/30" : "bg-white/5 border-white/10"
	                  }`}
	                  onLongPress={() => {
	                    if (alumniTab !== "requests") return;
	                    if (alumniRequestsBusy) return;
	                    if (alumniRequestsSelectMode) return;
	                    setAlumniRequestsSelectMode(true);
	                    setSelectedAlumniRequestIds([alumniRequestId]);
	                  }}
	                  onPress={() => {
	                    if (alumniTab !== "requests") return;
	                    if (!alumniRequestsSelectMode) return;
	                    if (alumniRequestsBusy) return;
	                    toggleSelectAlumniRequest(alumniRequestId);
	                  }}
	                  disabled={alumniRequestsBusy}
		                >
		                  <View className="flex-row items-start justify-between">
		                    <View className="flex-row items-center flex-1 pr-2">
		                      {alumniTab === "requests" && alumniRequestsSelectMode ? (
		                        <View className="w-6 items-center mr-2">
		                          <Ionicons
		                            name={isSelected ? "checkbox" : "square-outline"}
		                            size={18}
		                            color={isSelected ? "#5eb3f8" : "#94a3b8"}
		                          />
		                        </View>
		                      ) : null}

			                      <TouchableOpacity
			                        onPress={(e) => {
			                          e?.stopPropagation?.();
			                          if (b?.StudentId) setViewingProfileId(String(b.StudentId));
			                        }}
			                        activeOpacity={0.8}
			                        className="mr-2"
			                      >
			                        <ProfileAvatar
			                          avatarUrl={studentAvatarUrl}
			                          displayName={student?.displayName}
			                          status={student?.status}
			                          size={32}
			                        />
			                      </TouchableOpacity>

		                      <Text className="text-white font-semibold">{student?.displayName || "Student"}</Text>
		                    </View>
		                    <View className={`px-2 py-1 rounded-full ${badge.containerClass}`}>
		                      <Text className={`text-xs font-semibold ${badge.textClass}`}>{badge.label}</Text>
	                    </View>
	                  </View>
	                  {alumniTab === "requests" && alumniRequestsSelectMode ? (
	                    <View className="flex-row">
	                      <View className="w-6 mr-2" />
	                      <View className="flex-1">{bookingTimes}</View>
	                    </View>
	                  ) : (
	                    bookingTimes
	                  )}
		                  {b.Message ? (
		                    (() => {
		                      const full = String(b.Message);
		                      const isLong = full.length > NOTE_PREVIEW_LIMIT;
		                      const expanded = !!expandedAlumniNoteById[b.$id];
		                      const preview = full.slice(0, NOTE_PREVIEW_LIMIT);

		                      const content = !isLong ? (
		                        <Text className="text-slate-300 text-sm">{full}</Text>
		                      ) : (
		                        <Text className="text-slate-300 text-sm">
		                          {expanded ? full : preview}
		                          <Text onPress={() => toggleExpandedAlumniNote(b.$id)} className="text-[#5eb3f8] font-semibold">
		                            {expanded ? "  Less" : "  ..."}
		                          </Text>
		                        </Text>
		                      );

			                      return (
			                        <View className="flex-row mt-2">
			                          {alumniTab === "requests" && alumniRequestsSelectMode ? <View className="w-6 mr-2" /> : null}
			                          <View className="w-8 items-center mr-2">
			                            <Ionicons name="chatbubble-ellipses-outline" size={16} color="#94a3b8" />
			                          </View>
			                          <View className="flex-1">{content}</View>
			                        </View>
			                      );
			                    })()
			                  ) : null}
		                  {String(b?.Status || "").toLowerCase() === "rejected" && b.CancelReason ? (
		                    (() => {
		                      const full = String(b.CancelReason);
		                      const isLong = full.length > NOTE_PREVIEW_LIMIT;
		                      const expanded = !!expandedAlumniRejectReasonById[b.$id];
		                      const preview = full.slice(0, NOTE_PREVIEW_LIMIT);

			                      if (!isLong) {
			                        return (
			                          <View className="flex-row mt-2">
			                            {alumniTab === "requests" && alumniRequestsSelectMode ? <View className="w-6 mr-2" /> : null}
			                            <View className="w-8 items-center mr-2">
			                              <Ionicons name="close-circle-outline" size={16} color="#fca5a5" />
			                            </View>
			                            <View className="flex-1">
			                              <Text className="text-slate-300 text-sm">Reject reason: {full}</Text>
			                            </View>
			                          </View>
			                        );
			                      }

			                      return (
			                        <View className="flex-row mt-2">
			                          {alumniTab === "requests" && alumniRequestsSelectMode ? <View className="w-6 mr-2" /> : null}
			                          <View className="w-8 items-center mr-2">
			                            <Ionicons name="close-circle-outline" size={16} color="#fca5a5" />
			                          </View>
			                          <View className="flex-1">
			                            <Text className="text-slate-300 text-sm">
			                              Reject reason: {expanded ? full : preview}
			                              <Text
		                                onPress={() => toggleExpandedAlumniRejectReason(b.$id)}
		                                className="text-[#5eb3f8] font-semibold"
		                              >
		                                {expanded ? "  Less" : "  ..."}
		                              </Text>
		                            </Text>
		                          </View>
		                        </View>
		                      );
		                    })()
		                  ) : null}

		                  {alumniTab === "requests" && !alumniRequestsSelectMode && (
		                    <View className="flex-row mt-3">
		                      <TouchableOpacity
		                        onPress={() => handleApprove(b.$id)}
		                        className="flex-1 mr-2 py-2 rounded-lg bg-[#01294D] items-center"
		                      >
	                        <Text className="text-[#5eb3f8] font-semibold">Approve</Text>
	                      </TouchableOpacity>
		                      <TouchableOpacity
		                        onPress={() => handleOpenReject(b.$id)}
		                        className="flex-1 ml-2 py-2 rounded-lg bg-red-500/10 border border-red-500/20 items-center"
		                      >
		                        <Text className="text-red-200 font-semibold">Reject</Text>
		                      </TouchableOpacity>
		                    </View>
		                  )}

		                  {alumniTab === "all" &&
                        String(b?.Status || "").toLowerCase() === "confirmed" &&
                        isBookingInFuture(b) && (
		                    <View className="flex-row mt-3">
		                      <TouchableOpacity
		                        onPress={() => handleCancel(String(b.$id))}
		                        className="flex-1 py-2 rounded-lg bg-white/5 border border-white/10 items-center"
		                      >
		                        <Text className="text-slate-200 font-semibold">Cancel</Text>
		                      </TouchableOpacity>
		                    </View>
		                  )}
		                </Pressable>
		              );
			            })}

		            {alumniTab === "all" && alumniAllLoading ? (
		              <View className="mt-4 items-center">
		                <ActivityIndicator color="#5eb3f8" />
		              </View>
		            ) : null}

		            {alumniTab === "all" && !alumniAllLoading && alumniAllHasMore ? (
		              <TouchableOpacity
		                onPress={loadMoreAlumniAllBookings}
		                disabled={alumniAllLoadingMore}
		                className={`mt-2 px-4 py-3 rounded-xl border items-center ${
		                  alumniAllLoadingMore ? "bg-white/5 border-white/5" : "bg-white/5 border-white/10"
		                }`}
		              >
		                <Text className={`font-semibold ${alumniAllLoadingMore ? "text-slate-400" : "text-slate-200"}`}>
		                  {alumniAllLoadingMore ? "Loading..." : "Load more"}
		                </Text>
		              </TouchableOpacity>
		            ) : null}

		            {alumniTab === "all" && alumniAllBookingsDocs.length > 0 && (
		              <View className="mt-2 self-start items-start relative">
		                <TouchableOpacity
		                  ref={alumniAllLimitButtonRef}
	                  onPress={() => {
	                    if (alumniAllLimitOpen) {
                      setAlumniAllLimitOpen(false);
                      return;
                    }
                    openAlumniAllLimitMenu();
                  }}
		                  className="flex-row items-center px-3 py-2 rounded-xl bg-white/5 border border-white/10"
		                >
			                  <Text className="text-slate-300 text-sm">Per page: </Text>
			                  <View className="flex-row items-center">
			                    <Text className="text-slate-200 text-sm font-semibold mr-2">
	                          {alumniAllLimit}
	                        </Text>
		                    <Ionicons
		                      name={alumniAllLimitOpen ? "chevron-up" : "chevron-down"}
		                      size={16}
		                      color="#94a3b8"
	                    />
	                  </View>
	                </TouchableOpacity>
	              </View>
	            )}

		            {(alumniTab === "requests" ? sortedAlumniPendingBookings : visibleAlumniAllBookings).length === 0 && (
		              <Text className="text-slate-400 text-center mt-10">No bookings yet.</Text>
		            )}
          </ScrollView>
          )}
        </View>
      ) : (
        <View className="flex-1">
          <View className="flex-row border-b border-white/10">
            <TouchableOpacity
              onPress={() => setStudentTab("browse")}
              className={`flex-1 py-3 items-center ${studentTab === "browse" ? "border-b-2 border-[#5eb3f8]" : ""}`}
            >
              <Text className={`${studentTab === "browse" ? "text-[#5eb3f8]" : "text-slate-400"}`}>Browse</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => setStudentTab("myBookings")}
              className={`flex-1 py-3 items-center ${studentTab === "myBookings" ? "border-b-2 border-[#5eb3f8]" : ""}`}
            >
              <Text className={`${studentTab === "myBookings" ? "text-[#5eb3f8]" : "text-slate-400"}`}>My bookings</Text>
            </TouchableOpacity>
          </View>

          {studentTab === "browse" ? (
            <ScrollView className="flex-1 px-4 py-4">
              {!selectedAlumni ? (
                <>
                  <View className="mb-3">
                    <View className="flex-row items-center bg-white/5 border border-white/10 rounded-lg px-3 py-1">
                      <Ionicons name="search-outline" size={18} color="#94a3b8" />
                      <TextInput
                        value={alumniSearch}
                        onChangeText={setAlumniSearch}
                        placeholder="Search alumni..."
                        placeholderTextColor="#64748b"
                        autoCapitalize="none"
                        autoCorrect={false}
                        className="flex-1 ml-2 text-white"
                      />
                    </View>
                    {alumniSearch.trim() ? (
                      <TouchableOpacity
                        onPress={() => setAlumniSearch("")}
                        className="self-end mt-2 px-3 py-2 rounded-lg bg-white/5 border border-white/10"
                      >
                        <Text className="text-slate-200 text-sm">Clear</Text>
                      </TouchableOpacity>
                    ) : null}
                  </View>

		                  {filteredAlumniList.map((a) => (
                        (() => {
                          const avatarUrl = getAvatarUrl(a.avatarUrl);
                          return (
		                    <TouchableOpacity
		                      key={a.$id}
		                      onPress={() => handleSelectAlumni(a)}
		                      className="mb-2 p-4 rounded-xl bg-white/5 border border-white/10"
		                    >
		                      <View className="flex-row items-start">
			                        <TouchableOpacity
			                          onPress={(e) => {
			                            e?.stopPropagation?.();
			                            setViewingProfileId(a.$id);
			                          }}
			                          activeOpacity={0.8}
			                          className="mr-2"
			                        >
			                          <ProfileAvatar
			                            avatarUrl={avatarUrl}
			                            displayName={a.displayName}
			                            status={a.status}
			                            size={32}
			                          />
			                        </TouchableOpacity>
		                        <View className="flex-1">
		                          <Text className="text-white font-semibold">{a.displayName}</Text>
		                          {(() => {
		                            const { interests } = parseProfileTags(a.tags);
		                            const hasMore = interests.length > 3;
                            const expanded = !!expandedInterestsByProfileId[a.$id];
                            const shown = expanded ? interests : interests.slice(0, 3);
                            if (shown.length === 0) return null;
                            return (
                              <View className="flex-row flex-wrap mt-1" style={{ gap: 6 }}>
                                {shown.map((tag, idx) => (
                                  <View key={`${a.$id}_${tag}_${idx}`} className="bg-[#01294D] px-2.5 py-1 rounded-full">
                                    <Text className="text-[#5eb3f8] text-xs font-medium">{tag}</Text>
                                  </View>
                                ))}
                                {hasMore ? (
                                  <Pressable
                                    onPress={() => toggleExpandedInterests(a.$id)}
                                    className="bg-white/5 border border-white/10 px-2.5 py-1 rounded-full"
                                  >
                                    <Text className="text-slate-300 text-xs font-semibold">
                                      {expanded ? "Less" : "..."}
                                    </Text>
                                  </Pressable>
                                ) : null}
                              </View>
                            );
                          })()}
		                        </View>
		                      </View>
		                    </TouchableOpacity>
                          );
                        })()
		                  ))}
                  {filteredAlumniList.length === 0 && (
                    <Text className="text-slate-400 text-center mt-10">
                      {alumniSearch.trim() ? "No matching alumni." : "No alumni found."}
                    </Text>
                  )}
                </>
              ) : (
                <>
                  <View className="flex-row items-center mb-3">
                    <TouchableOpacity
                      onPress={() => {
                        setSelectedAlumni(null);
                        setOpenSlots([]);
                        setSelectedSlotIds([]);
                        setSelectedDateKey(null);
                      }}
                      className="mr-3 px-3 py-2 rounded-lg bg-white/5 border border-white/10"
                    >
                      <Text className="text-slate-200">← Back</Text>
                    </TouchableOpacity>
                    <View className="flex-1">
                      <Text className="text-white font-semibold">{selectedAlumni.displayName}</Text>
                      {(() => {
                        const { interests } = parseProfileTags(selectedAlumni.tags);
                        const hasMore = interests.length > 3;
                        const expanded = !!expandedInterestsByProfileId[selectedAlumni.$id];
                        const shown = expanded ? interests : interests.slice(0, 3);
                        if (shown.length === 0) return null;
                        return (
                          <View className="flex-row flex-wrap mt-1" style={{ gap: 6 }}>
                            {shown.map((tag, idx) => (
                              <View key={`${selectedAlumni.$id}_${tag}_${idx}`} className="bg-[#01294D] px-2.5 py-1 rounded-full">
                                <Text className="text-[#5eb3f8] text-xs font-medium">{tag}</Text>
                              </View>
                            ))}
                            {hasMore ? (
                              <Pressable
                                onPress={() => toggleExpandedInterests(selectedAlumni.$id)}
                                className="bg-white/5 border border-white/10 px-2.5 py-1 rounded-full"
                              >
                                <Text className="text-slate-300 text-xs font-semibold">{expanded ? "Less" : "..."}</Text>
                              </Pressable>
                            ) : null}
                          </View>
                        );
                      })()}
                    </View>
                  </View>

                  <View className="mb-4">
                    <Text className="text-slate-300 text-sm mb-2">Date</Text>
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} className="-mx-4 px-4">
                      {calendarDays.map((d) => {
                        const selected = d.key === selectedDateKey;
                        const count = slotsByDateKey[d.key]?.length ?? 0;
                        const hasSlots = count > 0;
                        return (
                          <TouchableOpacity
                            key={d.key}
                            onPress={() => setSelectedDateKey(d.key)}
                            className={`mr-2 w-16 py-3 rounded-xl border items-center ${selected ? "border-[#5eb3f8] bg-[#01294D]" : "border-white/10 bg-white/5"} ${!hasSlots ? "opacity-60" : ""}`}
                          >
                            <Text className={`${selected ? "text-[#5eb3f8]" : "text-slate-300"} text-xs`}>
                              {d.weekday}
                            </Text>
                            <Text className={`${selected ? "text-[#5eb3f8]" : "text-white"} text-lg font-semibold mt-1`}>
                              {d.day}
                            </Text>
                            <Text className={`${selected ? "text-[#5eb3f8]" : "text-slate-400"} text-xs`}>
                              {d.month}
                            </Text>
                            <View className={`mt-2 w-1.5 h-1.5 rounded-full ${hasSlots ? (selected ? "bg-[#5eb3f8]" : "bg-slate-400") : "bg-transparent"}`} />
                          </TouchableOpacity>
                        );
                      })}
                    </ScrollView>
                  </View>

	                  <View className="mb-2">
	                    <Text className="text-slate-300 text-sm mb-2">
	                      Time{" "}
	                      <Text className="text-slate-400 text-xs">
	                        ({selectedSlotIds.length}/2 selected)
	                      </Text>
	                    </Text>
	                    <View className="flex-row flex-wrap -mx-1">
	                      {(selectedDateKey ? slotsByDateKey[selectedDateKey] || [] : []).map((slot: any) => {
	                        const selected = selectedSlotIds.includes(slot.$id);
	                        const disabled = !selected && selectedSlotIds.length >= 2;
                          const slotRange = getSlotDateRange(slot);
                          const startLabel = formatUtcTimeFromDate(slotRange?.start);
                          const endLabel = formatUtcTimeFromDate(slotRange?.end);
	                        return (
	                          <View key={slot.$id} className="w-1/2 px-1 mb-2">
	                            <TouchableOpacity
	                              onPress={() => toggleSlot(slot)}
	                              disabled={disabled}
	                              className={`py-3 rounded-xl border items-center ${selected ? "border-[#5eb3f8] bg-[#01294D]" : "border-white/10 bg-white/5"} ${disabled ? "opacity-50" : ""}`}
	                            >
	                              <Text
                                  className={`${selected ? "text-[#5eb3f8]" : "text-white"} font-semibold`}
                                  numberOfLines={1}
                                >
	                                {startLabel} - {endLabel}
	                              </Text>
	                            </TouchableOpacity>
	                          </View>
	                        );
	                      })}
	                    </View>
                    {(selectedDateKey ? (slotsByDateKey[selectedDateKey]?.length ?? 0) : 0) === 0 && (
                      <Text className="text-slate-400 text-center mt-6">No open slots for this day.</Text>
                    )}
                  </View>

                  {openSlots.length === 0 && (
                    <Text className="text-slate-400 text-center mt-8">No open slots in the next 7 days.</Text>
                  )}

                  <View className="mt-4 p-4 rounded-xl bg-white/5 border border-white/10">
                    <Text className="text-slate-300 text-sm mb-2">Message (optional)</Text>
                    <TextInput
                      value={message}
                      onChangeText={setMessage}
                      placeholder="Write a short note..."
                      placeholderTextColor="#64748b"
                      multiline
                      style={{ minHeight: 80 }}
                      className="bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-white"
                    />
                    <TouchableOpacity
                      onPress={() => setSubmitConfirmOpen(true)}
                      disabled={selectedSlotIds.length === 0}
                      className={`mt-3 py-3 rounded-lg items-center ${selectedSlotIds.length === 0 ? "bg-white/5 border border-white/10" : "bg-[#01294D]"}`}
                    >
                      <Text className={`${selectedSlotIds.length === 0 ? "text-slate-400" : "text-[#5eb3f8]"} font-semibold`}>
                        Submit request
                      </Text>
                    </TouchableOpacity>
                  </View>
                </>
              )}
            </ScrollView>
          ) : (
            <ScrollView
              className="flex-1 px-4 py-4"
              contentContainerStyle={{ paddingBottom: MY_BOOKINGS_SCROLL_BOTTOM_PADDING }}
              onScrollBeginDrag={() => setMyBookingsLimitOpen(false)}
            >
              <View className="mb-3 self-end items-end relative">
                <TouchableOpacity
                  onPress={() => setMyBookingsStatusFilterOpen((v) => !v)}
                  className="flex-row items-center px-3 py-2 rounded-xl bg-white/5 border border-white/10"
                  onLayout={(e) => setMyBookingsStatusFilterAnchorHeight(e.nativeEvent.layout.height)}
                >
                  <Ionicons name="filter-outline" size={18} color="#94a3b8" />
                  <View className="flex-row items-center ml-2">
                    <Text className="text-slate-200 text-sm font-semibold">{myBookingsStatusFilterDisplay.primary}</Text>
                    {myBookingsStatusFilterDisplay.extra > 0 ? (
                      <View className="ml-2 px-2 py-0.5 rounded-full bg-white/10 border border-white/10">
                        <Text className="text-slate-200 text-xs font-semibold">+{myBookingsStatusFilterDisplay.extra}</Text>
                      </View>
                    ) : null}
                  </View>
                  <Ionicons
                    name={myBookingsStatusFilterOpen ? "chevron-up" : "chevron-down"}
                    size={16}
                    color="#94a3b8"
                    style={{ marginLeft: 6 }}
                  />
                </TouchableOpacity>

                {myBookingsStatusFilterOpen && (
                  <View
                    style={{ top: myBookingsStatusFilterAnchorHeight + 8, elevation: 10 }}
                    className="absolute right-0 w-56 self-end rounded-xl bg-[#050C19] border border-white/10 overflow-hidden z-50"
                  >
	                    {(
	                      [
	                        { key: "pending", label: "Pending" },
	                        { key: "approved", label: "Approved" },
	                        { key: "rejected", label: "Rejected" },
	                        { key: "cancelled", label: "Cancelled" },
	                        { key: "expired", label: "Expired" },
	                      ] as const
	                    ).map((opt, idx, arr) => {
	                      const selected = myBookingsStatusFilters.includes(opt.key);
	                      return (
                        <View key={opt.key}>
                          <TouchableOpacity
                            onPress={() => {
                              setMyBookingsStatusFilters((prev) => {
                                if (prev.includes(opt.key)) return prev.filter((x) => x !== opt.key);
                                return [...prev, opt.key];
                              });
                            }}
                            className="px-4 py-3 flex-row items-center justify-between"
                          >
                            <Text className="text-slate-200">{opt.label}</Text>
                            {selected ? <Ionicons name="checkmark" size={18} color="#5eb3f8" /> : null}
                          </TouchableOpacity>
                          {idx < arr.length - 1 ? <View className="h-px bg-white/10" /> : null}
                        </View>
                      );
                    })}
                  </View>
                )}
              </View>

	              {visibleStudentBookings.map((b: any) => {
	                const alumni = profilesById[b.AlumniId];
	                const rawStatus = String(b?.Status || "").toLowerCase();
	                const cancellable =
	                  rawStatus === "pending" ||
	                  ((rawStatus === "confirmed" || rawStatus === "approved") && isBookingInFuture(b));
	                const badge = getStudentBookingStatusBadge(b.Status);
	                const alumniAvatarUrl = getAvatarUrl(alumni?.avatarUrl);
	                return (
	                  <View key={b.$id} className="mb-3 p-4 rounded-xl bg-white/5 border border-white/10">
	                    <View className="flex-row items-start justify-between">
	                      <View className="flex-row items-center flex-1 pr-2">
		                        <TouchableOpacity
		                          onPress={() => {
		                            if (b?.AlumniId) setViewingProfileId(String(b.AlumniId));
		                          }}
		                          activeOpacity={0.8}
		                          className="mr-2"
		                        >
		                          <ProfileAvatar
		                            avatarUrl={alumniAvatarUrl}
		                            displayName={alumni?.displayName}
		                            status={alumni?.status}
		                            size={32}
		                          />
		                        </TouchableOpacity>

	                        <Text className="text-white font-semibold">{alumni?.displayName || "Alumni"}</Text>
	                      </View>
	                      <View className={`px-2 py-1 rounded-full ${badge.containerClass}`}>
	                        <Text className={`text-xs font-semibold ${badge.textClass}`}>{badge.label}</Text>
	                      </View>
	                    </View>
                    {renderBookingTimes(b, true)}
		                    {b.Message ? (
		                      <View className="flex-row mt-2">
		                        <View className="w-8 items-center mr-2">
		                          <Ionicons name="chatbubble-ellipses-outline" size={16} color="#94a3b8" />
		                        </View>
		                        <View className="flex-1">
		                          {String(b.Message).length > NOTE_PREVIEW_LIMIT ? (
		                            <TouchableOpacity onPress={() => toggleExpandedStudentNote(b.$id)} activeOpacity={0.8}>
		                              <Text className="text-slate-300 text-sm">
		                                {expandedStudentNoteById[b.$id]
		                                  ? String(b.Message)
		                                  : truncateToChars(String(b.Message), NOTE_PREVIEW_LIMIT)}
		                              </Text>
		                            </TouchableOpacity>
		                          ) : (
		                            <Text className="text-slate-300 text-sm">{String(b.Message)}</Text>
		                          )}
		                        </View>
		                      </View>
		                    ) : null}
		                    {b.CancelReason ? (
		                      <View className="flex-row mt-2">
		                        <View className="w-8 items-center mr-2">
		                          <Ionicons name="alert-circle-outline" size={16} color="#fca5a5" />
		                        </View>
		                        <View className="flex-1">
		                          <Text className="text-slate-300 text-sm">{b.CancelReason}</Text>
		                        </View>
		                      </View>
		                    ) : null}
                    {cancellable && (
                      <TouchableOpacity
                        onPress={() => handleCancel(b.$id)}
                        className="mt-3 py-2 rounded-lg bg-red-500/10 border border-red-500/20 items-center"
                      >
                        <Text className="text-red-200 font-semibold">Cancel</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                );
              })}
              {studentBookings.length > 0 && (
                <View className="mt-4 self-start items-start relative">
                  <TouchableOpacity
                    ref={myBookingsLimitButtonRef}
                    onPress={() => {
                      if (myBookingsLimitOpen) {
                        setMyBookingsLimitOpen(false);
                        return;
                      }
                      openMyBookingsLimitMenu();
                    }}
                    className="flex-row items-center px-3 py-2 rounded-xl bg-white/5 border border-white/10"
                  >
                    <Text className="text-slate-300 text-sm">Per page: </Text>
                    <View className="flex-row items-center">
                      <Text className="text-slate-200 text-sm font-semibold mr-2">{myBookingsLimit}</Text>
                      <Ionicons
                        name={myBookingsLimitOpen ? "chevron-up" : "chevron-down"}
                        size={16}
                        color="#94a3b8"
                      />
                    </View>
                  </TouchableOpacity>
                </View>
              )}
              {studentBookings.length === 0 && (
                <Text className="text-slate-400 text-center mt-10">No bookings yet.</Text>
              )}
            </ScrollView>
          )}
        </View>
      )}

      <Modal
        visible={!meIsAlumni && studentTab === "browse" && submitConfirmOpen && !!selectedAlumni}
        transparent
        animationType="fade"
        onRequestClose={() => setSubmitConfirmOpen(false)}
      >
        <Pressable style={{ flex: 1 }} onPress={() => setSubmitConfirmOpen(false)}>
          <View className="flex-1 bg-black/60 items-center justify-center px-6">
            <View
              className="w-full rounded-2xl bg-[#050C19] border border-white/10 p-4"
              onStartShouldSetResponder={() => true}
            >
              <Text className="text-white font-semibold text-lg">Confirm request</Text>

              <Text className="text-slate-300 text-sm mt-2">
                Alumni: <Text className="text-slate-100 font-semibold">{selectedAlumni?.displayName}</Text>
              </Text>

              <View className="mt-4">
                <Text className="text-slate-300 text-sm font-semibold">Selected times</Text>
                {confirmRequestSlots.length > 0 ? (
                  <View className="mt-2">
                    {confirmRequestSlots.map((s: any) => (
                      <Text key={s.$id} className="text-slate-200 text-sm">
                        • {formatUtcDateRange(getSlotDateRange(s))}
                      </Text>
                    ))}
                  </View>
                ) : (
                  <Text className="text-slate-400 text-sm mt-2">
                    {selectedSlotIds.length > 0 ? `${selectedSlotIds.length} selected` : "None selected"}
                  </Text>
                )}
              </View>

              <View className="mt-4">
                <Text className="text-slate-300 text-sm font-semibold">Message</Text>
                <Text className="text-slate-200 text-sm mt-2">{message.trim() ? message.trim() : "—"}</Text>
              </View>

              <View className="flex-row mt-5">
                <TouchableOpacity
                  onPress={() => setSubmitConfirmOpen(false)}
                  className="flex-1 mr-2 py-3 rounded-lg bg-white/5 border border-white/10 items-center"
                >
                  <Text className="text-slate-200 font-semibold">Back</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={async () => {
                    setSubmitConfirmOpen(false);
                    await handleSubmitRequest();
                  }}
                  disabled={selectedSlotIds.length === 0}
                  className={`flex-1 ml-2 py-3 rounded-lg items-center ${selectedSlotIds.length === 0 ? "bg-white/5 border border-white/10" : "bg-[#01294D]"}`}
                >
                  <Text className={`${selectedSlotIds.length === 0 ? "text-slate-400" : "text-[#5eb3f8]"} font-semibold`}>
                    Confirm
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Pressable>
      </Modal>

      <Modal
        visible={studentTab === "myBookings" && myBookingsLimitOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setMyBookingsLimitOpen(false)}
      >
        <Pressable style={{ flex: 1 }} onPress={() => setMyBookingsLimitOpen(false)}>
          <View
            style={{
              position: "absolute",
              top: (() => {
                const menuHeight = MY_BOOKINGS_LIMITS.length * MY_BOOKINGS_LIMIT_ITEM_HEIGHT;
                if (!myBookingsLimitAnchor) return Math.max(MY_BOOKINGS_LIMIT_SCREEN_MARGIN, windowHeight / 2 - menuHeight / 2);

                const belowTop = myBookingsLimitAnchor.y + myBookingsLimitAnchor.height + MY_BOOKINGS_LIMIT_MENU_GAP;
                const aboveTop = myBookingsLimitAnchor.y - MY_BOOKINGS_LIMIT_MENU_GAP - menuHeight;

                const fitsBelow = belowTop + menuHeight <= windowHeight - MY_BOOKINGS_LIMIT_SCREEN_MARGIN;
                const fitsAbove = aboveTop >= MY_BOOKINGS_LIMIT_SCREEN_MARGIN;
                const preferredTop = !fitsBelow && fitsAbove ? aboveTop : belowTop;

                return Math.min(
                  Math.max(preferredTop, MY_BOOKINGS_LIMIT_SCREEN_MARGIN),
                  windowHeight - MY_BOOKINGS_LIMIT_SCREEN_MARGIN - menuHeight
                );
              })(),
              left: (() => {
                if (!myBookingsLimitAnchor) return Math.max(MY_BOOKINGS_LIMIT_SCREEN_MARGIN, windowWidth / 2 - MY_BOOKINGS_LIMIT_MENU_WIDTH / 2);
                const preferredLeft = myBookingsLimitAnchor.x;
                return Math.min(
                  Math.max(preferredLeft, MY_BOOKINGS_LIMIT_SCREEN_MARGIN),
                  windowWidth - MY_BOOKINGS_LIMIT_SCREEN_MARGIN - MY_BOOKINGS_LIMIT_MENU_WIDTH
                );
              })(),
              width: MY_BOOKINGS_LIMIT_MENU_WIDTH,
              elevation: 12,
            }}
            className="rounded-xl bg-[#050C19] border border-white/10 overflow-hidden"
            onStartShouldSetResponder={() => true}
          >
            {MY_BOOKINGS_LIMITS.map((n, idx) => {
              const selected = n === myBookingsLimit;
              return (
                <View key={n}>
                  <TouchableOpacity
                    onPress={() => {
                      setMyBookingsLimit(n);
                      setMyBookingsLimitOpen(false);
                    }}
                    className="px-4 py-3 flex-row items-center justify-between"
                    style={{ minHeight: MY_BOOKINGS_LIMIT_ITEM_HEIGHT }}
                  >
                    <Text className="text-slate-200">{n}</Text>
                    {selected ? <Ionicons name="checkmark" size={18} color="#5eb3f8" /> : null}
                  </TouchableOpacity>
                  {idx < MY_BOOKINGS_LIMITS.length - 1 ? <View className="h-px bg-white/10" /> : null}
                </View>
              );
            })}
          </View>
        </Pressable>
      </Modal>

      <Modal
        visible={meIsAlumni && alumniTab === "all" && alumniAllLimitOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setAlumniAllLimitOpen(false)}
      >
        <Pressable style={{ flex: 1 }} onPress={() => setAlumniAllLimitOpen(false)}>
          <View
            style={{
	              position: "absolute",
	              top: (() => {
	                const menuHeight = ALUMNI_ALL_LIMITS.length * MY_BOOKINGS_LIMIT_ITEM_HEIGHT;
	                if (!alumniAllLimitAnchor) return Math.max(MY_BOOKINGS_LIMIT_SCREEN_MARGIN, windowHeight / 2 - menuHeight / 2);

                const belowTop = alumniAllLimitAnchor.y + alumniAllLimitAnchor.height + MY_BOOKINGS_LIMIT_MENU_GAP;
                const aboveTop = alumniAllLimitAnchor.y - MY_BOOKINGS_LIMIT_MENU_GAP - menuHeight;

                const fitsBelow = belowTop + menuHeight <= windowHeight - MY_BOOKINGS_LIMIT_SCREEN_MARGIN;
                const fitsAbove = aboveTop >= MY_BOOKINGS_LIMIT_SCREEN_MARGIN;
                const preferredTop = !fitsBelow && fitsAbove ? aboveTop : belowTop;

                return Math.min(
                  Math.max(preferredTop, MY_BOOKINGS_LIMIT_SCREEN_MARGIN),
                  windowHeight - MY_BOOKINGS_LIMIT_SCREEN_MARGIN - menuHeight
                );
              })(),
              left: (() => {
                if (!alumniAllLimitAnchor) return Math.max(MY_BOOKINGS_LIMIT_SCREEN_MARGIN, windowWidth / 2 - MY_BOOKINGS_LIMIT_MENU_WIDTH / 2);
                const preferredLeft = alumniAllLimitAnchor.x;
                return Math.min(
                  Math.max(preferredLeft, MY_BOOKINGS_LIMIT_SCREEN_MARGIN),
                  windowWidth - MY_BOOKINGS_LIMIT_SCREEN_MARGIN - MY_BOOKINGS_LIMIT_MENU_WIDTH
                );
              })(),
              width: MY_BOOKINGS_LIMIT_MENU_WIDTH,
              elevation: 12,
            }}
	            className="rounded-xl bg-[#050C19] border border-white/10 overflow-hidden"
	            onStartShouldSetResponder={() => true}
	          >
		            {ALUMNI_ALL_LIMITS.map((opt, idx) => {
		              const selected = opt === alumniAllLimit;
	                const label = String(opt);
		              return (
		                <View key={label}>
		                  <TouchableOpacity
		                    onPress={() => {
	                      setAlumniAllLimit(opt);
	                      setAlumniAllLimitOpen(false);
	                    }}
	                    className="px-4 py-3 flex-row items-center justify-between"
	                    style={{ minHeight: MY_BOOKINGS_LIMIT_ITEM_HEIGHT }}
	                  >
	                    <Text className="text-slate-200">{label}</Text>
	                    {selected ? <Ionicons name="checkmark" size={18} color="#5eb3f8" /> : null}
	                  </TouchableOpacity>
	                  {idx < ALUMNI_ALL_LIMITS.length - 1 ? <View className="h-px bg-white/10" /> : null}
	                </View>
	              );
	            })}
	          </View>
        </Pressable>
	      </Modal>

	      <Modal
	        visible={meIsAlumni && alumniTab === "calendar" && !!calendarSelectedBooking}
	        transparent
	        animationType="fade"
	        onRequestClose={() => setCalendarSelectedBooking(null)}
	      >
	        <View className="flex-1 bg-black/60 items-center justify-center px-6">
	          <View className="w-full rounded-2xl bg-[#050C19] border border-white/10 px-4 pt-4 pb-6">
	            {(() => {
	              const booking = calendarSelectedBooking;
	              const rawStatus = String(booking?.Status || "").toLowerCase();
	              const isPending = rawStatus === "pending";
	              const badge = getStudentBookingStatusBadge(booking?.Status);
	              const student = profilesById[String(booking?.StudentId || "")];
	              const avatarUrl = getAvatarUrl(student?.avatarUrl);
	
	              return (
	                <>
	                  <View className="flex-row items-center justify-between">
	                    <Text className="text-white font-semibold text-lg">Booking</Text>
	                    <TouchableOpacity onPress={() => setCalendarSelectedBooking(null)} className="p-2">
	                      <Ionicons name="close" size={18} color="#94a3b8" />
	                    </TouchableOpacity>
	                  </View>
	
	                  <View className="flex-row items-center justify-between mt-3">
	                    <View className="flex-row items-center flex-1 pr-2">
		                      <TouchableOpacity
		                        onPress={() => {
		                          setCalendarSelectedBooking(null);
		                          if (booking?.StudentId) setViewingProfileId(String(booking.StudentId));
		                        }}
		                        activeOpacity={0.8}
		                        className="mr-3"
		                      >
		                        <ProfileAvatar
		                          avatarUrl={avatarUrl}
		                          displayName={student?.displayName}
		                          status={student?.status}
		                          size={40}
		                        />
		                      </TouchableOpacity>
	                      <Text className="text-white font-semibold">{student?.displayName || "Student"}</Text>
	                    </View>
	                    <View className={`px-2 py-1 rounded-full ${badge.containerClass}`}>
	                      <Text className={`text-xs font-semibold ${badge.textClass}`}>{badge.label}</Text>
	                    </View>
	                  </View>
	
	                  <View className="flex-row items-center mt-3">
	                    <View className="w-8 items-center mr-2">
	                      <Ionicons name="calendar-outline" size={16} color="#94a3b8" />
	                    </View>
	                    <Text className="text-slate-300 text-sm">
	                      {formatLocalTimeRange(getBookingDateRange(booking, slotsById))}
	                    </Text>
	                  </View>
	
	                  {booking?.Message ? (
	                    <View className="flex-row mt-2">
	                      <View className="w-8 items-center mr-2">
	                        <Ionicons name="chatbubble-ellipses-outline" size={16} color="#94a3b8" />
	                      </View>
	                      <Text className="text-slate-300 text-sm flex-1">{String(booking.Message)}</Text>
	                    </View>
	                  ) : null}
	
		                  {isPending ? (
		                    <View className="flex-row mt-4">
		                      <TouchableOpacity
		                        onPress={async () => {
		                          setCalendarSelectedBooking(null);
		                          await handleApprove(String(booking.$id));
	                        }}
	                        className="flex-1 mr-2 py-3 rounded-lg bg-[#01294D] items-center"
	                      >
	                        <Text className="text-[#5eb3f8] font-semibold">Approve</Text>
	                      </TouchableOpacity>
	                      <TouchableOpacity
	                        onPress={() => {
	                          setCalendarSelectedBooking(null);
	                          handleOpenReject(String(booking.$id));
	                        }}
	                        className="flex-1 ml-2 py-3 rounded-lg bg-red-500/10 border border-red-500/20 items-center"
	                      >
	                        <Text className="text-red-200 font-semibold">Reject</Text>
		                      </TouchableOpacity>
		                    </View>
		                  ) : null}
		                </>
		              );
		            })()}
		          </View>
		        </View>
		      </Modal>

        <Modal
          visible={meIsAlumni && alumniTab === "calendar" && !!calendarSelectedSlot}
          transparent
          animationType="fade"
          onRequestClose={() => {
            if (availabilitySubmitting) return;
            setCalendarSelectedSlot(null);
          }}
        >
          <View className="flex-1 bg-black/60 items-center justify-center px-6">
            <View className="w-full rounded-2xl bg-[#050C19] border border-white/10 px-4 pt-4 pb-6">
              {(() => {
                const slot = calendarSelectedSlot;
                if (!slot) return null;
                const st = String(slot?.State || "").toLowerCase();
                const isOpen = st === "open";
                const isBlocked = st === "blocked";

                const slotRange = getSlotDateRange(slot);
                const start = slotRange?.start ?? new Date(slot?.StartTime ?? "");
                const dayStart = new Date(start);
                dayStart.setHours(0, 0, 0, 0);
                const dayEnd = addLocalDays(dayStart, 1);

                const openCount = (alumniCalendarSlots || []).filter((s) => {
                  const sState = String(s?.State || "").toLowerCase();
                  if (sState !== "open") return false;
                  const t = new Date(s?.StartTime ?? "").getTime();
                  if (Number.isNaN(t)) return false;
                  return t >= dayStart.getTime() && t < dayEnd.getTime();
                }).length;

                const blockedCount = (alumniCalendarSlots || []).filter((s) => {
                  const sState = String(s?.State || "").toLowerCase();
                  if (sState !== "blocked") return false;
                  const t = new Date(s?.StartTime ?? "").getTime();
                  if (Number.isNaN(t)) return false;
                  return t >= dayStart.getTime() && t < dayEnd.getTime();
                }).length;

                return (
                  <>
                    <View className="flex-row items-center justify-between">
                      <Text className="text-white font-semibold text-lg">Availability</Text>
                      <TouchableOpacity
                        onPress={() => setCalendarSelectedSlot(null)}
                        className="p-2"
                        disabled={availabilitySubmitting}
                      >
                        <Ionicons name="close" size={18} color="#94a3b8" />
                      </TouchableOpacity>
                    </View>

                    <View className="flex-row items-center mt-3">
                      <View className="w-8 items-center mr-2">
                        <Ionicons name="calendar-outline" size={16} color="#94a3b8" />
                      </View>
                      <View className="flex-1">
                        <Text className="text-slate-300 text-sm">{slotRange ? formatLocalDayShort(slotRange.start) : "Time unavailable"}</Text>
                        <Text className="text-slate-400 text-xs mt-0.5">
                          {formatLocalTimeRange(slotRange)}
                        </Text>
                      </View>
                      <View className="px-2 py-1 rounded-full bg-white/5 border border-white/10">
                        <Text className="text-xs font-semibold text-slate-200">
                          {isOpen ? "Available" : isBlocked ? "Off" : String(slot?.State || "Unknown")}
                        </Text>
                      </View>
                    </View>

                    <View className="flex-row mt-4">
                      {isOpen ? (
                        <TouchableOpacity
                          onPress={() => updateAvailabilitySlotState(String(slot.$id), "blocked")}
                          className="flex-1 py-3 rounded-lg bg-white/5 border border-white/10 items-center"
                          disabled={availabilitySubmitting}
                        >
                          <Text className="text-slate-200 font-semibold">{availabilitySubmitting ? "Saving..." : "Mark off"}</Text>
                        </TouchableOpacity>
                      ) : isBlocked ? (
                        <TouchableOpacity
                          onPress={() => updateAvailabilitySlotState(String(slot.$id), "open")}
                          className="flex-1 py-3 rounded-lg bg-[#01294D] items-center"
                          disabled={availabilitySubmitting}
                        >
                          <Text className="text-[#5eb3f8] font-semibold">{availabilitySubmitting ? "Saving..." : "Mark on"}</Text>
                        </TouchableOpacity>
                      ) : (
                        <View className="flex-1 py-3 rounded-lg bg-white/5 border border-white/10 items-center opacity-60">
                          <Text className="text-slate-300 font-semibold">Not editable</Text>
                        </View>
                      )}
                    </View>

                    <View className="flex-row mt-3" style={{ gap: 10 }}>
                      <TouchableOpacity
                        onPress={() => updateAvailabilityForLocalDay(dayStart, "open", "blocked")}
                        className="flex-1 py-3 rounded-lg bg-white/5 border border-white/10 items-center"
                        disabled={availabilitySubmitting || openCount === 0}
                      >
                        <Text className="text-slate-200 font-semibold">
                          {openCount === 0 ? "Day already off" : "Mark day off"}
                        </Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        onPress={() => updateAvailabilityForLocalDay(dayStart, "blocked", "open")}
                        className="flex-1 py-3 rounded-lg bg-white/5 border border-white/10 items-center"
                        disabled={availabilitySubmitting || blockedCount === 0}
                      >
                        <Text className={`font-semibold ${blockedCount === 0 ? "text-slate-500" : "text-slate-200"}`}>
                          {blockedCount === 0 ? "No off slots" : "Clear day off"}
                        </Text>
                      </TouchableOpacity>
                    </View>
                  </>
                );
              })()}
            </View>
          </View>
        </Modal>

	      <Modal
	        visible={meIsAlumni && (alumniTab === "requests" || alumniTab === "calendar") && rejectTargetIds.length > 0}
	        transparent
	        animationType="fade"
	        onRequestClose={() => {
	          if (rejectSubmitting) return;
	          setRejectTargetIds([]);
	          setRejectReason("");
	        }}
	      >
	        <View className="flex-1 bg-black/60 items-center justify-center px-6">
	          <View className="w-full rounded-2xl bg-[#050C19] border border-white/10 p-4">
	            <Text className="text-white font-semibold text-lg">
	              {rejectTargetIds.length > 1 ? `Reject bookings (${rejectTargetIds.length})` : "Reject booking"}
	            </Text>
	            {rejectTargetIds.length > 1 ? (
	              <Text className="text-slate-400 text-sm mt-1">This reason will apply to all selected requests.</Text>
	            ) : null}
	            <Text className="text-slate-300 text-sm mt-2">
	              Reject reason <Text className="text-red-300">*</Text>
	            </Text>
	            <TextInput
              value={rejectReason}
              onChangeText={setRejectReason}
              placeholder="Reason..."
              placeholderTextColor="#64748b"
              multiline
              editable={!rejectSubmitting}
              style={{ minHeight: 80 }}
              className="mt-2 bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-white"
            />

	            <View className="flex-row mt-3">
	              <TouchableOpacity
	                onPress={() => {
	                  if (rejectSubmitting) return;
	                  setRejectTargetIds([]);
	                  setRejectReason("");
	                }}
	                className="flex-1 mr-2 py-3 rounded-lg bg-white/5 border border-white/10 items-center"
	                disabled={rejectSubmitting}
	              >
                <Text className="text-slate-200 font-semibold">Back</Text>
              </TouchableOpacity>
	              <TouchableOpacity
	                onPress={handleReject}
	                disabled={rejectSubmitting || !rejectReason.trim()}
	                className={`flex-1 ml-2 py-3 rounded-lg items-center ${
	                  rejectSubmitting || !rejectReason.trim()
	                    ? "bg-red-500/10 border border-red-500/20"
	                    : "bg-red-500/20 border border-red-500/30"
	                }`}
	              >
	                <Text className="text-red-200 font-semibold">
	                  {rejectSubmitting
	                    ? "Rejecting..."
	                    : rejectTargetIds.length > 1
	                      ? `Reject (${rejectTargetIds.length})`
	                      : "Confirm reject"}
	                </Text>
	              </TouchableOpacity>
	            </View>
	          </View>
	        </View>
	      </Modal>

	      <Modal
	        visible={!!cancelTargetId}
	        transparent
	        animationType="fade"
	        onRequestClose={() => {
	          if (cancelSubmitting) return;
          setCancelTargetId(null);
          setCancelReason("");
        }}
      >
        <View className="flex-1 bg-black/60 items-center justify-center px-6">
          <View className="w-full rounded-2xl bg-[#050C19] border border-white/10 p-4">
            <Text className="text-white font-semibold text-lg">Cancel booking</Text>
            <Text className="text-slate-300 text-sm mt-2">
              Cancel reason <Text className="text-red-300">*</Text>
            </Text>
            <TextInput
              value={cancelReason}
              onChangeText={setCancelReason}
              placeholder="Reason..."
              placeholderTextColor="#64748b"
              multiline
              editable={!cancelSubmitting}
              style={{ minHeight: 80 }}
              className="mt-2 bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-white"
            />

            <View className="flex-row mt-3">
              <TouchableOpacity
                onPress={() => {
                  if (cancelSubmitting) return;
                  setCancelTargetId(null);
                  setCancelReason("");
                }}
                className="flex-1 mr-2 py-3 rounded-lg bg-white/5 border border-white/10 items-center"
                disabled={cancelSubmitting}
              >
                <Text className="text-slate-200 font-semibold">Back</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={handleConfirmCancel}
                disabled={cancelSubmitting || !cancelReason.trim()}
                className={`flex-1 ml-2 py-3 rounded-lg items-center ${
                  cancelSubmitting || !cancelReason.trim()
                    ? "bg-red-500/10 border border-red-500/20"
                    : "bg-red-500/20 border border-red-500/30"
                }`}
              >
                <Text className="text-red-200 font-semibold">
                  {cancelSubmitting ? "Cancelling..." : "Confirm cancel"}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

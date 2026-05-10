import { Query } from "react-native-appwrite";
import {
  databases,
  functions,
  DATABASE_ID,
  PROFILES_COLLECTION_ID,
  AVAILABILITY_SLOTS_COLLECTION_ID,
  BOOKINGS_COLLECTION_ID,
  BOOKINGS_FUNCTION_ID,
} from "../lib/appwrite";
import { isAlumniProfile } from "../lib/memberType";

export type ProfileDoc = {
  $id: string;
  displayName: string;
  avatarUrl?: string | null;
  status?: string | null;
  tags?: string[];
  memberType?: string | null;
};

export type AvailabilitySlotDoc = {
  $id: string;
  AlumniId: string;
  StartTime: string;
  EndTime: string;
  State: "open" | "pending" | "booked" | "blocked";
};

export type BookingStatus = "pending" | "confirmed" | "rejected" | "cancelled" | "expired";

export type BookingDoc = {
  $id: string;
  StudentId: string;
  AlumniId: string;
  CommunityId?: string | null;
  SlotIds?: string[];
  StartTime: string;
  EndTime: string;
  Status: BookingStatus;
  Message?: string | null;
  CancelReason?: string | null;
};

/**
 * Build case variants for legacy member-type filtering.
 */
function buildMemberTypeQueryValues(memberType: "student" | "alumni") {
  const canonical = memberType.trim().toLowerCase();
  const titleCase = canonical.charAt(0).toUpperCase() + canonical.slice(1);
  const upperCase = canonical.toUpperCase();
  return [...new Set([canonical, titleCase, upperCase])];
}

/**
 * Sort profile documents alphabetically by display name.
 */
function compareDisplayNames(a: ProfileDoc, b: ProfileDoc) {
  return String(a.displayName || "").localeCompare(String(b.displayName || ""), undefined, {
    sensitivity: "base",
  });
}

/**
 * Parse a bookings-function response without throwing on invalid JSON.
 */
function safeJsonParse(raw: unknown): any | null {
  if (typeof raw !== "string") return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/**
 * Execute the bookings cloud function and normalize any reported error.
 */
async function runBookingsFunction(payload: Record<string, unknown>) {
  let execution: any;
  try {
    execution = await functions.createExecution({
      functionId: BOOKINGS_FUNCTION_ID,
      body: JSON.stringify(payload),
      async: false,
    });
  } catch (err: any) {
    const msg = String(err?.message || err);
    if (msg.toLowerCase().includes("function with the requested id could not be found")) {
      const endpoint = process.env.EXPO_PUBLIC_APPWRITE_ENDPOINT || "(missing)";
      const projectId = process.env.EXPO_PUBLIC_APPWRITE_PROJECT_ID || "(missing)";
      throw new Error(
        `Bookings function not found (or you don't have execute permission). Verify the Function ID exists in the SAME Appwrite project and that Execute includes 'users' (or 'any').\nEndpoint: ${endpoint}\nProject: ${projectId}\nFunctionId: ${BOOKINGS_FUNCTION_ID}\nThen restart Expo.`
      );
    }
    throw err;
  }

  const parsed = safeJsonParse((execution as any)?.responseBody);
  if (parsed && parsed.ok === false) {
    throw new Error(parsed.error || "Booking action failed.");
  }
  return parsed ?? (execution as any);
}

/**
 * Ensure default availability slots exist for an alumni profile.
 */
export async function ensureSlots(alumniId: string) {
  return runBookingsFunction({ action: "ensureSlots", alumniId, daysAhead: null });
}

/**
 * Ensure availability slots exist through a configured future horizon.
 */
export async function ensureSlotsAhead(alumniId: string, daysAhead: number) {
  return runBookingsFunction({ action: "ensureSlots", alumniId, daysAhead });
}

/**
 * Request a booking for one or more alumni availability slots.
 */
export async function requestBooking(params: {
  alumniId: string;
  slotIds: string[];
  message?: string;
}) {
  return runBookingsFunction({
    action: "request",
    alumniId: params.alumniId,
    slotIds: params.slotIds,
    message: params.message ?? null,
  });
}

/**
 * Cancel a booking as the student who created it.
 */
export async function cancelBooking(bookingId: string, cancelReason: string) {
  return runBookingsFunction({ action: "cancel", bookingId, cancelReason });
}

/**
 * Cancel a booking as the alumni participant.
 */
export async function cancelBookingAsAlumni(bookingId: string, cancelReason: string) {
  return runBookingsFunction({ action: "cancelAsAlumni", bookingId, cancelReason });
}

/**
 * Approve a pending booking request.
 */
export async function approveBooking(bookingId: string) {
  return runBookingsFunction({ action: "approve", bookingId });
}

/**
 * Reject a pending booking request with a reason.
 */
export async function rejectBooking(bookingId: string, cancelReason: string) {
  return runBookingsFunction({ action: "reject", bookingId, cancelReason });
}

/**
 * Expire the current user's stale pending booking requests.
 */
export async function expireMyPendingBookings(params?: { beforeIso?: string; limit?: number }) {
  try {
    return await runBookingsFunction({
      action: "expireMyPending",
      beforeIso: params?.beforeIso ?? null,
      limit: params?.limit ?? null,
    });
  } catch (err: any) {
    const msg = String(err?.message || err);
    if (msg.toLowerCase().includes("unknown action")) {
      const endpoint = process.env.EXPO_PUBLIC_APPWRITE_ENDPOINT || "(missing)";
      const projectId = process.env.EXPO_PUBLIC_APPWRITE_PROJECT_ID || "(missing)";
      throw new Error(
        `Your Appwrite bookings function is outdated and doesn't support expiring pending requests yet.\n` +
          `Run: appwrite push functions -f ${BOOKINGS_FUNCTION_ID}\n` +
          `Endpoint: ${endpoint}\n` +
          `Project: ${projectId}`
      );
    }
    throw err;
  }
}

export async function repairMyBookingTimes(limit = 1000) {
  try {
    return await runBookingsFunction({
      action: "repairMyBookingTimes",
      limit,
    });
  } catch (err: any) {
    const msg = String(err?.message || err);
    if (msg.toLowerCase().includes("unknown action")) {
      return {
        ok: true,
        result: {
          repairedBookings: 0,
          repairedSlots: 0,
          unsupported: true,
        },
      };
    }
    throw err;
  }
}

export async function listAlumniProfiles(limit = 100) {
  const fetchLimit = Math.max(limit * 2, limit);
  const legacyTagVariants = buildMemberTypeQueryValues("alumni");

  const [memberTypeResponse, ...legacyTagResponses] = await Promise.all([
    databases.listDocuments(DATABASE_ID, PROFILES_COLLECTION_ID, [
      Query.equal("memberType", buildMemberTypeQueryValues("alumni")),
      Query.orderAsc("displayName"),
      Query.limit(fetchLimit),
    ]),
    ...legacyTagVariants.map((legacyTag) =>
      databases.listDocuments(DATABASE_ID, PROFILES_COLLECTION_ID, [
        Query.contains("tags", legacyTag),
        Query.orderAsc("displayName"),
        Query.limit(fetchLimit),
      ])
    ),
  ]);

  const merged = new Map<string, ProfileDoc>();
  const allDocuments = [
    ...memberTypeResponse.documents,
    ...legacyTagResponses.flatMap((response) => response.documents),
  ] as unknown as ProfileDoc[];

  for (const profile of allDocuments) {
    if (!isAlumniProfile(profile)) continue;
    merged.set(profile.$id, profile);
  }

  return [...merged.values()].sort(compareDisplayNames).slice(0, limit);
}

/**
 * List open availability slots for an alumni member within a time range.
 */
export async function listOpenSlotsForAlumni(params: {
  alumniId: string;
  fromIso: string;
  toIso: string;
  limit?: number;
}) {
  const response = await databases.listDocuments(DATABASE_ID, AVAILABILITY_SLOTS_COLLECTION_ID, [
    Query.equal("AlumniId", params.alumniId),
    Query.equal("State", "open"),
    Query.greaterThanEqual("StartTime", params.fromIso),
    Query.lessThanEqual("StartTime", params.toIso),
    Query.orderAsc("StartTime"),
    Query.limit(params.limit ?? 200),
  ]);
  return response.documents as unknown as AvailabilitySlotDoc[];
}

/**
 * List all availability slots for an alumni member within a time range.
 */
export async function listSlotsForAlumni(params: {
  alumniId: string;
  fromIso: string;
  toIso: string;
  limit?: number;
}) {
  const response = await databases.listDocuments(DATABASE_ID, AVAILABILITY_SLOTS_COLLECTION_ID, [
    Query.equal("AlumniId", params.alumniId),
    Query.greaterThanEqual("StartTime", params.fromIso),
    Query.lessThanEqual("StartTime", params.toIso),
    Query.orderAsc("StartTime"),
    Query.limit(params.limit ?? 500),
  ]);
  return response.documents as unknown as AvailabilitySlotDoc[];
}

/**
 * Update the state of a single availability slot.
 */
export async function setAvailabilitySlotState(slotId: string, state: AvailabilitySlotDoc["State"]) {
  const updated = await databases.updateDocument(DATABASE_ID, AVAILABILITY_SLOTS_COLLECTION_ID, slotId, { State: state });
  return updated as unknown as AvailabilitySlotDoc;
}

/**
 * List bookings created by a student user.
 */
export async function listStudentBookings(studentId: string, limit = 200) {
  const response = await databases.listDocuments(DATABASE_ID, BOOKINGS_COLLECTION_ID, [
    Query.equal("StudentId", studentId),
    Query.orderAsc("StartTime"),
    Query.limit(limit),
  ]);
  return response.documents as unknown as BookingDoc[];
}

/**
 * List bookings for an alumni member, optionally filtered by status.
 */
export async function listAlumniBookings(params: { alumniId: string; status?: BookingStatus; limit?: number }) {
  const queries = [Query.equal("AlumniId", params.alumniId)];
  if (params.status) queries.push(Query.equal("Status", params.status));
  queries.push(Query.orderAsc("StartTime"));
  queries.push(Query.limit(params.limit ?? 200));

  const response = await databases.listDocuments(DATABASE_ID, BOOKINGS_COLLECTION_ID, queries);
  return response.documents as unknown as BookingDoc[];
}

/**
 * List the newest pending bookings for an alumni member.
 */
export async function listAlumniPendingBookings(alumniId: string, limit = 200) {
  const response = await databases.listDocuments(DATABASE_ID, BOOKINGS_COLLECTION_ID, [
    Query.equal("AlumniId", alumniId),
    Query.equal("Status", "pending"),
    Query.orderDesc("$createdAt"),
    Query.limit(limit),
  ]);
  return response.documents as unknown as BookingDoc[];
}

/**
 * Page through an alumni member's bookings in reverse creation order.
 */
export async function listAlumniBookingsPage(params: {
  alumniId: string;
  limit?: number;
  cursorAfter?: string | null;
}) {
  const queries = [Query.equal("AlumniId", params.alumniId), Query.orderDesc("$createdAt"), Query.limit(params.limit ?? 50)];
  if (params.cursorAfter) queries.push(Query.cursorAfter(params.cursorAfter));
  const response = await databases.listDocuments(DATABASE_ID, BOOKINGS_COLLECTION_ID, queries);
  const docs = (response.documents as unknown as BookingDoc[]) || [];
  const nextCursor = docs.length > 0 ? String(docs[docs.length - 1].$id) : null;
  const hasMore = docs.length === (params.limit ?? 50);
  return { documents: docs, nextCursor, hasMore };
}

/**
 * List alumni bookings that overlap a requested time range.
 */
export async function listAlumniBookingsForRange(params: { alumniId: string; fromIso: string; toIso: string; limit?: number }) {
  const response = await databases.listDocuments(DATABASE_ID, BOOKINGS_COLLECTION_ID, [
    Query.equal("AlumniId", params.alumniId),
    Query.greaterThanEqual("StartTime", params.fromIso),
    Query.lessThanEqual("StartTime", params.toIso),
    Query.orderAsc("StartTime"),
    Query.limit(params.limit ?? 200),
  ]);
  return response.documents as unknown as BookingDoc[];
}

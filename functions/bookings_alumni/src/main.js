import {
  Client,
  Databases,
  ID,
  Messaging,
  Permission,
  Role,
  Query,
  Users,
} from 'node-appwrite';
import fs from 'node:fs';

const DEFAULT_HOURS = [9, 10, 11, 12, 13, 14, 15, 16]; // 9-17 UTC, 1h each
const SLOT_DURATION_MS = 60 * 60 * 1000;
const SLOT_LOCK_INFLIGHT_TTL_MS = 2 * 60 * 1000; // 2 minutes

/**
 * Small response helper to keep return shape consistent.
 */
function json(res, status, body) {
  return res.json(body, status);
}

function safeText(value, fallback = '-') {
  const text = String(value ?? '').trim();
  return text || fallback;
}

function parseStoredDate(value) {
  if (value == null) return null;
  if (typeof value === 'string' && !value.trim()) return null;

  const date =
    value instanceof Date ? new Date(value.getTime()) : new Date(value);
  const timestamp = date.getTime();
  if (!Number.isFinite(timestamp) || timestamp <= 0) return null;

  return date;
}

function normalizeSlotIds(value) {
  if (!Array.isArray(value)) return [];
  return value.map((slotId) => String(slotId ?? '').trim()).filter(Boolean);
}

function deriveBookingEndFromSlotCount(start, slotIds) {
  if (!start) return null;
  const slotCount = normalizeSlotIds(slotIds).length;
  if (slotCount < 1) return null;
  return new Date(start.getTime() + slotCount * SLOT_DURATION_MS);
}

function getSlotTimeRange(slot) {
  const start = parseStoredDate(
    slot?.StartTime ?? slot?.startTime ?? null
  );
  const explicitEnd = parseStoredDate(
    slot?.EndTime ?? slot?.endTime ?? null
  );
  const end =
    explicitEnd ||
    (start ? new Date(start.getTime() + SLOT_DURATION_MS) : null);

  if (!start || !end || end.getTime() <= start.getTime()) return null;
  return { start, end };
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

async function getUserById(users, userId) {
  const normalizedUserId = String(userId ?? '').trim();
  if (!normalizedUserId) return null;

  return users.get({ userId: normalizedUserId });
}

async function createEmailMessage(messaging, payload) {
  return messaging.createEmail(payload);
}

/**
 * Best-effort detection of whether this function is executing inside Docker.
 * Used to safely rewrite localhost endpoints to a reachable host.
 */
function isRunningInDocker() {
  if (
    process.env.APPWRITE_FUNCTION_RUNTIME_NAME ||
    process.env.APPWRITE_FUNCTION_RUNTIME_VERSION
  )
    return true;
  try {
    if (fs.existsSync('/.dockerenv')) return true;
  } catch {
    // ignore
  }
  try {
    const cgroup = fs.readFileSync('/proc/1/cgroup', 'utf8');
    return cgroup.includes('docker') || cgroup.includes('containerd');
  } catch {
    return false;
  }
}

/**
 * Convert a hex string in Linux /proc/net/route little-endian format to IPv4.
 */
function hexLittleEndianToIpv4(hex) {
  if (typeof hex !== 'string' || !/^[0-9A-Fa-f]{8}$/.test(hex)) return null;
  const b1 = parseInt(hex.slice(6, 8), 16);
  const b2 = parseInt(hex.slice(4, 6), 16);
  const b3 = parseInt(hex.slice(2, 4), 16);
  const b4 = parseInt(hex.slice(0, 2), 16);
  return [b1, b2, b3, b4].join('.');
}

/**
 * Linux-only: attempt to discover the Docker host/gateway from /proc/net/route.
 * This is used as a fallback for environments where host.docker.internal is unavailable.
 */
function getDefaultGatewayIpv4() {
  try {
    const content = fs.readFileSync('/proc/net/route', 'utf8');
    const lines = content.split('\n').slice(1); // skip header
    for (const line of lines) {
      const cols = line.trim().split(/\s+/);
      if (cols.length < 3) continue;
      const destination = cols[1];
      const gateway = cols[2];
      if (destination === '00000000') {
        return hexLittleEndianToIpv4(gateway);
      }
    }
  } catch {
    // ignore
  }
  return null;
}

/**
 * Parses JSON request bodies for Appwrite Functions (body may already be an object).
 * Returns null for invalid JSON.
 */
function parseJsonBody(req) {
  const raw = req?.body ?? '';
  if (!raw) return {};
  if (typeof raw === 'object') return raw;
  try {
    return JSON.parse(String(raw));
  } catch {
    return null;
  }
}

/**
 * Header lookup helper (handles both lower/upper casing).
 */
function getHeader(req, name) {
  const key = String(name).toLowerCase();
  const headers = req?.headers || {};
  return headers[key] ?? headers[name] ?? headers[name.toLowerCase()] ?? null;
}

/**
 * Determine alumni role based on a profile "memberType" value, with a legacy
 * fallback for older documents that still stored role in tags.
 */
function isAlumniProfile(profile) {
  const memberType = String(profile?.memberType || '').trim().toLowerCase();
  if (memberType === 'alumni') return true;
  if (memberType === 'student') return false;
  const tags = profile?.tags;
  if (!Array.isArray(tags)) return false;
  return tags.map((t) => String(t).toLowerCase()).includes('alumni');
}

/**
 * Normalize date calculations to UTC to avoid timezone drift in generated slots.
 */
function startOfUtcDay(date) {
  return new Date(
    Date.UTC(
      date.getUTCFullYear(),
      date.getUTCMonth(),
      date.getUTCDate(),
      0,
      0,
      0,
      0
    )
  );
}

/**
 * Add N days in UTC (avoids local timezone/DST drift).
 */
function addUtcDays(date, days) {
  const d = new Date(date.getTime());
  d.setUTCDate(d.getUTCDate() + days);
  return d;
}

/**
 * Builds a set of 1-hour availability slots for a UTC day at the provided hours.
 */
function buildSlotTimesForDay(dayUtc, hours = DEFAULT_HOURS) {
  return hours.map((h) => {
    const start = new Date(
      Date.UTC(
        dayUtc.getUTCFullYear(),
        dayUtc.getUTCMonth(),
        dayUtc.getUTCDate(),
        h,
        0,
        0,
        0
      )
    );
    const end = new Date(start.getTime() + 60 * 60 * 1000);
    return { start, end };
  });
}

/**
 * Fetch a user profile, returning null if it doesn't exist (404).
 */
async function getProfile(databases, { dbId, profilesCollectionId, userId }) {
  try {
    return await databases.getDocument(dbId, profilesCollectionId, userId);
  } catch (err) {
    const e = err;
    if (e?.code === 404) return null;
    throw err;
  }
}

function isConflictError(err) {
  const e = err;
  return (
    e?.code === 409 ||
    String(e?.message || '')
      .toLowerCase()
      .includes('already exists')
  );
}

function isUnknownAttributeError(err, attributeKey) {
  const message = String(err?.message || '').toLowerCase();
  const normalizedAttribute = String(attributeKey || '').trim().toLowerCase();
  if (!normalizedAttribute) return false;
  return (
    message.includes('unknown attribute') &&
    message.includes(normalizedAttribute)
  );
}

async function resolveDisplayName(
  users,
  databases,
  { dbId, profilesCollectionId, userId, fallback }
) {
  const normalizedUserId = String(userId ?? '').trim();
  if (!normalizedUserId) return fallback;

  try {
    const profile = await databases.getDocument(
      dbId,
      profilesCollectionId,
      normalizedUserId
    );
    const profileDisplayName = safeText(profile?.displayName, '');
    if (profileDisplayName) return profileDisplayName;
  } catch {
    // fall through
  }

  try {
    const appwriteUser = await getUserById(users, normalizedUserId);
    const userDisplayName = safeText(
      appwriteUser?.name || appwriteUser?.email,
      ''
    );
    if (userDisplayName) return userDisplayName;
  } catch {
    // fall through
  }

  return fallback;
}

function formatBookingDateRangeUtc(booking) {
  const start = parseStoredDate(booking?.StartTime ?? null);
  const end =
    parseStoredDate(booking?.EndTime ?? null) ||
    deriveBookingEndFromSlotCount(start, booking?.SlotIds);
  if (!start || !end) return safeText(booking?.StartTime, 'n/a');

  const dateFormatter = new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
  const timeFormatter = new Intl.DateTimeFormat('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'UTC',
  });

  const dateText = dateFormatter.format(start);
  const startTime = timeFormatter.format(start);
  const endTime = timeFormatter.format(end);
  return `${dateText} (${startTime}-${endTime})`;
}

function buildBookingEmailMessageId(kind, bookingId) {
  const safeKind = String(kind ?? '')
    .replace(/[^A-Za-z0-9]/g, '')
    .slice(0, 10)
    .toLowerCase();
  const normalized = String(bookingId ?? '')
    .replace(/[^A-Za-z0-9._-]/g, '')
    .slice(-24);
  return `bk_${safeKind || 'evt'}_${normalized || Date.now().toString(36)}`;
}

async function resolveSharedCommunityId(
  databases,
  {
    dbId,
    membershipsCollectionId,
    studentId,
    alumniId,
    preferredCommunityId,
    log,
  }
) {
  const normalizedStudentId = String(studentId ?? '').trim();
  const normalizedAlumniId = String(alumniId ?? '').trim();
  if (!normalizedStudentId || !normalizedAlumniId) return null;

  try {
    const page = await databases.listDocuments(dbId, membershipsCollectionId, [
      Query.equal('userId', [normalizedAlumniId, normalizedStudentId]),
      Query.limit(200),
    ]);
    const docs = Array.isArray(page?.documents) ? page.documents : [];

    const alumniCommunityIds = new Set();
    const studentCommunityIds = new Set();

    for (const m of docs) {
      const uid = String(m?.userId || '').trim();
      const cid = String(m?.communityId || '').trim();
      if (!cid) continue;
      if (uid === normalizedAlumniId) alumniCommunityIds.add(cid);
      if (uid === normalizedStudentId) studentCommunityIds.add(cid);
    }

    const shared = [...alumniCommunityIds].filter((id) =>
      studentCommunityIds.has(id)
    );
    if (shared.length === 0) {
      log?.(
        `[bookings_alumni] community resolve: no shared community found (alumni=${normalizedAlumniId || '-'} student=${normalizedStudentId || '-'})`
      );
      return null;
    }

    const preferred = String(preferredCommunityId ?? '').trim();
    if (preferred && shared.includes(preferred)) return preferred;

    shared.sort();
    return shared[0] || null;
  } catch (err) {
    log?.(
      `[bookings_alumni] community resolve: failed to list memberships (alumni=${normalizedAlumniId || '-'} student=${normalizedStudentId || '-'}): ${String(
        err?.message || err
      )}`
    );
    return null;
  }
}

async function resolveBookingsNotificationAdminUserId(
  databases,
  {
    dbId,
    communitiesCollectionId,
    membershipsCollectionId,
    communityIdHint,
    booking,
    log,
  }
) {
  const bookingCommunityId = String(booking?.CommunityId ?? '').trim();
  if (bookingCommunityId) {
    try {
      const community = await databases.getDocument(
        dbId,
        communitiesCollectionId,
        bookingCommunityId
      );
      const adminUserId = String(community?.adminUserId || '').trim();
      if (adminUserId) return adminUserId;
      log?.(
        `[bookings_alumni] admin resolve: booking community ${bookingCommunityId} has no adminUserId`
      );
    } catch (err) {
      log?.(
        `[bookings_alumni] admin resolve: failed to load booking community ${bookingCommunityId}: ${String(err?.message || err)}`
      );
    }
    return null;
  }

  const hinted = String(communityIdHint ?? '').trim();
  if (hinted) {
    try {
      const community = await databases.getDocument(
        dbId,
        communitiesCollectionId,
        hinted
      );
      const adminUserId = String(community?.adminUserId || '').trim();
      if (adminUserId) return adminUserId;
    } catch (err) {
      log?.(
        `[bookings_alumni] admin resolve: failed to load community ${hinted}: ${String(err?.message || err)}`
      );
    }
  }

  const studentId = String(booking?.StudentId ?? '').trim();
  const alumniId = String(booking?.AlumniId ?? '').trim();

  const shared = await resolveSharedCommunityId(databases, {
    dbId,
    membershipsCollectionId,
    studentId,
    alumniId,
    preferredCommunityId: hinted,
    log,
  });
  if (!shared) {
    return null;
  }

  try {
    const community = await databases.getDocument(
      dbId,
      communitiesCollectionId,
      shared
    );
    const adminUserId = String(community?.adminUserId || '').trim();
    if (adminUserId) return adminUserId;
    log?.(
      `[bookings_alumni] admin resolve: shared community ${shared} has no adminUserId`
    );
  } catch (err) {
    log?.(
      `[bookings_alumni] admin resolve: failed to load shared community ${shared}: ${String(err?.message || err)}`
    );
  }

  return null;
}

function buildBookingEmailContent({
  recipientDisplayName,
  headline,
  requesterDisplayName,
  alumnusDisplayName,
  statusLabel,
  statusColor,
  dateRangeText,
  messageText,
  cancelReasonText,
  cancelReasonLabel,
  buttonLabel,
  buttonUrl,
  includeMessageRow,
  includeCancelReasonRow,
}) {
  const rows = [
    ['Requester', escapeHtml(requesterDisplayName)],
    ['Alumnus', escapeHtml(alumnusDisplayName)],
    [
      'Status',
      `<span style="color:${escapeHtml(statusColor)};font-weight:600;">${escapeHtml(statusLabel)}</span>`,
    ],
    ['Date', escapeHtml(dateRangeText)],
  ];

  if (includeMessageRow) {
    rows.push(['Message', escapeHtml(messageText)]);
  }

  if (includeCancelReasonRow) {
    rows.push([cancelReasonLabel, escapeHtml(cancelReasonText)]);
  }

  const rowsHtml = rows
    .map(
      ([label, value]) => `
        <tr>
          <td style="padding:10px 0;border-top:1px solid #1d314d;width:160px;vertical-align:top;color:#7e8ea4;font-size:13px;">${escapeHtml(
        label
      )}</td>
          <td style="padding:10px 0;border-top:1px solid #1d314d;color:#d6e8fb;font-size:13px;line-height:1.5;">${value}</td>
        </tr>`
    )
    .join('');

  const effectiveButtonUrl = safeText(buttonUrl, '');
  const buttonHtml = effectiveButtonUrl
    ? `<div style="margin-top:18px;">
          <a href="${escapeHtml(effectiveButtonUrl)}" style="display:inline-block;padding:10px 14px;border-radius:10px;background:#01294d;border:1px solid #2b5f8f;color:#d7ecff;font-size:13px;font-weight:600;text-decoration:none;">${escapeHtml(
      buttonLabel
    )}</a>
        </div>`
    : '';

  return `<!doctype html>
<html>
  <body style="margin:0;padding:0;background:#000814;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#000814;background-image:radial-gradient(circle at 15% 10%, rgba(1,41,77,0.35), transparent 45%), radial-gradient(circle at 85% 85%, rgba(0,85,143,0.24), transparent 45%);padding:26px 14px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:640px;background:#071328;border:1px solid #1d314d;border-radius:18px;overflow:hidden;box-shadow:0 18px 60px rgba(0,0,0,0.45);">
            <tr>
              <td style="background:linear-gradient(115deg,#000814 0%,#01294d 50%,#00558f 100%);padding:18px 24px;">
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                  <tr>
                    <td style="width:48px;vertical-align:top;">
                      <div style="width:38px;height:38px;border-radius:999px;background:rgba(255,255,255,0.15);border:1px solid rgba(255,255,255,0.25);text-align:center;line-height:38px;font-size:15px;font-weight:700;color:#ffffff;">AC</div>
                    </td>
                    <td style="vertical-align:middle;">
                      <div style="font-size:20px;font-weight:700;color:#ffffff;letter-spacing:0.2px;">Alumni<span style="color:#7ec4fa;">Connect</span></div>
                      <div style="margin-top:4px;font-size:12px;color:#d6e8fb;">Booking Notification</div>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
            <tr>
              <td style="padding:24px 24px 18px 24px;">
                <p style="margin:0 0 14px 0;color:#e6eef8;font-size:16px;line-height:1.6;">
                  Hi, ${escapeHtml(recipientDisplayName)}
                </p>
                <p style="margin:0 0 14px 0;color:#e6eef8;font-size:16px;line-height:1.6;">
                  ${escapeHtml(headline)}
                </p>

                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:14px;border-collapse:collapse;">
                  ${rowsHtml}
                </table>

                <p style="margin:18px 0 0 0;color:#e6eef8;font-size:16px;line-height:1.6;">
                  Best regards,<br/>AlumniConnect Team
                </p>

                ${buttonHtml}
              </td>
            </tr>
            <tr>
              <td style="padding:12px 24px;background:#050c19;border-top:1px solid #18283f;">
                <div style="font-size:11px;color:#607287;">AlumniConnect • University of Glasgow Community Platform</div>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

async function sendBookingNotificationEmail({
  kind,
  booking,
  actorUserId,
  recipientUserId,
  recipientOverrideUserId,
  databases,
  users,
  messaging,
  dbId,
  profilesCollectionId,
  incomingRequestsUrl,
  allRequestsUrl,
  log,
}) {
  const intendedRecipientId = String(recipientUserId ?? '').trim();
  const bookingId = String(
    booking?.$id || booking?.id || booking?.BookingId || ''
  ).trim();
  const messageId = buildBookingEmailMessageId(kind, bookingId);
  if (!intendedRecipientId) {
    log?.(
      `[bookings_alumni] email skipped kind=${String(kind)} booking=${bookingId || '-'}: missing recipient`
    );
    return { status: 'skipped', reason: 'missing recipient', messageId };
  }

  let effectiveRecipientId = intendedRecipientId;
  const overrideUserId = String(recipientOverrideUserId ?? '').trim();
  if (overrideUserId) effectiveRecipientId = overrideUserId;
  // If you want emails to go to the actual booking participant (student/alumni),
  // ensure `notifyAfterBookingAction` uses `recipientOverrideMode = "none"`.

  log?.(
    `[bookings_alumni] email attempt kind=${String(kind)} booking=${bookingId || '-'} messageId=${messageId} to=${effectiveRecipientId} (intended=${intendedRecipientId})`
  );

  let recipientUser;
  try {
    recipientUser = await getUserById(users, effectiveRecipientId);
  } catch (err) {
    log?.(
      `[bookings_alumni] email skip: failed to load recipient user ${effectiveRecipientId}: ${String(err?.message || err)}`
    );
    return { status: 'skipped', reason: 'missing recipient user', messageId };
  }
  if (!recipientUser?.email) {
    log?.(
      `[bookings_alumni] email skip: recipient ${effectiveRecipientId} has no email`
    );
    return { status: 'skipped', reason: 'recipient has no email', messageId };
  }

  const recipientEmailText = String(recipientUser.email || '').trim();
  const maskedRecipientEmail = recipientEmailText
    ? recipientEmailText.replace(/^(.{0,2}).*(@.*)$/, '$1***$2')
    : '';
  if (maskedRecipientEmail) {
    log?.(
      `[bookings_alumni] email recipient resolved userId=${effectiveRecipientId} email=${maskedRecipientEmail}`
    );
  }

  const studentId = String(booking?.StudentId ?? '').trim();
  const alumniId = String(booking?.AlumniId ?? '').trim();

  const [actorDisplayName, requesterDisplayName, alumnusDisplayName] =
    await Promise.all([
      resolveDisplayName(users, databases, {
        dbId,
        profilesCollectionId,
        userId: actorUserId,
        fallback: 'Someone',
      }),
      resolveDisplayName(users, databases, {
        dbId,
        profilesCollectionId,
        userId: studentId,
        fallback: 'Requester',
      }),
      resolveDisplayName(users, databases, {
        dbId,
        profilesCollectionId,
        userId: alumniId,
        fallback: 'Alumnus',
      }),
    ]);

  const greetingDisplayName =
    kind === 'request' || kind === 'student_cancel'
      ? alumnusDisplayName
      : requesterDisplayName;

  const dateRangeText = formatBookingDateRangeUtc(booking);
  const bookingMessageText = safeText(booking?.Message, '-');
  const bookingCancelReasonText = safeText(booking?.CancelReason, '-');

  const spec = (() => {
    if (kind === 'request') {
      return {
        subject: '[AlumniConnect] New booking request',
        headline: `${actorDisplayName} has sent you a booking request.`,
        statusLabel: 'Pending',
        statusColor: '#3b82f6',
        includeMessageRow: true,
        includeCancelReasonRow: false,
        messageText: bookingMessageText,
        cancelReasonText: '-',
        cancelReasonLabel: 'Cancel reason',
        buttonLabel: 'Open Incoming Requests',
        buttonUrl: incomingRequestsUrl,
      };
    }
    if (kind === 'student_cancel') {
      return {
        subject: '[AlumniConnect] Booking request updated',
        headline: `${actorDisplayName} has cancelled their booking request.`,
        statusLabel: 'Cancelled',
        statusColor: '#9ca3af',
        includeMessageRow: true,
        includeCancelReasonRow: true,
        messageText: bookingMessageText,
        cancelReasonText: bookingCancelReasonText,
        cancelReasonLabel: 'Cancel reason',
        buttonLabel: 'Open All Requests',
        buttonUrl: allRequestsUrl,
      };
    }
    if (kind === 'alumni_approve') {
      return {
        subject: '[AlumniConnect] Booking request updated',
        headline: `${actorDisplayName} has approved your booking request.`,
        statusLabel: 'Approved',
        statusColor: '#22c55e',
        includeMessageRow: true,
        includeCancelReasonRow: false,
        messageText: bookingMessageText,
        cancelReasonText: '-',
        cancelReasonLabel: 'Cancel reason',
        buttonLabel: 'Open All Requests',
        buttonUrl: allRequestsUrl,
      };
    }
    if (kind === 'alumni_reject') {
      return {
        subject: '[AlumniConnect] Booking request updated',
        headline: `${actorDisplayName} has rejected your booking request.`,
        statusLabel: 'Rejected',
        statusColor: '#ef4444',
        includeMessageRow: true,
        includeCancelReasonRow: true,
        messageText: bookingMessageText,
        cancelReasonText: bookingCancelReasonText,
        cancelReasonLabel: 'Reject reason',
        buttonLabel: 'Open All Requests',
        buttonUrl: allRequestsUrl,
      };
    }
    if (kind === 'alumni_cancel') {
      return {
        subject: '[AlumniConnect] Booking request updated',
        headline: `${actorDisplayName} has cancelled your booking request.`,
        statusLabel: 'Cancelled',
        statusColor: '#9ca3af',
        includeMessageRow: true,
        includeCancelReasonRow: true,
        messageText: bookingMessageText,
        cancelReasonText: bookingCancelReasonText,
        cancelReasonLabel: 'Cancel reason',
        buttonLabel: 'Open All Requests',
        buttonUrl: allRequestsUrl,
      };
    }
    return null;
  })();

  if (!spec) return { status: 'skipped', reason: 'unknown kind' };

  const content = buildBookingEmailContent({
    recipientDisplayName: greetingDisplayName,
    headline: spec.headline,
    requesterDisplayName,
    alumnusDisplayName,
    statusLabel: spec.statusLabel,
    statusColor: spec.statusColor,
    dateRangeText,
    messageText: spec.messageText,
    cancelReasonText: spec.cancelReasonText,
    cancelReasonLabel: spec.cancelReasonLabel,
    buttonLabel: spec.buttonLabel,
    buttonUrl: spec.buttonUrl,
    includeMessageRow: spec.includeMessageRow,
    includeCancelReasonRow: spec.includeCancelReasonRow,
  });

  try {
    await createEmailMessage(messaging, {
      messageId,
      subject: spec.subject,
      content,
      topics: [],
      users: [effectiveRecipientId],
      targets: [],
      cc: [],
      bcc: [],
      attachments: [],
      draft: false,
      html: true,
    });
  } catch (err) {
    if (isConflictError(err)) {
      log?.(
        `[bookings_alumni] email deduped kind=${String(kind)} booking=${bookingId || '-'} messageId=${messageId}`
      );
      return { status: 'sent', deduped: true, messageId };
    }
    log?.(
      `[bookings_alumni] email failed kind=${String(kind)} booking=${bookingId || '-'} messageId=${messageId} to=${effectiveRecipientId}: ${String(
        err?.message || err
      )}`
    );
    return { status: 'failed', error: String(err?.message || err), messageId };
  }

  log?.(
    `[bookings_alumni] email sent kind=${String(kind)} booking=${bookingId || '-'} messageId=${messageId} to=${effectiveRecipientId} (intended=${intendedRecipientId})`
  );
  return { status: 'sent', messageId };
}

async function notifyAfterBookingAction({
  kind,
  booking,
  actorUserId,
  recipientUserId,
  communityIdHint,
  databases,
  users,
  messaging,
  dbId,
  profilesCollectionId,
  communitiesCollectionId,
  membershipsCollectionId,
  incomingRequestsUrl,
  allRequestsUrl,
  log,
}) {
  const bookingId = String(
    booking?.$id || booking?.id || booking?.BookingId || ''
  ).trim();

  // TEMP (testing): route booking emails to the community admin inbox to avoid emailing real users.
  // Set to "none" to email the actual booking participant.
  const recipientOverrideMode = 'admin'; // "admin" | "none"

  let recipientOverrideUserId = '';
  if (recipientOverrideMode === 'admin') {
    // If booking.CommunityId (preferred) or `communityIdHint` is available, this is a single community lookup.
    // Otherwise we resolve a shared community via memberships (extra DB reads).
    const adminUserId = await resolveBookingsNotificationAdminUserId(
      databases,
      {
        dbId,
        communitiesCollectionId,
        membershipsCollectionId,
        communityIdHint,
        booking,
        log,
      }
    );

    if (!adminUserId) {
      log?.(
        `[bookings_alumni] email skipped kind=${String(kind)} booking=${bookingId || '-'}: unable to resolve community admin userId`
      );
      return { status: 'skipped', reason: 'missing admin override' };
    }

    recipientOverrideUserId = adminUserId;
  }

  try {
    return await sendBookingNotificationEmail({
      kind,
      booking,
      actorUserId,
      recipientUserId,
      recipientOverrideUserId,
      databases,
      users,
      messaging,
      dbId,
      profilesCollectionId,
      incomingRequestsUrl,
      allRequestsUrl,
      log,
    });
  } catch (err) {
    log?.(
      `[bookings_alumni] email failed kind=${String(kind)} booking=${bookingId || '-'}: ${String(err?.message || err)}`
    );
    return { status: 'failed', error: String(err?.message || err) };
  }
}

async function assertCollectionExists(databases, { dbId, collectionId }) {
  try {
    await databases.listDocuments(dbId, collectionId, [Query.limit(1)]);
    return { ok: true };
  } catch (err) {
    const e = err;
    if (e?.code === 404) {
      return {
        ok: false,
        status: 500,
        error: `Missing required table '${collectionId}'. Create it in Appwrite (see migration-manual.md) and redeploy the function.`,
      };
    }
    throw err;
  }
}

async function getDocumentOrNull(
  databases,
  { dbId, collectionId, documentId }
) {
  try {
    return await databases.getDocument(dbId, collectionId, documentId);
  } catch (err) {
    const e = err;
    if (e?.code === 404) return null;
    throw err;
  }
}

async function deleteDocumentQuiet(
  databases,
  { dbId, collectionId, documentId }
) {
  try {
    await databases.deleteDocument(dbId, collectionId, documentId);
  } catch {
    // ignore
  }
}

/**
 * Ensures the alumni has availability slot documents for the next N days.
 * Slots are created idempotently (duplicate StartTime conflicts are skipped).
 */
async function ensureSlotsForAlumni(
  databases,
  { dbId, slotsCollectionId, alumniId, daysAhead = 7 }
) {
  const todayUtc = startOfUtcDay(new Date());
  let created = 0;
  let skipped = 0;

  const horizonDays = Math.max(1, Math.min(Number(daysAhead) || 14, 60));

  for (let dayOffset = 0; dayOffset < horizonDays; dayOffset += 1) {
    const dayUtc = addUtcDays(todayUtc, dayOffset);
    const slots = buildSlotTimesForDay(dayUtc);
    for (const slot of slots) {
      const slotDocId = ID.unique();
      const data = {
        AlumniId: alumniId,
        StartTime: slot.start.toISOString(),
        EndTime: slot.end.toISOString(),
        State: 'open',
      };

      try {
        await databases.createDocument(
          dbId,
          slotsCollectionId,
          slotDocId,
          data,
          [
            Permission.read(Role.users()),
            Permission.update(Role.user(alumniId)),
            Permission.delete(Role.user(alumniId)),
          ]
        );
        created += 1;
      } catch (err) {
        // Unique index on (AlumniId, StartTime) will throw on duplicates.
        const e = err;
        if (
          e?.code === 409 ||
          String(e?.message || '')
            .toLowerCase()
            .includes('already exists')
        ) {
          skipped += 1;
          continue;
        }
        throw err;
      }
    }
  }

  return { created, skipped };
}

/**
 * Fetch slots by id (used to validate booking requests).
 */
async function getSlotsByIds(databases, { dbId, slotsCollectionId, slotIds }) {
  const results = [];
  for (const slotId of slotIds) {
    const doc = await databases.getDocument(dbId, slotsCollectionId, slotId);
    results.push(doc);
  }
  return results;
}

/**
 * Given slot docs, derive the booking StartTime/EndTime bounds.
 */
function minMaxSlotTimes(slots) {
  let minStart = null;
  let maxEnd = null;
  for (const s of slots) {
    const range = getSlotTimeRange(s);
    if (!range) continue;
    const { start, end } = range;
    if (!minStart || start.getTime() < minStart.getTime()) minStart = start;
    if (!maxEnd || end.getTime() > maxEnd.getTime()) maxEnd = end;
  }
  return { minStart, maxEnd };
}

async function repairLegacyBookingTimes(
  databases,
  {
    dbId,
    slotsCollectionId,
    bookingsCollectionId,
    callerUserId,
    callerIsAlumni,
    limit = 1000,
  }
) {
  if (!callerUserId) {
    return { ok: false, status: 401, error: 'Missing user context.' };
  }

  const max = Math.max(1, Math.min(Number(limit) || 1000, 5000));
  const pageSize = 100;
  let cursor = null;
  let scannedBookings = 0;
  let repairedBookings = 0;
  let repairedSlots = 0;
  let failures = 0;

  const ownerField = callerIsAlumni ? 'AlumniId' : 'StudentId';
  const slotCache = new Map();

  const loadSlot = async (slotId) => {
    const normalizedSlotId = String(slotId || '').trim();
    if (!normalizedSlotId) return null;
    if (slotCache.has(normalizedSlotId)) {
      return slotCache.get(normalizedSlotId);
    }

    const slot = await getDocumentOrNull(databases, {
      dbId,
      collectionId: slotsCollectionId,
      documentId: normalizedSlotId,
    });
    slotCache.set(normalizedSlotId, slot);
    return slot;
  };

  while (scannedBookings < max) {
    const queries = [
      Query.equal(ownerField, callerUserId),
      Query.orderDesc('$createdAt'),
      Query.limit(Math.min(pageSize, max - scannedBookings)),
    ];
    if (cursor) queries.push(Query.cursorAfter(cursor));

    const page = await databases.listDocuments(dbId, bookingsCollectionId, queries);
    const docs = Array.isArray(page?.documents) ? page.documents : [];
    if (docs.length === 0) break;

    scannedBookings += docs.length;
    cursor = docs[docs.length - 1]?.$id ?? null;

    for (const booking of docs) {
      try {
        const slotIds = normalizeSlotIds(booking?.SlotIds);
        const slotDocs = [];

        for (const slotId of slotIds) {
          let slot = await loadSlot(slotId);
          if (!slot) continue;

          const slotStart = parseStoredDate(slot?.StartTime ?? null);
          const slotEnd = parseStoredDate(slot?.EndTime ?? null);
          if (slotStart && !slotEnd) {
            slot = await databases.updateDocument(
              dbId,
              slotsCollectionId,
              String(slot.$id || slotId),
              {
                EndTime: new Date(slotStart.getTime() + SLOT_DURATION_MS).toISOString(),
              }
            );
            slotCache.set(String(slot.$id || slotId), slot);
            repairedSlots += 1;
          }

          slotDocs.push(slot);
        }

        const currentEnd = parseStoredDate(booking?.EndTime ?? null);
        if (currentEnd) continue;

        let nextEnd = null;
        if (slotIds.length > 0 && slotDocs.length === slotIds.length) {
          const { maxEnd } = minMaxSlotTimes(slotDocs);
          nextEnd = maxEnd;
        }
        if (!nextEnd) {
          const bookingStart = parseStoredDate(booking?.StartTime ?? null);
          nextEnd = deriveBookingEndFromSlotCount(bookingStart, slotIds);
        }

        if (!nextEnd) continue;

        await databases.updateDocument(dbId, bookingsCollectionId, booking.$id, {
          EndTime: nextEnd.toISOString(),
        });
        repairedBookings += 1;
      } catch {
        failures += 1;
      }
    }

    if (docs.length < pageSize) break;
  }

  return {
    ok: true,
    result: {
      ownerField,
      scannedBookings,
      repairedBookings,
      repairedSlots,
      failures,
    },
  };
}

/**
 * Student creates a pending booking request for one or two open slots.
 * Also flips the referenced slot docs from open -> pending (best-effort).
 */
async function requestBooking(
  databases,
  {
    dbId,
    slotsCollectionId,
    slotLocksCollectionId,
    bookingsCollectionId,
    callerUserId,
    communityId,
    alumniId,
    slotIds,
    message,
  }
) {
  if (!Array.isArray(slotIds) || slotIds.length < 1 || slotIds.length > 2) {
    return { ok: false, status: 400, error: 'Select 1 or 2 slots.' };
  }
  if (slotIds.some((x) => typeof x !== 'string' || !x.trim())) {
    return { ok: false, status: 400, error: 'Invalid SlotIds.' };
  }
  if (typeof alumniId !== 'string' || !alumniId.trim()) {
    return { ok: false, status: 400, error: 'Invalid AlumniId.' };
  }

  // Validate slots exist and are open for that alumni.
  const slots = await getSlotsByIds(databases, {
    dbId,
    slotsCollectionId,
    slotIds,
  });
  for (const slot of slots) {
    if (slot.AlumniId !== alumniId) {
      return {
        ok: false,
        status: 400,
        error: 'One or more slots do not belong to this alumni.',
      };
    }
    if (slot.State !== 'open') {
      return {
        ok: false,
        status: 409,
        error: 'One or more slots are no longer available.',
      };
    }
  }

  // Option A: only allow 2-slot requests if they are consecutive (e.g. 09:00-10:00 and 10:00-11:00).
  let bookingStart = null;
  let bookingEnd = null;
  if (slots.length === 1) {
    const range = getSlotTimeRange(slots[0]);
    bookingStart = range?.start ?? null;
    bookingEnd = range?.end ?? null;
  } else {
    const ranges = [...slots]
      .map((slot) => getSlotTimeRange(slot))
      .filter(Boolean)
      .sort((left, right) => left.start.getTime() - right.start.getTime());

    if (ranges.length !== slots.length) {
      return { ok: false, status: 400, error: 'Invalid slot time data.' };
    }

    const firstStart = ranges[0].start;
    const firstEnd = ranges[0].end;
    const secondStart = ranges[1].start;
    const secondEnd = ranges[1].end;
    if (firstEnd.getTime() !== secondStart.getTime()) {
      return {
        ok: false,
        status: 400,
        error: 'To book 2 slots, select consecutive times.',
      };
    }

    bookingStart = firstStart;
    bookingEnd = secondEnd;
  }

  if (
    !bookingStart ||
    !bookingEnd ||
    Number.isNaN(bookingStart.getTime()) ||
    Number.isNaN(bookingEnd.getTime())
  ) {
    return { ok: false, status: 400, error: 'Invalid slot time data.' };
  }

  const locksReady = await assertCollectionExists(databases, {
    dbId,
    collectionId: slotLocksCollectionId,
  });
  if (!locksReady.ok) return locksReady;

  const bookingId = ID.unique();
  const inflightExpiresAtIso = new Date(
    Date.now() + SLOT_LOCK_INFLIGHT_TTL_MS
  ).toISOString();

  // Acquire per-slot locks first to prevent double-booking under concurrency.
  // Lock document id is the SlotId, so createDocument is an atomic "claim".
  const acquiredLockIds = [];
  const sortedSlotIds = [...slotIds].map(String).sort();
  try {
    for (const slotId of sortedSlotIds) {
      try {
        await databases.createDocument(
          dbId,
          slotLocksCollectionId,
          slotId,
          {
            SlotId: slotId,
            BookingId: bookingId,
            AlumniId: alumniId,
            StudentId: callerUserId,
            ExpiresAt: inflightExpiresAtIso,
          },
          []
        );
        acquiredLockIds.push(slotId);
        continue;
      } catch (err) {
        if (!isConflictError(err)) throw err;

        // If a lock exists, only treat it as reclaimable if it is expired, or its booking is no longer pending.
        const existing = await getDocumentOrNull(databases, {
          dbId,
          collectionId: slotLocksCollectionId,
          documentId: slotId,
        });
        const now = Date.now();
        const expiresMs = existing?.ExpiresAt
          ? new Date(existing.ExpiresAt).getTime()
          : NaN;
        const isExpired = Number.isNaN(expiresMs) ? true : expiresMs <= now;

        if (!existing || isExpired) {
          await deleteDocumentQuiet(databases, {
            dbId,
            collectionId: slotLocksCollectionId,
            documentId: slotId,
          });
          // retry once
          await databases.createDocument(
            dbId,
            slotLocksCollectionId,
            slotId,
            {
              SlotId: slotId,
              BookingId: bookingId,
              AlumniId: alumniId,
              StudentId: callerUserId,
              ExpiresAt: inflightExpiresAtIso,
            },
            []
          );
          acquiredLockIds.push(slotId);
          continue;
        }

        const existingBookingId = String(existing?.BookingId || '');
        if (existingBookingId) {
          const existingBooking = await getDocumentOrNull(databases, {
            dbId,
            collectionId: bookingsCollectionId,
            documentId: existingBookingId,
          });
          if (existingBooking) {
            const status = String(existingBooking?.Status || '').toLowerCase();
            if (status !== 'pending') {
              await deleteDocumentQuiet(databases, {
                dbId,
                collectionId: slotLocksCollectionId,
                documentId: slotId,
              });
              // retry once
              await databases.createDocument(
                dbId,
                slotLocksCollectionId,
                slotId,
                {
                  SlotId: slotId,
                  BookingId: bookingId,
                  AlumniId: alumniId,
                  StudentId: callerUserId,
                  ExpiresAt: inflightExpiresAtIso,
                },
                []
              );
              acquiredLockIds.push(slotId);
              continue;
            }
          } else {
            // Booking doc may still be in-flight for the lock owner.
            // If the lock is not expired, treat as conflict (do not reclaim).
            return {
              ok: false,
              status: 409,
              error: 'One or more slots are no longer available.',
            };
          }
        }

        return {
          ok: false,
          status: 409,
          error: 'One or more slots are no longer available.',
        };
      }
    }
  } catch (err) {
    await Promise.all(
      acquiredLockIds.map((slotId) =>
        deleteDocumentQuiet(databases, {
          dbId,
          collectionId: slotLocksCollectionId,
          documentId: slotId,
        })
      )
    );
    throw err;
  }

  const bookingData = {
    StudentId: callerUserId,
    AlumniId: alumniId,
    SlotIds: slotIds,
    StartTime: bookingStart.toISOString(),
    EndTime: bookingEnd.toISOString(),
    Status: 'pending',
    Message:
      typeof message === 'string' && message.trim()
        ? message.trim().slice(0, 1000)
        : null,
    CancelReason: null,
  };
  const normalizedCommunityId =
    typeof communityId === 'string' && communityId.trim()
      ? communityId.trim()
      : null;
  if (normalizedCommunityId) {
    bookingData.CommunityId = normalizedCommunityId;
  }

  const bookingPermissions = [
    Permission.read(Role.user(callerUserId)),
    Permission.read(Role.user(alumniId)),
  ];

  let booking;
  try {
    booking = await databases.createDocument(
      dbId,
      bookingsCollectionId,
      bookingId,
      bookingData,
      bookingPermissions
    );
  } catch (err) {
    if (
      normalizedCommunityId &&
      isUnknownAttributeError(err, 'CommunityId')
    ) {
      const legacyBookingData = { ...bookingData };
      delete legacyBookingData.CommunityId;
      booking = await databases.createDocument(
        dbId,
        bookingsCollectionId,
        bookingId,
        legacyBookingData,
        bookingPermissions
      );
    } else {
      // If booking creation fails, release acquired locks.
      await Promise.all(
        acquiredLockIds.map((slotId) =>
          deleteDocumentQuiet(databases, {
            dbId,
            collectionId: slotLocksCollectionId,
            documentId: slotId,
          })
        )
      );
      throw err;
    }
  }

  // Mark slots as pending (best-effort; locks are the source of truth for exclusivity).
  await Promise.allSettled(
    slotIds.map((slotId) =>
      databases.updateDocument(dbId, slotsCollectionId, slotId, {
        State: 'pending',
      })
    )
  );

  // Extend lock TTL to the booking start time so it persists for the pending window.
  await Promise.allSettled(
    acquiredLockIds.map((slotId) =>
      databases.updateDocument(dbId, slotLocksCollectionId, slotId, {
        ExpiresAt: bookingStart.toISOString(),
      })
    )
  );

  return { ok: true, booking };
}

/**
 * Student cancels a booking. Frees any pending/booked slots back to open.
 */
async function cancelBooking(
  databases,
  {
    dbId,
    slotsCollectionId,
    slotLocksCollectionId,
    bookingsCollectionId,
    callerUserId,
    bookingId,
    cancelReason,
  }
) {
  if (typeof cancelReason !== 'string' || !cancelReason.trim()) {
    return {
      ok: false,
      status: 400,
      error: 'CancelReason is required when cancelling.',
    };
  }

  const booking = await databases.getDocument(
    dbId,
    bookingsCollectionId,
    bookingId
  );
  if (booking.StudentId !== callerUserId) {
    return {
      ok: false,
      status: 403,
      error: 'Only the student can cancel this booking.',
    };
  }

  if (booking.Status === 'cancelled') {
    return { ok: true, booking, changed: false };
  }
  if (booking.Status === 'rejected' || booking.Status === 'expired') {
    return {
      ok: false,
      status: 409,
      error: `Cannot cancel a ${String(booking.Status)} booking.`,
    };
  }

  const updated = await databases.updateDocument(
    dbId,
    bookingsCollectionId,
    bookingId,
    {
      Status: 'cancelled',
      CancelReason: cancelReason.trim().slice(0, 300),
    }
  );

  const slotIds = Array.isArray(booking.SlotIds) ? booking.SlotIds : [];
  await Promise.all(
    slotIds.map(async (slotId) => {
      try {
        const slot = await databases.getDocument(
          dbId,
          slotsCollectionId,
          slotId
        );
        if (slot.State === 'pending' || slot.State === 'booked') {
          await databases.updateDocument(dbId, slotsCollectionId, slotId, {
            State: 'open',
          });
        }
      } catch {
        // ignore missing slot docs
      }
    })
  );

  await Promise.all(
    slotIds.map((slotId) =>
      deleteDocumentQuiet(databases, {
        dbId,
        collectionId: slotLocksCollectionId,
        documentId: slotId,
      })
    )
  );

  return { ok: true, booking: updated, changed: true };
}

/**
 * Alumni cancels an existing booking (typically after it was approved/confirmed).
 */
async function cancelBookingAsAlumni(
  databases,
  {
    dbId,
    slotsCollectionId,
    slotLocksCollectionId,
    bookingsCollectionId,
    callerUserId,
    bookingId,
    cancelReason,
  }
) {
  if (typeof cancelReason !== 'string' || !cancelReason.trim()) {
    return {
      ok: false,
      status: 400,
      error: 'CancelReason is required when cancelling.',
    };
  }

  const booking = await databases.getDocument(
    dbId,
    bookingsCollectionId,
    bookingId
  );
  if (booking.AlumniId !== callerUserId) {
    return {
      ok: false,
      status: 403,
      error: 'Only the alumni can cancel this booking.',
    };
  }

  if (booking.Status === 'cancelled') {
    return { ok: true, booking, changed: false };
  }
  if (booking.Status === 'rejected' || booking.Status === 'expired') {
    return {
      ok: false,
      status: 409,
      error: `Cannot cancel a ${String(booking.Status)} booking.`,
    };
  }

  const updated = await databases.updateDocument(
    dbId,
    bookingsCollectionId,
    bookingId,
    {
      Status: 'cancelled',
      CancelReason: cancelReason.trim().slice(0, 300),
    }
  );

  const slotIds = Array.isArray(booking.SlotIds) ? booking.SlotIds : [];
  await Promise.all(
    slotIds.map(async (slotId) => {
      try {
        const slot = await databases.getDocument(
          dbId,
          slotsCollectionId,
          slotId
        );
        if (slot.State === 'pending' || slot.State === 'booked') {
          await databases.updateDocument(dbId, slotsCollectionId, slotId, {
            State: 'open',
          });
        }
      } catch {
        // ignore missing slot docs
      }
    })
  );

  await Promise.all(
    slotIds.map((slotId) =>
      deleteDocumentQuiet(databases, {
        dbId,
        collectionId: slotLocksCollectionId,
        documentId: slotId,
      })
    )
  );

  return { ok: true, booking: updated, changed: true };
}

/**
 * Alumni approves a pending booking and marks associated slots as booked.
 */
async function approveBooking(
  databases,
  {
    dbId,
    slotsCollectionId,
    slotLocksCollectionId,
    bookingsCollectionId,
    callerUserId,
    bookingId,
  }
) {
  const booking = await databases.getDocument(
    dbId,
    bookingsCollectionId,
    bookingId
  );
  if (booking.AlumniId !== callerUserId) {
    return {
      ok: false,
      status: 403,
      error: 'Only the alumni can approve this booking.',
    };
  }
  if (booking.Status !== 'pending') {
    return {
      ok: false,
      status: 409,
      error: 'Only pending bookings can be approved.',
    };
  }

  const slotIds = Array.isArray(booking.SlotIds) ? booking.SlotIds : [];
  if (slotIds.length < 1 || slotIds.length > 2) {
    return { ok: false, status: 400, error: 'Invalid SlotIds on booking.' };
  }

  // Re-validate slot reservation ownership: every slot must have a lock belonging to this booking.
  for (const slotId of slotIds) {
    const lock = await getDocumentOrNull(databases, {
      dbId,
      collectionId: slotLocksCollectionId,
      documentId: String(slotId),
    });
    if (!lock)
      return {
        ok: false,
        status: 409,
        error: 'Reservation was lost. Please refresh.',
      };
    if (String(lock.BookingId || '') !== String(bookingId)) {
      return {
        ok: false,
        status: 409,
        error: 'Reservation was lost. Please refresh.',
      };
    }
    if (String(lock.StudentId || '') !== String(booking.StudentId || '')) {
      return {
        ok: false,
        status: 409,
        error: 'Reservation was lost. Please refresh.',
      };
    }
    if (String(lock.AlumniId || '') !== String(booking.AlumniId || '')) {
      return {
        ok: false,
        status: 409,
        error: 'Reservation was lost. Please refresh.',
      };
    }
  }

  // Mark booking confirmed and slots booked.
  const updated = await databases.updateDocument(
    dbId,
    bookingsCollectionId,
    bookingId,
    {
      Status: 'confirmed',
      CancelReason: null,
    }
  );

  await Promise.all(
    slotIds.map((slotId) =>
      databases.updateDocument(dbId, slotsCollectionId, slotId, {
        State: 'booked',
      })
    )
  );

  await Promise.all(
    slotIds.map((slotId) =>
      deleteDocumentQuiet(databases, {
        dbId,
        collectionId: slotLocksCollectionId,
        documentId: String(slotId),
      })
    )
  );

  return { ok: true, booking: updated };
}

/**
 * Alumni rejects a pending booking and frees pending slots back to open.
 */
async function rejectBooking(
  databases,
  {
    dbId,
    slotsCollectionId,
    slotLocksCollectionId,
    bookingsCollectionId,
    callerUserId,
    bookingId,
    cancelReason,
  }
) {
  if (typeof cancelReason !== 'string' || !cancelReason.trim()) {
    return {
      ok: false,
      status: 400,
      error: 'CancelReason is required when rejecting.',
    };
  }

  const booking = await databases.getDocument(
    dbId,
    bookingsCollectionId,
    bookingId
  );
  if (booking.AlumniId !== callerUserId) {
    return {
      ok: false,
      status: 403,
      error: 'Only the alumni can reject this booking.',
    };
  }
  if (booking.Status !== 'pending') {
    return {
      ok: false,
      status: 409,
      error: 'Only pending bookings can be rejected.',
    };
  }

  const updated = await databases.updateDocument(
    dbId,
    bookingsCollectionId,
    bookingId,
    {
      Status: 'rejected',
      CancelReason: cancelReason.trim().slice(0, 300),
    }
  );

  const slotIds = Array.isArray(booking.SlotIds) ? booking.SlotIds : [];
  await Promise.all(
    slotIds.map(async (slotId) => {
      try {
        const slot = await databases.getDocument(
          dbId,
          slotsCollectionId,
          slotId
        );
        if (slot.State === 'pending') {
          await databases.updateDocument(dbId, slotsCollectionId, slotId, {
            State: 'open',
          });
        }
      } catch {
        // ignore
      }
    })
  );

  await Promise.all(
    slotIds.map((slotId) =>
      deleteDocumentQuiet(databases, {
        dbId,
        collectionId: slotLocksCollectionId,
        documentId: String(slotId),
      })
    )
  );

  return { ok: true, booking: updated };
}

/**
 * Expire pending bookings that have reached the configured cutoff time.
 * Used by:
 * - expireMyPending: per-user cleanup (student+alumni views)
 * - expireAllPending: scheduled cleanup across the entire project
 */
async function expirePendingBookings(
  databases,
  {
    dbId,
    slotsCollectionId,
    slotLocksCollectionId,
    bookingsCollectionId,
    beforeIso,
    extraQueries = [],
    limit = 1000,
  }
) {
  const before = new Date(beforeIso);
  if (Number.isNaN(before.getTime())) {
    return { ok: false, status: 400, error: 'Invalid beforeIso.' };
  }

  const pageSize = 100;
  const max = Math.max(1, Math.min(Number(limit) || 1000, 5000));
  let cursor = null;

  let scanned = 0;
  let expired = 0;
  let slotUpdates = 0;
  let failures = 0;

  while (scanned < max) {
    const queries = [
      Query.equal('Status', 'pending'),
      // Expire as soon as the booking would start.
      Query.lessThanEqual('StartTime', before.toISOString()),
      Query.orderAsc('StartTime'),
      Query.limit(Math.min(pageSize, max - scanned)),
      ...extraQueries,
    ];
    if (cursor) queries.push(Query.cursorAfter(cursor));

    const page = await databases.listDocuments(
      dbId,
      bookingsCollectionId,
      queries
    );
    const docs = Array.isArray(page?.documents) ? page.documents : [];
    if (docs.length === 0) break;

    scanned += docs.length;
    cursor = docs[docs.length - 1]?.$id ?? null;

    await Promise.all(
      docs.map(async (booking) => {
        try {
          if (String(booking?.Status || '').toLowerCase() !== 'pending') return;

          const start = new Date(booking?.StartTime ?? '');
          if (Number.isNaN(start.getTime())) return;
          if (start.getTime() > before.getTime()) return;

          const updated = await databases.updateDocument(
            dbId,
            bookingsCollectionId,
            booking.$id,
            {
              Status: 'expired',
              CancelReason: null,
            }
          );

          expired += 1;

          const slotIds = Array.isArray(updated?.SlotIds)
            ? updated.SlotIds
            : Array.isArray(booking?.SlotIds)
              ? booking.SlotIds
              : [];
          await Promise.all(
            slotIds.map(async (slotId) => {
              try {
                const slot = await databases.getDocument(
                  dbId,
                  slotsCollectionId,
                  slotId
                );
                if (slot.State === 'pending') {
                  await databases.updateDocument(
                    dbId,
                    slotsCollectionId,
                    slotId,
                    { State: 'open' }
                  );
                  slotUpdates += 1;
                }
              } catch {
                // ignore
              }
            })
          );

          await Promise.all(
            slotIds.map((slotId) =>
              deleteDocumentQuiet(databases, {
                dbId,
                collectionId: slotLocksCollectionId,
                documentId: String(slotId),
              })
            )
          );
        } catch {
          failures += 1;
        }
      })
    );

    if (docs.length < pageSize) break;
  }

  return {
    ok: true,
    result: {
      beforeIso: before.toISOString(),
      scanned,
      expired,
      slotUpdates,
      failures,
    },
  };
}

/**
 * Appwrite Function entrypoint.
 *
 * Notes:
 * - Handles local/self-hosted endpoints when running in Docker (localhost rewrite).
 * - Supports both explicit actions (request/approve/reject/...) and scheduled expiry jobs.
 */
export default async function main({ req, res, log, error }) {
  try {
    let endpoint = (
      process.env.APPWRITE_FUNCTION_API_ENDPOINT ||
      process.env.APPWRITE_ENDPOINT ||
      ''
    ).trim();
    if (!endpoint) {
      return json(res, 500, {
        ok: false,
        error: 'Missing APPWRITE_FUNCTION_API_ENDPOINT',
      });
    }

    const dockerHostOverride = (
      process.env.APPWRITE_FUNCTION_DOCKER_HOST ||
      process.env.APPWRITE_DOCKER_HOST ||
      ''
    ).trim();
    const dockerGateway = isRunningInDocker() ? getDefaultGatewayIpv4() : null;
    const dockerHost =
      dockerHostOverride || dockerGateway || 'host.docker.internal';

    if (isRunningInDocker()) {
      try {
        const url = new URL(endpoint);
        if (url.hostname === 'localhost' || url.hostname === '127.0.0.1') {
          const originalEndpoint = endpoint;
          url.hostname = dockerHost;
          endpoint = url.toString();
          log(
            `[bookings_alumni] localhost endpoint detected; rewrote ${originalEndpoint} -> ${endpoint}`
          );
        }
      } catch {
        if (endpoint.includes('localhost') || endpoint.includes('127.0.0.1')) {
          const originalEndpoint = endpoint;
          endpoint = endpoint
            .replace('://localhost', `://${dockerHost}`)
            .replace('://127.0.0.1', `://${dockerHost}`)
            .replace(/^localhost/, dockerHost)
            .replace(/^127\\.0\\.0\\.1/, dockerHost);
          log(
            `[bookings_alumni] localhost endpoint detected; rewrote ${originalEndpoint} -> ${endpoint}`
          );
        }
      }
    }

    const projectId = (
      process.env.APPWRITE_FUNCTION_PROJECT_ID ||
      process.env.APPWRITE_PROJECT_ID ||
      ''
    ).trim();
    if (!projectId) {
      return json(res, 500, {
        ok: false,
        error: 'Missing APPWRITE_FUNCTION_PROJECT_ID',
      });
    }

    const client = new Client().setEndpoint(endpoint).setProject(projectId);

    // For self-hosted/local, allow self-signed certs.
    client.setSelfSigned(true);

    const apiKey = (
      process.env.APPWRITE_API_KEY ||
      process.env.APPWRITE_FUNCTION_API_KEY ||
      ''
    ).trim();
    if (!apiKey) {
      return json(res, 500, {
        ok: false,
        error:
          'Missing APPWRITE_API_KEY. This function requires a server API key to enforce booking rules and manage slot locks.',
      });
    }
    client.setKey(apiKey);

    const databases = new Databases(client);
    const users = new Users(client);
    const messaging = new Messaging(client);

    const dbId = process.env.APPWRITE_DATABASE_ID;
    const profilesCollectionId =
      process.env.PROFILES_COLLECTION_ID || 'profiles';
    const communitiesCollectionId =
      process.env.COMMUNITIES_COLLECTION_ID || 'communities';
    const membershipsCollectionId =
      process.env.MEMBERSHIPS_COLLECTION_ID || 'memberships';
    const slotsCollectionId =
      process.env.AVAILABILITY_SLOTS_COLLECTION_ID || 'availability_slots';
    const bookingsCollectionId =
      process.env.BOOKINGS_COLLECTION_ID || 'bookings';
    const slotLocksCollectionId =
      process.env.BOOKING_SLOT_LOCKS_COLLECTION_ID || 'booking_slot_locks';

    if (!dbId)
      return json(res, 500, {
        ok: false,
        error: 'Missing APPWRITE_DATABASE_ID',
      });

    const incomingRequestsUrl =
      (process.env.BOOKINGS_INCOMING_REQUESTS_URL || '').trim() ||
      '/bookings?tab=incoming';
    const allRequestsUrl =
      (process.env.BOOKINGS_ALL_REQUESTS_URL || '').trim() ||
      '/bookings?tab=all';

    const body = parseJsonBody(req);
    if (body === null)
      return json(res, 400, { ok: false, error: 'Invalid JSON body.' });

    const action = String(body.action || '');
    const callerUserId = getHeader(req, 'x-appwrite-user-id');
    const trigger = String(
      getHeader(req, 'x-appwrite-trigger') || ''
    ).toLowerCase();
    const scheduled = trigger === 'schedule';

    // Scheduled executions don't send custom bodies by default. Treat schedule trigger as the expiry job.
    const effectiveAction = action || (scheduled ? 'expireAllPending' : '');

    log(
      `[bookings_alumni] action=${effectiveAction} trigger=${trigger || '(unknown)'} user=${callerUserId || '(none)'}`
    );
    const requiresUserContext =
      effectiveAction !== 'expireMyPending' &&
      effectiveAction !== 'expireAllPending';
    if (requiresUserContext && !callerUserId)
      return json(res, 401, { ok: false, error: 'Missing user context.' });

    const callerProfile = callerUserId
      ? await getProfile(databases, {
        dbId,
        profilesCollectionId,
        userId: callerUserId,
      })
      : null;
    const callerIsAlumni = isAlumniProfile(callerProfile);

    if (effectiveAction === 'ensureSlots') {
      const alumniId = String(body.alumniId || '');
      if (!alumniId)
        return json(res, 400, { ok: false, error: 'Missing alumniId.' });
      const daysAhead =
        typeof body.daysAhead === 'number' ? body.daysAhead : 14;

      const alumniProfile = await getProfile(databases, {
        dbId,
        profilesCollectionId,
        userId: alumniId,
      });
      if (!alumniProfile)
        return json(res, 404, {
          ok: false,
          error: 'Alumni profile not found.',
        });
      if (!isAlumniProfile(alumniProfile)) {
        return json(res, 400, {
          ok: false,
          error: 'Target user is not an alumni.',
        });
      }

      const result = await ensureSlotsForAlumni(databases, {
        dbId,
        slotsCollectionId,
        alumniId,
        daysAhead,
      });
      return json(res, 200, { ok: true, result });
    }

    if (effectiveAction === 'request') {
      if (callerIsAlumni)
        return json(res, 403, {
          ok: false,
          error: 'Alumni accounts cannot request bookings.',
        });

      const alumniId = String(body.alumniId || '');
      const slotIds = body.slotIds;
      const message = body.message;

      const alumniProfile = await getProfile(databases, {
        dbId,
        profilesCollectionId,
        userId: alumniId,
      });
      if (!alumniProfile)
        return json(res, 404, {
          ok: false,
          error: 'Alumni profile not found.',
        });
      if (!isAlumniProfile(alumniProfile)) {
        return json(res, 400, {
          ok: false,
          error: 'Target user is not an alumni.',
        });
      }

      const [communityId] = await Promise.all([
        resolveSharedCommunityId(databases, {
          dbId,
          membershipsCollectionId,
          studentId: callerUserId,
          alumniId,
          preferredCommunityId: body?.communityId,
          log,
        }),
        ensureSlotsForAlumni(databases, {
          dbId,
          slotsCollectionId,
          alumniId,
          daysAhead: 14,
        }),
      ]);
      const result = await requestBooking(databases, {
        dbId,
        slotsCollectionId,
        slotLocksCollectionId,
        bookingsCollectionId,
        callerUserId,
        communityId,
        alumniId,
        slotIds,
        message,
      });
      if (!result.ok)
        return json(res, result.status, { ok: false, error: result.error });
      await notifyAfterBookingAction({
        kind: 'request',
        booking: result.booking,
        actorUserId: callerUserId,
        recipientUserId: alumniId,
        communityIdHint: body?.communityId,
        databases,
        users,
        messaging,
        dbId,
        profilesCollectionId,
        communitiesCollectionId,
        membershipsCollectionId,
        incomingRequestsUrl,
        allRequestsUrl,
        log,
      });
      return json(res, 200, { ok: true, booking: result.booking });
    }

    if (effectiveAction === 'cancel') {
      const bookingId = String(body.bookingId || '');
      const cancelReason = body.cancelReason;
      if (!bookingId)
        return json(res, 400, { ok: false, error: 'Missing bookingId.' });

      const result = await cancelBooking(databases, {
        dbId,
        slotsCollectionId,
        slotLocksCollectionId,
        bookingsCollectionId,
        callerUserId,
        bookingId,
        cancelReason,
      });
      if (!result.ok)
        return json(res, result.status, { ok: false, error: result.error });
      if (result.changed !== false) {
        await notifyAfterBookingAction({
          kind: 'student_cancel',
          booking: result.booking,
          actorUserId: callerUserId,
          recipientUserId: result?.booking?.AlumniId,
          communityIdHint: body?.communityId,
          databases,
          users,
          messaging,
          dbId,
          profilesCollectionId,
          communitiesCollectionId,
          membershipsCollectionId,
          incomingRequestsUrl,
          allRequestsUrl,
          log,
        });
      } else {
        log?.(
          `[bookings_alumni] email skipped kind=student_cancel booking=${String(
            result?.booking?.$id || bookingId
          )}: booking already cancelled (no-op)`
        );
      }
      return json(res, 200, { ok: true, booking: result.booking });
    }

    if (effectiveAction === 'approve') {
      if (!callerIsAlumni)
        return json(res, 403, { ok: false, error: 'Only alumni can approve.' });

      const locksReady = await assertCollectionExists(databases, {
        dbId,
        collectionId: slotLocksCollectionId,
      });
      if (!locksReady.ok)
        return json(res, locksReady.status, {
          ok: false,
          error: locksReady.error,
        });

      const bookingId = String(body.bookingId || '');
      if (!bookingId)
        return json(res, 400, { ok: false, error: 'Missing bookingId.' });

      const result = await approveBooking(databases, {
        dbId,
        slotsCollectionId,
        slotLocksCollectionId,
        bookingsCollectionId,
        callerUserId,
        bookingId,
      });
      if (!result.ok)
        return json(res, result.status, { ok: false, error: result.error });
      await notifyAfterBookingAction({
        kind: 'alumni_approve',
        booking: result.booking,
        actorUserId: callerUserId,
        recipientUserId: result?.booking?.StudentId,
        communityIdHint: body?.communityId,
        databases,
        users,
        messaging,
        dbId,
        profilesCollectionId,
        communitiesCollectionId,
        membershipsCollectionId,
        incomingRequestsUrl,
        allRequestsUrl,
        log,
      });
      return json(res, 200, { ok: true, booking: result.booking });
    }

    if (effectiveAction === 'reject') {
      if (!callerIsAlumni)
        return json(res, 403, { ok: false, error: 'Only alumni can reject.' });

      const locksReady = await assertCollectionExists(databases, {
        dbId,
        collectionId: slotLocksCollectionId,
      });
      if (!locksReady.ok)
        return json(res, locksReady.status, {
          ok: false,
          error: locksReady.error,
        });

      const bookingId = String(body.bookingId || '');
      const cancelReason = body.cancelReason;
      if (!bookingId)
        return json(res, 400, { ok: false, error: 'Missing bookingId.' });

      const result = await rejectBooking(databases, {
        dbId,
        slotsCollectionId,
        slotLocksCollectionId,
        bookingsCollectionId,
        callerUserId,
        bookingId,
        cancelReason,
      });
      if (!result.ok)
        return json(res, result.status, { ok: false, error: result.error });
      await notifyAfterBookingAction({
        kind: 'alumni_reject',
        booking: result.booking,
        actorUserId: callerUserId,
        recipientUserId: result?.booking?.StudentId,
        communityIdHint: body?.communityId,
        databases,
        users,
        messaging,
        dbId,
        profilesCollectionId,
        communitiesCollectionId,
        membershipsCollectionId,
        incomingRequestsUrl,
        allRequestsUrl,
        log,
      });
      return json(res, 200, { ok: true, booking: result.booking });
    }

    if (effectiveAction === 'cancelAsAlumni') {
      if (!callerIsAlumni)
        return json(res, 403, {
          ok: false,
          error: 'Only alumni can cancel as alumni.',
        });

      const locksReady = await assertCollectionExists(databases, {
        dbId,
        collectionId: slotLocksCollectionId,
      });
      if (!locksReady.ok)
        return json(res, locksReady.status, {
          ok: false,
          error: locksReady.error,
        });

      const bookingId = String(body.bookingId || '');
      const cancelReason = body.cancelReason;
      if (!bookingId)
        return json(res, 400, { ok: false, error: 'Missing bookingId.' });

      const result = await cancelBookingAsAlumni(databases, {
        dbId,
        slotsCollectionId,
        slotLocksCollectionId,
        bookingsCollectionId,
        callerUserId,
        bookingId,
        cancelReason,
      });
      if (!result.ok)
        return json(res, result.status, { ok: false, error: result.error });
      if (result.changed !== false) {
        await notifyAfterBookingAction({
          kind: 'alumni_cancel',
          booking: result.booking,
          actorUserId: callerUserId,
          recipientUserId: result?.booking?.StudentId,
          communityIdHint: body?.communityId,
          databases,
          users,
          messaging,
          dbId,
          profilesCollectionId,
          communitiesCollectionId,
          membershipsCollectionId,
          incomingRequestsUrl,
          allRequestsUrl,
          log,
        });
      } else {
        log?.(
          `[bookings_alumni] email skipped kind=alumni_cancel booking=${String(
            result?.booking?.$id || bookingId
          )}: booking already cancelled (no-op)`
        );
      }
      return json(res, 200, { ok: true, booking: result.booking });
    }

    if (effectiveAction === 'expireMyPending') {
      if (!callerUserId)
        return json(res, 401, { ok: false, error: 'Missing user context.' });
      log?.(
        '[bookings_alumni] note: expireMyPending does not send notification emails'
      );
      const beforeIso =
        typeof body.beforeIso === 'string' && body.beforeIso.trim()
          ? body.beforeIso.trim()
          : new Date().toISOString();
      const limit = typeof body.limit === 'number' ? body.limit : 1000;

      const [asStudent, asAlumni] = await Promise.all([
        expirePendingBookings(databases, {
          dbId,
          slotsCollectionId,
          slotLocksCollectionId,
          bookingsCollectionId,
          beforeIso,
          limit,
          extraQueries: [Query.equal('StudentId', callerUserId)],
        }),
        expirePendingBookings(databases, {
          dbId,
          slotsCollectionId,
          slotLocksCollectionId,
          bookingsCollectionId,
          beforeIso,
          limit,
          extraQueries: [Query.equal('AlumniId', callerUserId)],
        }),
      ]);

      if (!asStudent.ok && !asAlumni.ok) {
        return json(res, 500, {
          ok: false,
          error: 'Failed to expire pending bookings.',
        });
      }

      return json(res, 200, {
        ok: true,
        result: { asStudent: asStudent.result, asAlumni: asAlumni.result },
      });
    }

    if (effectiveAction === 'repairMyBookingTimes') {
      const limit = typeof body.limit === 'number' ? body.limit : 1000;
      const result = await repairLegacyBookingTimes(databases, {
        dbId,
        slotsCollectionId,
        bookingsCollectionId,
        callerUserId,
        callerIsAlumni,
        limit,
      });
      if (!result.ok) {
        return json(res, result.status, { ok: false, error: result.error });
      }
      return json(res, 200, result);
    }

    if (effectiveAction === 'expireAllPending') {
      // Allow scheduled executions without extra auth.
      if (!scheduled) {
        const secret = (process.env.BOOKINGS_CRON_SECRET || '').trim();
        if (!secret)
          return json(res, 500, {
            ok: false,
            error: 'Missing BOOKINGS_CRON_SECRET server config.',
          });
        if (String(body.secret || '').trim() !== secret)
          return json(res, 403, { ok: false, error: 'Invalid secret.' });
      }

      const beforeIso =
        typeof body.beforeIso === 'string' && body.beforeIso.trim()
          ? body.beforeIso.trim()
          : new Date().toISOString();
      const limit = typeof body.limit === 'number' ? body.limit : 5000;

      const result = await expirePendingBookings(databases, {
        dbId,
        slotsCollectionId,
        slotLocksCollectionId,
        bookingsCollectionId,
        beforeIso,
        limit,
      });
      if (!result.ok)
        return json(res, result.status, { ok: false, error: result.error });
      return json(res, 200, { ok: true, result: result.result });
    }

    return json(res, 400, { ok: false, error: 'Unknown action.' });
  } catch (err) {
    const message = String(err?.message || err);
    const code = typeof err?.code === 'number' ? err.code : undefined;
    const type = typeof err?.type === 'string' ? err.type : undefined;
    error(
      JSON.stringify(
        {
          message,
          code,
          type,
        },
        null,
        2
      )
    );
    return res.json({ ok: false, error: message, code, type }, 500);
  }
}

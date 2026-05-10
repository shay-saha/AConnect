import { Client, Databases, Messaging, Users } from 'node-appwrite';
import fs from 'node:fs';

const parseBody = (req) => {
  if (!req?.body) return {};
  if (typeof req.body === 'object') return req.body;
  if (typeof req.body !== 'string') return {};
  try {
    return JSON.parse(req.body);
  } catch {
    return {};
  }
};

const json = (res, status, payload) => res.json(payload, status);

const readHeader = (req, key) => {
  const direct = req?.headers?.[key];
  const lower = req?.headers?.[key.toLowerCase()];
  const value = direct ?? lower;
  if (Array.isArray(value)) return String(value[0] || '').trim();
  return String(value || '').trim();
};

const isRunningInDocker = () => {
  if (process.env.APPWRITE_FUNCTION_RUNTIME_NAME || process.env.APPWRITE_FUNCTION_RUNTIME_VERSION) {
    return true;
  }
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
};

const hexLittleEndianToIpv4 = (hex) => {
  if (typeof hex !== 'string' || !/^[0-9A-Fa-f]{8}$/.test(hex)) return null;
  const b1 = parseInt(hex.slice(6, 8), 16);
  const b2 = parseInt(hex.slice(4, 6), 16);
  const b3 = parseInt(hex.slice(2, 4), 16);
  const b4 = parseInt(hex.slice(0, 2), 16);
  return [b1, b2, b3, b4].join('.');
};

const getDefaultGatewayIpv4 = () => {
  try {
    const content = fs.readFileSync('/proc/net/route', 'utf8');
    const lines = content.split('\n').slice(1);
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
};

const normalizeEndpointForDocker = ({ endpoint, log }) => {
  let nextEndpoint = String(endpoint || '').trim();
  if (!nextEndpoint || !isRunningInDocker()) return nextEndpoint;

  const dockerHostOverride = (
    process.env.APPWRITE_FUNCTION_DOCKER_HOST ||
    process.env.APPWRITE_DOCKER_HOST ||
    ''
  ).trim();
  const dockerGateway = getDefaultGatewayIpv4();
  const dockerHost = dockerHostOverride || dockerGateway || 'host.docker.internal';

  try {
    const url = new URL(nextEndpoint);
    if (url.hostname === 'localhost' || url.hostname === '127.0.0.1') {
      const originalEndpoint = nextEndpoint;
      url.hostname = dockerHost;
      nextEndpoint = url.toString();
      log?.(`[report_reminder] localhost endpoint detected; rewrote ${originalEndpoint} -> ${nextEndpoint}`);
    }
  } catch {
    if (nextEndpoint.includes('localhost') || nextEndpoint.includes('127.0.0.1')) {
      const originalEndpoint = nextEndpoint;
      nextEndpoint = nextEndpoint
        .replace('://localhost', `://${dockerHost}`)
        .replace('://127.0.0.1', `://${dockerHost}`)
        .replace(/^localhost/, dockerHost)
        .replace(/^127\\.0\\.0\\.1/, dockerHost);
      log?.(`[report_reminder] localhost endpoint detected; rewrote ${originalEndpoint} -> ${nextEndpoint}`);
    }
  }

  return nextEndpoint;
};

const buildClient = ({ req, log }) => {
  const rawEndpoint = (
    process.env.APPWRITE_FUNCTION_API_ENDPOINT ||
    process.env.APPWRITE_ENDPOINT ||
    ''
  ).trim();
  const endpoint = normalizeEndpointForDocker({ endpoint: rawEndpoint, log });
  const projectId = (
    process.env.APPWRITE_FUNCTION_PROJECT_ID ||
    process.env.APPWRITE_PROJECT_ID ||
    ''
  ).trim();
  const apiKey = (
    process.env.APPWRITE_API_KEY ||
    process.env.APPWRITE_FUNCTION_API_KEY ||
    readHeader(req, 'x-appwrite-key') ||
    ''
  ).trim();

  if (!endpoint) {
    throw new Error('Missing APPWRITE_FUNCTION_API_ENDPOINT');
  }
  if (!projectId) {
    throw new Error('Missing APPWRITE_FUNCTION_PROJECT_ID');
  }
  if (!apiKey) {
    throw new Error('Missing APPWRITE_API_KEY');
  }

  const client = new Client()
    .setEndpoint(endpoint)
    .setProject(projectId)
    .setKey(apiKey);

  client.setSelfSigned(true);
  return client;
};

const getConfig = () => {
  const databaseId = (
    process.env.APPWRITE_DATABASE_ID ||
    process.env.DATABASE_ID ||
    ''
  ).trim();
  if (!databaseId) {
    throw new Error('Missing APPWRITE_DATABASE_ID');
  }

  return {
    databaseId,
    reportsCollectionId: (process.env.REPORTS_COLLECTION_ID || 'reports').trim(),
    communitiesCollectionId: (process.env.COMMUNITIES_COLLECTION_ID || 'communities').trim(),
    profilesCollectionId: (process.env.PROFILES_COLLECTION_ID || 'profiles').trim(),
    adminMonitorUrl: (
      process.env.REPORT_REMINDER_ADMIN_MONITOR_URL ||
      process.env.ADMIN_MONITOR_URL ||
      ''
    ).trim(),
    appIconUrl: (
      process.env.APP_ICON_URL ||
      ''
    ).trim(),
  };
};

const safeText = (value, fallback = 'n/a') => {
  const text = String(value || '').trim();
  return text || fallback;
};

const escapeHtml = (value) => {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
};

const buildMessageId = (reportId) => {
  const normalized = String(reportId || '')
    .replace(/[^A-Za-z0-9._-]/g, '')
    .slice(-28);
  return `rptrem_${normalized || Date.now().toString(36)}`;
};

const isConflictError = (err) => {
  const code = Number(err?.code);
  const message = String(err?.message || '').toLowerCase();
  return code === 409 || message.includes('already exists') || message.includes('conflict');
};

const resolveDisplayName = async ({ databases, users, config, userId, fallback }) => {
  const normalizedUserId = String(userId || '').trim();
  if (!normalizedUserId) {
    return fallback;
  }

  try {
    const profile = await databases.getDocument({
      databaseId: config.databaseId,
      collectionId: config.profilesCollectionId,
      documentId: normalizedUserId,
    });
    const profileDisplayName = safeText(profile?.displayName, '');
    if (profileDisplayName) {
      return profileDisplayName;
    }
  } catch {
    // fall through
  }

  try {
    const appwriteUser = await users.get({ userId: normalizedUserId });
    const userDisplayName = safeText(appwriteUser?.name || appwriteUser?.email, '');
    if (userDisplayName) {
      return userDisplayName;
    }
  } catch {
    // fall through
  }

  return fallback;
};

const buildEmailContent = ({
  report,
  community,
  adminDisplayName,
  reporterDisplayName,
  adminMonitorUrl,
  appIconUrl,
}) => {
  const communityName = safeText(community?.name, `Community ${safeText(report?.communityId)}`);
  const monitorUrl = safeText(adminMonitorUrl, '/admin/monitor');

  const diagnostics = [
    ['Community ID', safeText(report?.communityId)],
    ['Community Name', communityName],
    ['Report ID', safeText(report?.$id)],
    ['Created At', safeText(report?.$createdAt)],
    ['Message ID', safeText(report?.messageId)],
    ['Conversation ID', safeText(report?.conversationId)],
    ['Reporter ID', safeText(report?.reporterId)],
  ];

  const diagnosticsRows = diagnostics
    .map(
      ([label, value]) => `
        <tr>
          <td class="ac-label" style="padding:10px 0;border-top:1px solid #1d314d;width:160px;vertical-align:top;color:#7e8ea4;font-size:13px;">${escapeHtml(label)}</td>
          <td class="ac-value" style="padding:10px 0;border-top:1px solid #1d314d;color:#d6e8fb;font-size:13px;line-height:1.5;">${escapeHtml(value)}</td>
        </tr>`
    )
    .join('');

  const avatarHtml = appIconUrl
    ? `<div style="width:38px;height:38px;border-radius:999px;background:rgba(255,255,255,0.15);border:1px solid rgba(255,255,255,0.25);padding:2px;box-sizing:border-box;">
        <img src="${escapeHtml(appIconUrl)}" alt="AC" width="34" height="34" style="width:34px;height:34px;border-radius:999px;display:block;" />
      </div>`
    : `<div style="width:38px;height:38px;border-radius:999px;background:rgba(255,255,255,0.15);border:1px solid rgba(255,255,255,0.25);text-align:center;line-height:38px;font-size:15px;font-weight:700;color:#ffffff;">AC</div>`;

  return `<!doctype html>
<html xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office">
  <head>
    <meta charset="utf-8">
    <meta name="color-scheme" content="light dark">
    <meta name="supported-color-schemes" content="light dark">
    <!--[if gte mso 9]>
    <xml>
      <o:OfficeDocumentSettings>
        <o:AllowPNG/>
        <o:PixelsPerInch>96</o:PixelsPerInch>
      </o:OfficeDocumentSettings>
    </xml>
    <![endif]-->
    <style>
      @media (prefers-color-scheme: dark) {
        .ac-body { background-color: #000814 !important; }
        .ac-card { background-color: #071328 !important; }
        .ac-footer { background-color: #050c19 !important; }
        .ac-text { color: #e6eef8 !important; }
        .ac-label { color: #7e8ea4 !important; }
        .ac-value { color: #d6e8fb !important; }
        .ac-sub { color: #98a8bc !important; }
        .ac-note { color: #6c7b8f !important; }
        .ac-footer-text { color: #607287 !important; }
        .ac-brand { color: #ffffff !important; }
        .ac-brand-accent { color: #7ec4fa !important; }
        .ac-subtitle { color: #d6e8fb !important; }
        .ac-btn { background-color: #01294d !important; border-color: #2b5f8f !important; }
        .ac-btn-text { color: #d7ecff !important; }
      }
      [data-ogsb] .ac-body { background-color: #000814 !important; }
      [data-ogsb] .ac-card { background-color: #071328 !important; }
      [data-ogsb] .ac-footer { background-color: #050c19 !important; }
      [data-ogsb] .ac-btn { background-color: #01294d !important; }
      [data-ogsc] .ac-text { color: #e6eef8 !important; }
      [data-ogsc] .ac-label { color: #7e8ea4 !important; }
      [data-ogsc] .ac-value { color: #d6e8fb !important; }
      [data-ogsc] .ac-sub { color: #98a8bc !important; }
      [data-ogsc] .ac-note { color: #6c7b8f !important; }
      [data-ogsc] .ac-footer-text { color: #607287 !important; }
      [data-ogsc] .ac-brand { color: #ffffff !important; }
      [data-ogsc] .ac-brand-accent { color: #7ec4fa !important; }
      [data-ogsc] .ac-subtitle { color: #d6e8fb !important; }
      [data-ogsc] .ac-btn-text { color: #d7ecff !important; }
    </style>
  </head>
  <body style="margin:0;padding:0;background-color:#000814;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
    <table class="ac-body" role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#000814;background-image:radial-gradient(circle at 15% 10%, rgba(1,41,77,0.35), transparent 45%), radial-gradient(circle at 85% 85%, rgba(0,85,143,0.24), transparent 45%);padding:26px 14px;">
      <tr>
        <td align="center">
          <table class="ac-card" role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:640px;background-color:#071328;border:1px solid #1d314d;border-radius:18px;overflow:hidden;box-shadow:0 18px 60px rgba(0,0,0,0.45);">
            <tr>
              <td bgcolor="#01294d" style="background-color:#01294d;background-image:linear-gradient(115deg,#000814 0%,#01294d 50%,#00558f 100%);padding:0;">
                <!--[if gte mso 9]>
                <v:rect xmlns:v="urn:schemas-microsoft-com:vml" fill="true" stroke="false" style="width:640px;">
                  <v:fill type="gradient" color="#000814" color2="#00558f" angle="135" />
                  <v:textbox style="mso-fit-shape-to-text:true" inset="18px,24px,18px,24px">
                <![endif]-->
                <div style="padding:18px 24px;">
                  <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                    <tr>
                      <td style="width:48px;vertical-align:top;">
                        ${avatarHtml}
                      </td>
                      <td style="vertical-align:middle;">
                        <div class="ac-brand" style="font-size:20px;font-weight:700;color:#ffffff;letter-spacing:0.2px;">Alumni<span class="ac-brand-accent" style="color:#7ec4fa;">Connect</span></div>
                        <div class="ac-subtitle" style="margin-top:4px;font-size:12px;color:#d6e8fb;">Safety Supervision Notification</div>
                      </td>
                    </tr>
                  </table>
                </div>
                <!--[if gte mso 9]>
                  </v:textbox>
                </v:rect>
                <![endif]-->
              </td>
            </tr>
            <tr>
              <td style="padding:24px 24px 18px 24px;">
                <p class="ac-text" style="margin:0 0 14px 0;color:#e6eef8;font-size:16px;line-height:1.6;">
                  Hi ${escapeHtml(adminDisplayName)},
                </p>
                <p class="ac-text" style="margin:0 0 14px 0;color:#e6eef8;font-size:16px;line-height:1.6;">
                  A new report has been submitted by ${escapeHtml(reporterDisplayName)} and requires review. Please check the monitoring page in your admin portal for details.
                </p>

                <div class="ac-sub" style="margin-top:14px;margin-bottom:6px;font-weight:600;letter-spacing:0.2px;color:#98a8bc;font-size:11px;">Diagnostic information</div>
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">
                  ${diagnosticsRows}
                </table>
                <div class="ac-note" style="margin-top:8px;font-size:11px;color:#6c7b8f;">Contact support with these information if you encounter any trouble.</div>

                <p class="ac-text" style="margin:18px 0 0 0;color:#e6eef8;font-size:16px;line-height:1.6;">
                  Best regards,<br/>AlumniConnect Team
                </p>
                <div style="margin-top:18px;">
                  <a class="ac-btn-text" href="${escapeHtml(monitorUrl)}" style="display:inline-block;padding:10px 14px;border-radius:10px;background-color:#01294d;border:1px solid #2b5f8f;color:#d7ecff;font-size:13px;font-weight:600;text-decoration:none;">Open Monitoring Page</a>
                </div>
              </td>
            </tr>
            <tr>
              <td class="ac-footer" style="padding:12px 24px;background-color:#050c19;border-top:1px solid #18283f;">
                <div class="ac-footer-text" style="font-size:11px;color:#607287;">AlumniConnect • University of Glasgow Community Platform</div>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
};

const sendNotificationForReport = async ({
  report,
  config,
  databases,
  users,
  messaging,
  log,
}) => {
  const communityId = String(report?.communityId || '').trim();
  if (!communityId) {
    log(`[report_reminder] skip report ${safeText(report?.$id)}: missing communityId`);
    return { status: 'skipped' };
  }

  const community = await databases.getDocument({
    databaseId: config.databaseId,
    collectionId: config.communitiesCollectionId,
    documentId: communityId,
  });

  const adminUserId = String(community?.adminUserId || '').trim();
  if (!adminUserId) {
    log(`[report_reminder] skip report ${safeText(report?.$id)}: missing adminUserId in community ${communityId}`);
    return { status: 'skipped' };
  }

  const adminUser = await users.get({ userId: adminUserId });
  if (!adminUser?.email) {
    log(`[report_reminder] skip report ${safeText(report?.$id)}: admin ${adminUserId} has no email`);
    return { status: 'skipped' };
  }

  const [adminDisplayName, reporterDisplayName] = await Promise.all([
    resolveDisplayName({
      databases,
      users,
      config,
      userId: adminUserId,
      fallback: safeText(adminUser?.name || adminUser?.email, 'Admin'),
    }),
    resolveDisplayName({
      databases,
      users,
      config,
      userId: report?.reporterId,
      fallback: 'a community member',
    }),
  ]);

  const subject = '[AlumniConnect] New report submitted';
  const content = buildEmailContent({
    report,
    community,
    adminDisplayName,
    reporterDisplayName,
    adminMonitorUrl: config.adminMonitorUrl,
    appIconUrl: config.appIconUrl,
  });
  const messageId = buildMessageId(report?.$id);

  try {
    await messaging.createEmail({
      messageId,
      subject,
      content,
      topics: [],
      users: [adminUserId],
      targets: [],
      cc: [],
      bcc: [],
      attachments: [],
      draft: false,
      html: true,
    });
  } catch (err) {
    if (isConflictError(err)) {
      log(`[report_reminder] deduped report ${report.$id} via existing message ${messageId}`);
      return { status: 'sent' };
    }
    throw err;
  }

  log(`[report_reminder] sent new-report email for report ${report.$id} to admin ${adminUserId}`);
  return { status: 'sent' };
};

const resolveReportFromRequest = async ({ req, body, config, databases, log }) => {
  const payload = body && typeof body === 'object' ? body : {};
  const reportIdFromBody = String(payload.$id || payload.reportId || '').trim();
  const event = String(readHeader(req, 'x-appwrite-event') || '').toLowerCase();
  const isCreateEvent = event.includes('.create');

  if (isCreateEvent && payload.$id && payload.communityId) {
    return payload;
  }

  if (reportIdFromBody) {
    const report = await databases.getDocument({
      databaseId: config.databaseId,
      collectionId: config.reportsCollectionId,
      documentId: reportIdFromBody,
    });
    return report;
  }

  log('[report_reminder] skip: missing report payload and reportId');
  return null;
};

export default async function main({ req, res, log, error }) {
  const trigger = String(readHeader(req, 'x-appwrite-trigger') || '').toLowerCase();
  const event = String(readHeader(req, 'x-appwrite-event') || '');
  const body = parseBody(req);

  try {
    const config = getConfig();
    const client = buildClient({ req, log });
    const databases = new Databases(client);
    const users = new Users(client);
    const messaging = new Messaging(client);
    const report = await resolveReportFromRequest({ req, body, config, databases, log });
    if (!report) {
      return json(res, 200, { ok: true, trigger: trigger || 'manual', event, sent: 0, skipped: 1 });
    }

    try {
      const outcome = await sendNotificationForReport({
        report,
        config,
        databases,
        users,
        messaging,
        log,
      });
      return json(res, 200, {
        ok: true,
        trigger: trigger || 'manual',
        event,
        reportId: report.$id || null,
        sent: outcome.status === 'sent' ? 1 : 0,
        skipped: outcome.status === 'skipped' ? 1 : 0,
      });
    } catch (sendErr) {
      const message = sendErr?.message || String(sendErr);
      error?.(`[report_reminder] failed report ${safeText(report?.$id)}: ${message}`);
      return json(res, 500, {
        ok: false,
        trigger: trigger || 'manual',
        event,
        reportId: report?.$id || null,
        error: message,
      });
    }
  } catch (err) {
    const message = err?.message || String(err);
    error?.(`[report_reminder] fatal: ${message}`);
    return json(res, 500, { ok: false, error: message });
  }
}

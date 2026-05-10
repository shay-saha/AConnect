import { randomBytes } from "node:crypto";

const STATUS_APPROVED = "approved";
const STATUS_REJECTED = "rejected";
const PASSWORD_SPECIALS = "!@#$%^&*()-_=+";
const containsSensitiveInfrastructureText = (message) =>
  /appwrite|endpoint|project|database|collection|bucket|team|permission|scope|role|document/i.test(
    String(message || "")
  );

export const normalizeText = (value) => String(value || "").trim();

export const normalizeEmail = (value) => normalizeText(value).toLowerCase();

export const isNotFoundError = (error) => {
  const code = Number(error?.code);
  const message = String(error?.message || "").toLowerCase();
  return code === 404 || message.includes("not found");
};

export const isConflictError = (error) => {
  const code = Number(error?.code);
  const message = String(error?.message || "").toLowerCase();
  return code === 409 || message.includes("already exists") || message.includes("conflict");
};

export const escapeHtml = (value) =>
  String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

export const createCachedFactory = (factory) => {
  let cachedValue;
  let hasValue = false;

  return () => {
    if (!hasValue) {
      cachedValue = factory();
      hasValue = true;
    }
    return cachedValue;
  };
};

export const parseInput = (body) => {
  if (!body || typeof body !== "object") {
    throw new Error("Invalid request body");
  }

  const requestId = normalizeText(body.requestId);
  if (!requestId) {
    throw new Error("Request id is required");
  }

  const action = normalizeText(body.action).toLowerCase();
  if (![STATUS_APPROVED, STATUS_REJECTED].includes(action)) {
    throw new Error("Action must be approved or rejected");
  }

  return {
    requestId,
    action,
    reviewNote: normalizeText(body.reviewNote),
  };
};

export const buildApprovalEmailContent = ({
  applicantName,
  loginUrl,
  recoveryUrl,
  temporaryPassword,
  appIconUrl,
}) => {
  const safeName = escapeHtml(applicantName || "there");
  const safeLoginUrl = escapeHtml(loginUrl);
  const safeRecoveryUrl = escapeHtml(recoveryUrl);
  const safePassword = escapeHtml(temporaryPassword);
  const safeAppIconUrl = escapeHtml(appIconUrl);
  const avatarHtml = appIconUrl
    ? `<div style="width:38px;height:38px;border-radius:999px;background:rgba(255,255,255,0.15);border:1px solid rgba(255,255,255,0.25);padding:2px;box-sizing:border-box;">
        <img src="${safeAppIconUrl}" alt="AC" width="34" height="34" style="width:34px;height:34px;border-radius:999px;display:block;" />
      </div>`
    : `<div style="width:38px;height:38px;border-radius:999px;background:rgba(255,255,255,0.15);border:1px solid rgba(255,255,255,0.25);text-align:center;line-height:38px;font-size:15px;font-weight:700;color:#ffffff;">AC</div>`;

  return {
    subject: "Your AlumniConnect account is ready",
    text: `Hello ${applicantName || "there"},

Your AlumniConnect account has been approved and created.

Sign in: ${loginUrl}
Temporary password: ${temporaryPassword}

After you sign in, change your password right away. If you need a reset link, use: ${recoveryUrl}
`,
    html: `<!doctype html>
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
                        <div class="ac-subtitle" style="margin-top:4px;font-size:12px;color:#d6e8fb;">Manual signup approved</div>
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
                  Hi ${safeName},
                </p>
                <p class="ac-text" style="margin:0 0 14px 0;color:#e6eef8;font-size:16px;line-height:1.6;">
                  Your manual signup request was approved. Your AlumniConnect account is ready, and you can sign in with the temporary password below.
                </p>
                <div class="ac-sub" style="margin-top:14px;margin-bottom:6px;font-weight:600;letter-spacing:0.2px;color:#98a8bc;font-size:11px;">Temporary password</div>
                <div style="border-radius:14px;background:#0a1628;padding:16px;font-size:20px;font-weight:700;color:#ffffff;letter-spacing:0.08em;border:1px solid #1d314d;">
                  ${safePassword}
                </div>
                <p class="ac-text" style="margin:18px 0 0 0;color:#e6eef8;font-size:16px;line-height:1.6;">
                  Sign in here:
                </p>
                <p style="margin:8px 0 0 0;">
                  <a href="${safeLoginUrl}" style="color:#7ec4fa;text-decoration:none;word-break:break-all;">${safeLoginUrl}</a>
                </p>
                <table role="presentation" cellpadding="0" cellspacing="0" style="margin-top:18px;">
                  <tr>
                    <td class="ac-btn" style="border-radius:12px;background:#01294d;border:1px solid #2b5f8f;">
                      <a href="${safeRecoveryUrl}" class="ac-btn-text" style="display:inline-block;padding:12px 16px;color:#d7ecff;font-size:14px;font-weight:600;text-decoration:none;">Reset password instead</a>
                    </td>
                  </tr>
                </table>
                <div class="ac-note" style="margin-top:10px;font-size:11px;color:#6c7b8f;">After signing in, change or reset this password as soon as possible.</div>
              </td>
            </tr>
            <tr>
              <td class="ac-footer" style="padding:16px 24px;background:#050c19;border-top:1px solid #13253b;">
                <div class="ac-footer-text" style="font-size:12px;line-height:1.6;color:#607287;">
                  If you did not request AlumniConnect access, contact support.
                </div>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`,
  };
};

export const generateTemporaryPassword = () => {
  const lowercase = "abcdefghijkmnopqrstuvwxyz";
  const uppercase = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const digits = "23456789";
  const all = `${lowercase}${uppercase}${digits}${PASSWORD_SPECIALS}`;
  const required = [
    lowercase[randomBytes(1)[0] % lowercase.length],
    uppercase[randomBytes(1)[0] % uppercase.length],
    digits[randomBytes(1)[0] % digits.length],
    PASSWORD_SPECIALS[randomBytes(1)[0] % PASSWORD_SPECIALS.length],
  ];

  while (required.length < 14) {
    required.push(all[randomBytes(1)[0] % all.length]);
  }

  for (let index = required.length - 1; index > 0; index -= 1) {
    const swapIndex = randomBytes(1)[0] % (index + 1);
    [required[index], required[swapIndex]] = [required[swapIndex], required[index]];
  }

  return required.join("");
};

export const getSafeFunctionErrorMessage = (error, fallbackMessage) => {
  const fallback = normalizeText(fallbackMessage) || "Failed to review signup request.";
  const rawMessage = normalizeText(error?.message);
  const normalized = rawMessage.toLowerCase();
  const status = Number(error?.status || error?.code);

  if (!rawMessage) {
    return fallback;
  }

  if (error?.name === "HttpError") {
    return rawMessage;
  }

  if (status === 401) {
    return "Operator authentication is required.";
  }

  if (status === 403 || normalized.includes("not authorized") || normalized.includes("permission")) {
    return "You do not have permission to review signup requests.";
  }

  if (status === 404) {
    return "The requested signup review request could not be found.";
  }

  if (status === 409) {
    return "This request could not be completed because the data changed. Refresh and try again.";
  }

  if (normalized.includes("network") || containsSensitiveInfrastructureText(rawMessage)) {
    return fallback;
  }

  return fallback;
};

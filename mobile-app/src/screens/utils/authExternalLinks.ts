/**
 * Trim optional URL values loaded from environment variables.
 */
const normalizeUrl = (value?: string | null): string => String(value || "").trim();

/**
 * Resolve the manual-signup web URL from explicit or derived config.
 */
export const getManualSignupUrl = (): string => {
  const configured = normalizeUrl(process.env.EXPO_PUBLIC_MANUAL_SIGNUP_URL);
  if (configured) return configured;

  const starterBaseUrl = normalizeUrl(process.env.EXPO_PUBLIC_STARTER_PUBLIC_URL);
  if (starterBaseUrl) {
    return `${starterBaseUrl.replace(/\/+$/, "")}/manual-signup`;
  }

  return "";
};

/**
 * Resolve the password-recovery web URL from explicit or derived config.
 */
export const getPasswordRecoveryUrl = (): string => {
  const configured = normalizeUrl(process.env.EXPO_PUBLIC_PASSWORD_RECOVERY_URL);
  if (configured) return configured;

  const manualSignupUrl = getManualSignupUrl();
  if (!manualSignupUrl) return "";

  try {
    return new URL("/account/recover", manualSignupUrl).toString();
  } catch {
    return "";
  }
};

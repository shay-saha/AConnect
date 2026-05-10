const normalizeUrl = (value?: string): string => String(value || "").trim();

export const getManualSignupUrl = (): string => {
  const configured = normalizeUrl(process.env.NEXT_PUBLIC_MANUAL_SIGNUP_URL);
  return configured || "/manual-signup";
};

export const getPasswordRecoveryUrl = (): string => {
  const configured = normalizeUrl(process.env.NEXT_PUBLIC_PASSWORD_RECOVERY_URL);
  if (configured) return configured;

  const manualSignupUrl = getManualSignupUrl();
  try {
    return new URL("/account/recover", manualSignupUrl).toString();
  } catch {
    return "/account/recover";
  }
};

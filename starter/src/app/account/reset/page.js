"use client";

import { Suspense, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { account } from "@/lib/appwrite";
import { notify } from "@/lib/notify";
import {
  isStrongPassword,
  PASSWORD_REQUIREMENTS_MESSAGE,
} from "@/lib/manualSignup";
import { getPublicErrorMessage } from "@/lib/publicErrorMessage";

const MEMBER_LOGIN_URL = (() => {
  const baseUrl = String(process.env.NEXT_PUBLIC_MOBILE_WEB_BASE_URL || "").trim().replace(
    /\/+$/,
    ""
  );
  return baseUrl ? `${baseUrl}/login` : "https://alumniconnect-mobile-web.appwrite.network/login";
})();

/** Render the password visibility icon for the reset form fields. */
function EyeIcon({ visible }) {
  if (visible) {
    return (
      <svg
        aria-hidden="true"
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M10.58 10.58a2 2 0 102.83 2.83" />
        <path d="M16.68 16.67A10.94 10.94 0 0112 17.73c-7 0-11-5.73-11-5.73a21.76 21.76 0 015.17-5.94" />
        <path d="M19.73 14.27A21.93 21.93 0 0023 12s-4-5.73-11-5.73a10.94 10.94 0 00-4.68 1.06" />
        <path d="M1 1l22 22" />
      </svg>
    );
  }

  return (
    <svg
      aria-hidden="true"
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

/** Render a password input with a built-in visibility toggle button. */
function PasswordField({
  label,
  value,
  onChange,
  visible,
  onToggleVisible,
  describedBy,
  invalid,
  placeholder,
}) {
  return (
    <label className="grid gap-2 text-sm">
      <span className="font-medium text-slate-200">{label}</span>
      <div className="relative">
        <input
          value={value}
          onChange={(event) => onChange(event.target.value)}
          type={visible ? "text" : "password"}
          required
          aria-invalid={invalid}
          aria-describedby={describedBy}
          placeholder={placeholder}
          className="w-full rounded-xl border border-white/10 bg-[#0a1628] px-4 py-3 pr-12 text-white outline-none transition-colors focus:border-[#5eb3f8]"
        />
        <button
          type="button"
          onClick={onToggleVisible}
          aria-label={`${visible ? "Hide" : "Show"} ${label}`}
          aria-pressed={visible}
          className="absolute right-4 top-1/2 inline-flex -translate-y-1/2 items-center justify-center border-0 bg-transparent p-0 text-slate-400 transition-colors hover:text-white"
        >
          <EyeIcon visible={visible} />
        </button>
      </div>
    </label>
  );
}

/** Handle recovery-link validation and password reset submission. */
function ResetPasswordContent() {
  const searchParams = useSearchParams();
  const userId = useMemo(() => String(searchParams.get("userId") || "").trim(), [searchParams]);
  const secret = useMemo(() => String(searchParams.get("secret") || "").trim(), [searchParams]);
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [confirmPasswordVisible, setConfirmPasswordVisible] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  /** Validate the recovery details and submit the new password. */
  const handleSubmit = async (event) => {
    event.preventDefault();
    if (!userId || !secret) {
      setError("This recovery link is missing required details.");
      return;
    }
    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }
    if (!isStrongPassword(password)) {
      setError(PASSWORD_REQUIREMENTS_MESSAGE);
      return;
    }

    setSubmitting(true);
    setError("");
    try {
      await account.updateRecovery(userId, secret, password);
      setSuccess(true);
      notify.success("Password updated", {
        description: "You can now sign in with your new password.",
      });
    } catch (submitError) {
      const message = getPublicErrorMessage(
        submitError,
        "Failed to reset password. Please request a new link."
      );
      setError(message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="min-h-screen bg-[#000814] px-4 py-10 text-slate-200 sm:px-6">
      <div className="mx-auto max-w-xl">
        <Link href="/" className="text-sm text-[#5eb3f8] transition-colors hover:text-white">
          ← Back to home
        </Link>

        <section className="mt-6 rounded-3xl border border-white/10 bg-[#050C19]/90 p-6 shadow-2xl sm:p-10">
          <p className="text-xs font-semibold uppercase tracking-[0.24em] text-[#5eb3f8]">
            Set a new password
          </p>
          <h1 className="mt-3 text-3xl font-semibold text-white">Choose a new password</h1>
          <p className="mt-3 text-sm leading-7 text-slate-400 sm:text-base">
            Use a strong password, then return to the app or mobile web to sign in.
          </p>

          {success ? (
            <div
              role="status"
              className="mt-8 rounded-2xl border border-emerald-400/30 bg-emerald-500/10 p-5 text-sm leading-6 text-slate-200"
            >
              <p>Your password has been updated successfully.</p>
              <Link
                href={MEMBER_LOGIN_URL}
                className="mt-4 inline-flex rounded-xl border border-white/10 bg-white/5 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-white/10"
              >
                Go to sign in
              </Link>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="mt-8 grid gap-5">
              {error ? (
                <div
                  id="reset-error"
                  role="alert"
                  className="rounded-2xl border border-red-400/30 bg-red-500/10 px-4 py-3 text-sm text-red-100"
                >
                  {error}
                </div>
              ) : null}

              <PasswordField
                label="New Password"
                value={password}
                onChange={setPassword}
                visible={passwordVisible}
                onToggleVisible={() => setPasswordVisible((current) => !current)}
                invalid={Boolean(error)}
                describedBy={error ? "reset-error" : "reset-password-hint"}
                placeholder="••••••••"
              />

              <PasswordField
                label="Confirm Password"
                value={confirmPassword}
                onChange={setConfirmPassword}
                visible={confirmPasswordVisible}
                onToggleVisible={() => setConfirmPasswordVisible((current) => !current)}
                invalid={Boolean(error)}
                describedBy={error ? "reset-error" : undefined}
                placeholder="••••••••"
              />

              <p id="reset-password-hint" className="text-xs leading-5 text-slate-500">
                {PASSWORD_REQUIREMENTS_MESSAGE}
              </p>

              <button
                type="submit"
                disabled={submitting}
                className="rounded-xl bg-[#01294D] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#023e73] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {submitting ? "Updating..." : "Update password"}
              </button>
            </form>
          )}
        </section>
      </div>
    </main>
  );
}

/** Wrap the reset form in Suspense so search params can load on the client. */
export default function ResetPasswordPage() {
  return (
    <Suspense fallback={<main className="min-h-screen bg-[#000814]" />}>
      <ResetPasswordContent />
    </Suspense>
  );
}

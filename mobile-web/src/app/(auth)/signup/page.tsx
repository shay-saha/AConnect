"use client";

import { FormEvent, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AuthProvider, useAuth } from "@/lib/auth/AuthContext";
import { resolveAuthenticatedRoute } from "@/lib/navigation/memberTabs";
import {
  isAllowedUniversityEmail,
  isValidEmailFormat,
  sanitizeSignupPayload,
  validateSignupFields,
} from "@/app/(auth)/signupValidation";
import { getManualSignupUrl } from "@/app/(auth)/authExternalLinks";
import PasswordField from "@/components/auth/PasswordField";

const RESEND_COOLDOWN_SECONDS = 60;
const MANUAL_REVIEW_INTRO = "No longer have access to your institutional email?";
const MANUAL_REVIEW_ACTION = "Click here to apply for manual signup.";

function SignupContent() {
  const router = useRouter();
  const { signup, verifySignupOtp, loading, user, membership } = useAuth();
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [challenge, setChallenge] = useState<{
    userId: string;
    email: string;
    expire: string;
    phrase: string;
  } | null>(null);
  const [otp, setOtp] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [resendCooldownSeconds, setResendCooldownSeconds] = useState(0);
  const manualSignupUrl = getManualSignupUrl();
  const showManualReviewHelp =
    !challenge && Boolean(error) && isValidEmailFormat(email) && !isAllowedUniversityEmail(email);

  useEffect(() => {
    if (!loading && user) {
      router.replace(resolveAuthenticatedRoute(Boolean(membership)));
    }
  }, [loading, user, membership, router]);

  useEffect(() => {
    if (resendCooldownSeconds <= 0) {
      return undefined;
    }

    const timer = window.setTimeout(() => {
      setResendCooldownSeconds((current) => current - 1);
    }, 1000);

    return () => window.clearTimeout(timer);
  }, [resendCooldownSeconds]);

  const handleRequestOtp = async () => {
    if (challenge && resendCooldownSeconds > 0) {
      setError(`Please wait ${resendCooldownSeconds}s before requesting a new code.`);
      return;
    }

    const validationError = validateSignupFields({
      displayName,
      email,
      password,
      confirmPassword,
    });
    if (validationError) {
      setError(validationError);
      return;
    }

    const payload = sanitizeSignupPayload({ displayName, email, password });
    setSubmitting(true);
    setError("");

    try {
      const nextChallenge = await signup(
        payload.email,
        payload.password,
        payload.displayName
      );
      setChallenge(nextChallenge);
      setOtp("");
      setResendCooldownSeconds(RESEND_COOLDOWN_SECONDS);
    } catch (submitError) {
      const message =
        (submitError as { message?: string })?.message ||
        "Failed to send verification code. Please try again.";
      setError(message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifyOtp = async () => {
    if (!challenge) return;
    if (!otp.trim()) {
      setError("Enter the verification code sent to your email");
      return;
    }

    const payload = sanitizeSignupPayload({ displayName, email, password });
    setSubmitting(true);
    setError("");

    try {
      await verifySignupOtp({
        userId: challenge.userId,
        email: challenge.email,
        otp: otp.trim(),
        password: payload.password,
        displayName: payload.displayName,
      });
    } catch (submitError) {
      const message =
        (submitError as { message?: string })?.message ||
        "Failed to verify your email. Please try again.";
      setError(message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleChangeEmail = () => {
    setChallenge(null);
    setOtp("");
    setError("");
    setResendCooldownSeconds(0);
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (challenge) {
      await handleVerifyOtp();
      return;
    }
    await handleRequestOtp();
  };

  return (
    <main className="page">
      <section className="card">
        <h1>Create Account</h1>
        <p style={{ whiteSpace: "pre-line" }}>
          {challenge
            ? `Please enter the code we sent to\n${challenge.email}`
            : "Use your university email to sign up."}
        </p>
        <form onSubmit={handleSubmit} style={{ display: "grid", gap: 12 }}>
          {error ? (
            <p
              style={{
                margin: 0,
                color: "#fecaca",
                background: "rgba(239,68,68,0.1)",
                border: "1px solid rgba(239,68,68,0.35)",
                borderRadius: 8,
                padding: "8px 10px",
              }}
            >
              {error}
            </p>
          ) : null}
          {showManualReviewHelp ? (
            <p
              style={{
                margin: 0,
                color: "#dbeafe",
                background: "rgba(14,165,233,0.1)",
                border: "1px solid rgba(14,165,233,0.35)",
                borderRadius: 8,
                padding: "8px 10px",
              }}
            >
              {MANUAL_REVIEW_INTRO}{" "}
              <a
                href={manualSignupUrl}
                style={{
                  color: "#5eb3f8",
                  fontWeight: 700,
                  textDecoration: "underline",
                }}
              >
                {MANUAL_REVIEW_ACTION}
              </a>
            </p>
          ) : null}
          {challenge ? (
            <>
              {challenge.phrase ? (
                <p
                  style={{
                    margin: 0,
                    color: "#dbeafe",
                    background: "rgba(14,165,233,0.1)",
                    border: "1px solid rgba(14,165,233,0.35)",
                    borderRadius: 8,
                    padding: "8px 10px",
                  }}
                >
                  Email security phrase: {challenge.phrase}
                </p>
              ) : null}
              <label style={{ display: "grid", gap: 6 }}>
                <span>Verification Code</span>
                <input
                  value={otp}
                  onChange={(e) => setOtp(e.target.value)}
                  type="text"
                  inputMode="numeric"
                  placeholder="Enter the code from your email"
                  style={{
                    borderRadius: 8,
                    border: "1px solid rgba(255,255,255,0.2)",
                    background: "#0a1628",
                    color: "white",
                    padding: "10px 12px",
                  }}
                />
              </label>
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  gap: 12,
                  alignItems: "center",
                }}
              >
                <button
                  type="button"
                  onClick={() => void handleRequestOtp()}
                  disabled={submitting || resendCooldownSeconds > 0}
                  style={{
                    border: "none",
                    background: "transparent",
                    color: resendCooldownSeconds > 0 ? "#94a3b8" : "#5eb3f8",
                    cursor:
                      submitting || resendCooldownSeconds > 0 ? "not-allowed" : "pointer",
                    padding: 0,
                  }}
                >
                  {resendCooldownSeconds > 0
                    ? `Resend code in ${resendCooldownSeconds}s`
                    : "Resend code"}
                </button>
                <button
                  type="button"
                  onClick={handleChangeEmail}
                  disabled={submitting}
                  style={{
                    border: "none",
                    background: "transparent",
                    color: "#cbd5e1",
                    cursor: submitting ? "not-allowed" : "pointer",
                    padding: 0,
                  }}
                >
                  Use different email
                </button>
              </div>
            </>
          ) : (
            <>
              <label style={{ display: "grid", gap: 6 }}>
                <span>Display Name</span>
                <input
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  type="text"
                  placeholder="Your name"
                  style={{
                    borderRadius: 8,
                    border: "1px solid rgba(255,255,255,0.2)",
                    background: "#0a1628",
                    color: "white",
                    padding: "10px 12px",
                  }}
                />
              </label>
              <label style={{ display: "grid", gap: 6 }}>
                <span>Email</span>
                <input
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  type="email"
                  placeholder="you@university.edu"
                  style={{
                    borderRadius: 8,
                    border: "1px solid rgba(255,255,255,0.2)",
                    background: "#0a1628",
                    color: "white",
                    padding: "10px 12px",
                  }}
                />
              </label>
              {!showManualReviewHelp ? (
                <p style={{ margin: 0, color: "#94a3b8", fontSize: 12 }}>
                  {MANUAL_REVIEW_INTRO}{" "}
                  <a
                    href={manualSignupUrl}
                    style={{
                      color: "#5eb3f8",
                      fontWeight: 700,
                      textDecoration: "underline",
                    }}
                  >
                    {MANUAL_REVIEW_ACTION}
                  </a>
                </p>
              ) : null}
              <div style={{ display: "grid", gap: 6 }}>
                <PasswordField
                  id="signup-password"
                  label="Password"
                  describedBy="signup-password-hint"
                  value={password}
                  onChange={setPassword}
                  placeholder="At least 8 characters"
                  autoComplete="new-password"
                />
                <span id="signup-password-hint" style={{ color: "#94a3b8", fontSize: 12 }}>
                  Must include uppercase, lowercase, and a special character.
                </span>
              </div>
              <PasswordField
                id="signup-confirm-password"
                label="Confirm Password"
                value={confirmPassword}
                onChange={setConfirmPassword}
                placeholder="Repeat your password"
                autoComplete="new-password"
              />
            </>
          )}
          <button
            type="submit"
            disabled={submitting}
            style={{
              border: "none",
              borderRadius: 8,
              background: "#0ea5e9",
              color: "white",
              padding: "10px 12px",
              cursor: "pointer",
            }}
          >
            {submitting
              ? challenge
                ? "Verifying..."
                : "Sending..."
              : challenge
                ? "Verify Email"
                : "Send Verification Code"}
          </button>
        </form>
        <p style={{ marginTop: 14 }}>
          Already have an account?{" "}
          <a href="/login" style={{ color: "#5eb3f8" }}>
            Sign in
          </a>
        </p>
      </section>
    </main>
  );
}

export default function SignupPage() {
  return (
    <AuthProvider>
      <SignupContent />
    </AuthProvider>
  );
}

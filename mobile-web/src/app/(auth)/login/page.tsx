"use client";

import { FormEvent, Suspense, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { AuthProvider, useAuth } from "@/lib/auth/AuthContext";
import { resolveAuthenticatedRoute } from "@/lib/navigation/memberTabs";
import { getPasswordRecoveryUrl } from "@/app/(auth)/authExternalLinks";
import PasswordField from "@/components/auth/PasswordField";

const sanitizeRedirectPath = (raw: string): string => {
  const value = String(raw || "").trim();
  if (!value.startsWith("/")) return "";
  if (value.startsWith("//")) return "";
  return value;
};

function LoginContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { login, loading, user, membership } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const passwordRecoveryUrl = getPasswordRecoveryUrl();
  const redirectPath = useMemo(
    () => sanitizeRedirectPath(searchParams.get("redirect") || ""),
    [searchParams]
  );

  useEffect(() => {
    if (!loading && user) {
      router.replace(redirectPath || resolveAuthenticatedRoute(Boolean(membership)));
    }
  }, [loading, user, membership, redirectPath, router]);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const normalizedEmail = email.trim();
    const normalizedPassword = password.trim();

    if (!normalizedEmail || !normalizedPassword) {
      setError("Please fill in all fields");
      return;
    }

    setSubmitting(true);
    setError("");
    try {
      await login(normalizedEmail, normalizedPassword);
      router.replace(redirectPath || "/");
    } catch (submitError) {
      const message =
        (submitError as { message?: string })?.message ||
        "Failed to login. Please try again.";
      setError(message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="page">
      <section className="card">
        <h1>Sign In</h1>
        <p>Access your AlumniConnect account.</p>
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
          <PasswordField
            label="Password"
            value={password}
            onChange={setPassword}
            placeholder="••••••••"
            autoComplete="current-password"
          />
          <a
            href={passwordRecoveryUrl}
            style={{
              color: "#5eb3f8",
              fontSize: 14,
              textDecoration: "none",
            }}
          >
            Forgot password?
          </a>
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
            {submitting ? "Signing in..." : "Sign in"}
          </button>
        </form>
        <p style={{ marginTop: 14 }}>
          New here?{" "}
          <a href="/signup" style={{ color: "#5eb3f8" }}>
            Create account
          </a>
        </p>
      </section>
    </main>
  );
}

function LoginPageFallback() {
  return (
    <main className="page">
      <section className="card">
        <p>Loading...</p>
      </section>
    </main>
  );
}

export default function LoginPage() {
  return (
    <AuthProvider>
      <Suspense fallback={<LoginPageFallback />}>
        <LoginContent />
      </Suspense>
    </AuthProvider>
  );
}

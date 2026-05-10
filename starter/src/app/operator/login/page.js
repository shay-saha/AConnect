"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  NON_OPERATOR_BLOCK_MESSAGE,
  loginOperator,
  logoutOperator,
  checkOperator,
} from "@/lib/operatorAuth";
import { notify } from "@/lib/notify";
import { getPublicErrorMessage } from "@/lib/publicErrorMessage";

const isSessionAlreadyActiveError = (error) => {
  const message = String(error?.message || "").toLowerCase();
  return message.includes("session") && message.includes("active");
};

/**
 * Detect access-denied errors caused by signing in with an account
 * that does not belong to the operator team.
 */
const isNonOperatorError = (error) =>
  String(error?.message || "").toLowerCase().includes("operator team");

/**
 * Render the operator sign-in page and route authenticated operators
 * to the manual signup review queue.
 */
export default function OperatorLoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [configError, setConfigError] = useState("");
  const [formError, setFormError] = useState("");

  useEffect(() => {
    let cancelled = false;

    /**
     * Check whether the current session already belongs to an operator
     * and redirect immediately when access is already valid.
     */
    (async () => {
      const result = await checkOperator();
      if (cancelled) return;

      if (result.error && !result.isAuthenticated) {
        setConfigError(result.error);
      }

      if (result.isAuthenticated && result.isOperator) {
        router.replace("/operator/requests");
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [router]);

  /**
   * Clear the current Appwrite session before retrying login when
   * a stale or conflicting session is detected.
   */
  const clearCurrentSession = async () => {
    try {
      await logoutOperator();
    } catch (error) {
      console.warn("Failed to clear current session after operator check", error);
    }
  };

  /**
   * Submit the operator login form, recover from active-session conflicts,
   * and surface a user-friendly error when access cannot be granted.
   */
  const handleLogin = async (event) => {
    event.preventDefault();
    setLoading(true);
    setFormError("");

    try {
      await loginOperator(email.trim(), password);
      router.push("/operator/requests");
      return;
    } catch (error) {
      let effectiveError = error;

      if (isSessionAlreadyActiveError(error)) {
        try {
          const existingSession = await checkOperator();
          if (existingSession.isAuthenticated && existingSession.isOperator) {
            router.push("/operator/requests");
            return;
          }

          await clearCurrentSession();
          await loginOperator(email.trim(), password);
          router.push("/operator/requests");
          return;
        } catch (replaceError) {
          effectiveError = replaceError;
        }
      }

      const description = isNonOperatorError(effectiveError)
        ? NON_OPERATOR_BLOCK_MESSAGE
        : getPublicErrorMessage(
            effectiveError,
            "Invalid email or password. Please check your credentials and try again."
          );
      setFormError(description);
      notify.error("Login failed", {
        description,
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="min-h-screen bg-[#000814] px-4 py-10 text-slate-200 sm:px-6">
      <div className="mx-auto max-w-md">
        <Link href="/" className="text-sm text-[#5eb3f8] transition-colors hover:text-white">
          ← Back to home
        </Link>

        <section className="mt-6 rounded-3xl border border-white/10 bg-[#050C19]/90 p-6 shadow-2xl sm:p-10">
          <p className="text-xs font-semibold uppercase tracking-[0.24em] text-[#5eb3f8]">
            Operator Portal
          </p>
          <h1 className="mt-3 text-3xl font-semibold text-white">Review manual signups</h1>
          <p className="mt-3 text-sm leading-7 text-slate-400">
            Sign in with an Appwrite account that belongs to the operator team.
          </p>

          {configError ? (
            <div
              id="operator-login-config-error"
              role="alert"
              className="mt-6 rounded-2xl border border-red-400/30 bg-red-500/10 px-4 py-3 text-sm text-red-100"
            >
              {configError}
            </div>
          ) : null}

          <form onSubmit={handleLogin} className="mt-8 grid gap-5">
            {formError ? (
              <div
                id="operator-login-error"
                role="alert"
                className="rounded-2xl border border-red-400/30 bg-red-500/10 px-4 py-3 text-sm text-red-100"
              >
                {formError}
              </div>
            ) : null}

            <label className="grid gap-2 text-sm">
              <span className="font-medium text-slate-200">Email</span>
              <input
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                type="email"
                required
                aria-invalid={Boolean(formError)}
                aria-describedby={formError ? "operator-login-error" : undefined}
                placeholder="operator@example.com"
                className="rounded-xl border border-white/10 bg-[#0a1628] px-4 py-3 text-white outline-none transition-colors focus:border-[#5eb3f8]"
              />
            </label>

            <label className="grid gap-2 text-sm">
              <span className="font-medium text-slate-200">Password</span>
              <input
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                type="password"
                required
                aria-invalid={Boolean(formError)}
                aria-describedby={formError ? "operator-login-error" : undefined}
                placeholder="••••••••"
                className="rounded-xl border border-white/10 bg-[#0a1628] px-4 py-3 text-white outline-none transition-colors focus:border-[#5eb3f8]"
              />
            </label>

            <button
              type="submit"
              disabled={loading || Boolean(configError)}
              className="rounded-xl bg-[#01294D] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#023e73] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {loading ? "Signing in..." : "Sign in"}
            </button>
          </form>
        </section>
      </div>
    </main>
  );
}

"use client";

import { useState } from "react";
import Link from "next/link";
import { account } from "@/lib/appwrite";
import { notify } from "@/lib/notify";
import { getPublicErrorMessage } from "@/lib/publicErrorMessage";

/** Render the password recovery page and submit reset-link requests by email. */
export default function RecoverAccountPage() {
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");
  const [sentTo, setSentTo] = useState("");
  const [submitting, setSubmitting] = useState(false);

  /** Start the Appwrite recovery flow for the submitted email address. */
  const handleSubmit = async (event) => {
    event.preventDefault();
    const normalizedEmail = String(email || "").trim();
    if (!normalizedEmail) {
      setError("Please enter your email address.");
      return;
    }

    setSubmitting(true);
    setError("");
    try {
      const recoveryUrl = `${window.location.origin}/account/reset`;
      await account.createRecovery(normalizedEmail, recoveryUrl);
      setSentTo(normalizedEmail);
      notify.success("Recovery email sent", {
        description: "Check your inbox for the reset link.",
      });
    } catch (submitError) {
      const message = getPublicErrorMessage(
        submitError,
        "Failed to start password recovery. Please try again."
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
            Password Recovery
          </p>
          <h1 className="mt-3 text-3xl font-semibold text-white">Reset your password</h1>
          <p className="mt-3 text-sm leading-7 text-slate-400 sm:text-base">
            Enter the email address on your AlumniConnect account. We&apos;ll send you a
            reset link for a new password.
          </p>

          {sentTo ? (
            <div
              role="status"
              className="mt-8 rounded-2xl border border-emerald-400/30 bg-emerald-500/10 p-5 text-sm leading-6 text-slate-200"
            >
              We sent a password reset link to <span className="font-medium text-white">{sentTo}</span>.
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="mt-8 grid gap-5">
              {error ? (
                <div
                  id="recover-error"
                  role="alert"
                  className="rounded-2xl border border-red-400/30 bg-red-500/10 px-4 py-3 text-sm text-red-100"
                >
                  {error}
                </div>
              ) : null}

              <label className="grid gap-2 text-sm">
                <span className="font-medium text-slate-200">Email</span>
                <input
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  type="email"
                  required
                  aria-invalid={Boolean(error)}
                  aria-describedby={error ? "recover-error" : undefined}
                  placeholder="you@example.com"
                  className="rounded-xl border border-white/10 bg-[#0a1628] px-4 py-3 text-white outline-none transition-colors focus:border-[#5eb3f8]"
                />
              </label>

              <button
                type="submit"
                disabled={submitting}
                className="rounded-xl bg-[#01294D] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#023e73] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {submitting ? "Sending..." : "Send reset link"}
              </button>
            </form>
          )}
        </section>
      </div>
    </main>
  );
}

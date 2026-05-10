"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { notify } from "@/lib/notify";
import {
  MANUAL_SIGNUP_MAX_FILE_BYTES,
  formatFileSize,
  normalizeEmail,
  validateManualSignupDraft,
} from "@/lib/manualSignup";

/**
 * Render the fallback manual-signup flow for applicants who no longer
 * have access to an institutional email address.
 */
export default function ManualSignupPage() {
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [explanation, setExplanation] = useState("");
  const [file, setFile] = useState(null);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submittedEmail, setSubmittedEmail] = useState("");
  const inputRef = useRef(null);

  /**
   * Reset the form fields and clear the native file input after a
   * successful submission.
   */
  const clearForm = () => {
    setFullName("");
    setEmail("");
    setExplanation("");
    setFile(null);
    if (inputRef.current) {
      inputRef.current.value = "";
    }
  };

  /**
   * Store the selected evidence zip file and clear any previous error.
   */
  const handleFileChange = (event) => {
    const nextFile = event.target.files?.[0] || null;
    setFile(nextFile);
    setError("");
  };

  /**
   * Validate the draft, submit the manual signup request, and show
   * success or failure feedback to the applicant.
   */
  const handleSubmit = async (event) => {
    event.preventDefault();

    const validationError = validateManualSignupDraft({
      fullName,
      email,
      explanation,
      file,
    });
    if (validationError) {
      setError(validationError);
      return;
    }

    setSubmitting(true);
    setError("");
    try {
      const body = new FormData();
      body.append("fullName", fullName);
      body.append("email", email);
      body.append("explanation", explanation);
      body.append("file", file);

      const response = await fetch("/api/manual-signup", {
        method: "POST",
        body,
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || !payload?.ok) {
        throw new Error(payload?.error || "Failed to submit your request. Please try again.");
      }

      setSubmittedEmail(normalizeEmail(payload?.email || email));
      clearForm();
      notify.success("Application submitted", {
        description: "Your evidence has been queued for operator review.",
      });
    } catch (submitError) {
      const message =
        submitError instanceof Error && submitError.message
          ? submitError.message
          : "Failed to submit your request. Please try again.";
      setError(message);
      notify.error("Submission failed", { description: message });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="min-h-screen bg-[#000814] px-4 py-10 text-slate-200 sm:px-6">
      <div className="mx-auto max-w-3xl">
        <Link href="/" className="text-sm text-[#5eb3f8] transition-colors hover:text-white">
          ← Back to home
        </Link>

        <section className="mt-6 rounded-3xl border border-white/10 bg-[#050C19]/90 p-6 shadow-2xl sm:p-10">
          <div className="max-w-2xl space-y-4">
            <p className="text-xs font-semibold uppercase tracking-[0.24em] text-[#5eb3f8]">
              Manual Signup Request
            </p>
            <h1 className="text-3xl font-semibold text-white sm:text-4xl">
              Apply without an institutional email
            </h1>
            <p className="text-sm leading-7 text-slate-400 sm:text-base">
              If you no longer have access to your institution email, send us a short
              explanation and one zip file with proof. An operator will review it and
              create your account manually if approved.
            </p>
          </div>

          {submittedEmail ? (
            <div
              role="status"
              className="mt-8 rounded-2xl border border-emerald-400/30 bg-emerald-500/10 p-5"
            >
              <h2 className="text-lg font-semibold text-white">Application received</h2>
              <p className="mt-2 text-sm leading-6 text-slate-300">
                We saved your request for <span className="font-medium text-white">{submittedEmail}</span>.
                If approved, the operator team will create your account and email next steps.
              </p>
              <button
                type="button"
                onClick={() => setSubmittedEmail("")}
                className="mt-4 rounded-xl border border-white/10 bg-white/5 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-white/10"
              >
                Submit another request
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="mt-8 grid gap-5">
              {error ? (
                <div
                  id="manual-signup-error"
                  role="alert"
                  className="rounded-2xl border border-red-400/30 bg-red-500/10 px-4 py-3 text-sm text-red-100"
                >
                  {error}
                </div>
              ) : null}

              <label className="grid gap-2 text-sm">
                <span className="font-medium text-slate-200">Full Name</span>
                <input
                  value={fullName}
                  onChange={(event) => setFullName(event.target.value)}
                  type="text"
                  required
                  aria-invalid={Boolean(error)}
                  aria-describedby={error ? "manual-signup-error" : undefined}
                  placeholder="Your full name"
                  className="rounded-xl border border-white/10 bg-[#0a1628] px-4 py-3 text-white outline-none transition-colors focus:border-[#5eb3f8]"
                />
              </label>

              <label className="grid gap-2 text-sm">
                <span className="font-medium text-slate-200">Personal Email</span>
                <input
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  type="email"
                  required
                  aria-invalid={Boolean(error)}
                  aria-describedby={error ? "manual-signup-error" : undefined}
                  placeholder="you@example.com"
                  className="rounded-xl border border-white/10 bg-[#0a1628] px-4 py-3 text-white outline-none transition-colors focus:border-[#5eb3f8]"
                />
                <p className="text-xs leading-5 text-slate-500">
                  You can submit one request per personal email every 7 days.
                </p>
              </label>

              <label className="grid gap-2 text-sm">
                <span className="font-medium text-slate-200">Why should we approve this signup?</span>
                <textarea
                  value={explanation}
                  onChange={(event) => setExplanation(event.target.value)}
                  rows={5}
                  required
                  aria-invalid={Boolean(error)}
                  aria-describedby={error ? "manual-signup-error" : undefined}
                  placeholder="Explain your alumni relationship and what evidence is attached."
                  className="rounded-xl border border-white/10 bg-[#0a1628] px-4 py-3 text-white outline-none transition-colors focus:border-[#5eb3f8]"
                />
              </label>

              <label className="grid gap-2 text-sm">
                <span className="font-medium text-slate-200">Evidence Zip</span>
                <input
                  ref={inputRef}
                  onChange={handleFileChange}
                  type="file"
                  required
                  aria-invalid={Boolean(error)}
                  aria-describedby={error ? "manual-signup-error manual-signup-file-hint" : "manual-signup-file-hint"}
                  accept=".zip,application/zip,application/x-zip-compressed"
                  className="rounded-xl border border-dashed border-white/15 bg-[#0a1628] px-4 py-3 text-sm text-slate-300 file:mr-4 file:rounded-lg file:border-0 file:bg-[#01294D] file:px-4 file:py-2 file:text-sm file:font-medium file:text-white hover:file:bg-[#023e73]"
                />
                <p id="manual-signup-file-hint" className="text-xs leading-5 text-slate-500">
                  Upload exactly one `.zip` file. Maximum size:{" "}
                  {formatFileSize(MANUAL_SIGNUP_MAX_FILE_BYTES)}.
                </p>
              </label>

              <button
                type="submit"
                disabled={submitting}
                className="rounded-xl bg-[#01294D] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#023e73] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {submitting ? "Submitting..." : "Submit for review"}
              </button>
            </form>
          )}
        </section>
      </div>
    </main>
  );
}

"use client";

import Link from "next/link";
import { useState } from "react";
import { databases } from "@/lib/appwrite";
import { useAuth } from "@/lib/auth/AuthContext";
import { DATABASE_ID, PROFILES_COLLECTION_ID } from "@/lib/collections";

const isUnknownAttributeError = (error: unknown, attribute: string): boolean => {
  const message = String((error as { message?: string })?.message || "");
  return (
    message.includes(`Unknown attribute: "${attribute}"`) ||
    message.includes(`Unknown attribute: '${attribute}'`)
  );
};

export default function SettingsPage() {
  const { user, profile, refreshProfile } = useAuth();
  const [resetting, setResetting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const hasCompletedOnboarding =
    profile?.onboardingStatus === "done" ||
    profile?.onboardingStatus === "needs_update";

  const handleResetOnboarding = async () => {
    if (!user?.$id || resetting) return;
    const message = hasCompletedOnboarding
      ? "This will reset your onboarding status and show the questionnaire again. Continue?"
      : "This will open the onboarding questionnaire. Continue?";
    const confirmed = window.confirm(message);
    if (!confirmed) return;

    setResetting(true);
    setFeedback(null);
    setError(null);
    try {
      const resetPayload: Record<string, unknown> = {
        onboardingStatus: "not_answered",
        onboardingVersion: 0,
        onboardingAnswers: null,
        memberType: null,
        tags: [],
      };

      try {
        await databases.updateDocument(
          DATABASE_ID,
          PROFILES_COLLECTION_ID,
          user.$id,
          resetPayload
        );
      } catch (updateError) {
        if (!isUnknownAttributeError(updateError, "onboardingAnswers")) {
          throw updateError;
        }

        const { onboardingAnswers: _omittedAnswers, ...withoutAnswers } = resetPayload;

        try {
          await databases.updateDocument(
            DATABASE_ID,
            PROFILES_COLLECTION_ID,
            user.$id,
            withoutAnswers
          );
        } catch (fallbackError) {
          if (!isUnknownAttributeError(fallbackError, "onboardingVersion")) {
            throw fallbackError;
          }

          const {
            onboardingVersion: _omittedVersion,
            ...withoutAnswersOrVersion
          } = withoutAnswers;

          await databases.updateDocument(
            DATABASE_ID,
            PROFILES_COLLECTION_ID,
            user.$id,
            withoutAnswersOrVersion
          );
        }
      }

      await refreshProfile();
      setFeedback(
        hasCompletedOnboarding
          ? "Onboarding reset. The questionnaire will show again."
          : "Onboarding started. The questionnaire will show now."
      );
    } catch (resetError) {
      const message =
        (resetError as { message?: string })?.message || "Failed to reset onboarding.";
      setError(message);
    } finally {
      setResetting(false);
    }
  };

  return (
    <main className="page" style={{ alignItems: "stretch", padding: "8px 10px 12px" }}>
      <section
        style={{
          width: "min(900px, 100%)",
          margin: "0 auto",
          display: "grid",
          gap: 10,
        }}
      >
        <header
          style={{
            display: "flex",
            alignItems: "center",
            gap: 12,
            paddingBottom: 8,
            borderBottom: "1px solid rgba(255,255,255,0.1)",
          }}
        >
          <Link href="/feed" style={backLinkStyle}>
            ← Back
          </Link>
          <h1 style={{ margin: 0, fontSize: 24 }}>Settings</h1>
        </header>

        {error ? (
          <p style={errorStyle}>{error}</p>
        ) : feedback ? (
          <p style={successStyle}>{feedback}</p>
        ) : null}

        <section style={cardStyle}>
          <h2 style={sectionTitleStyle}>Storage</h2>
          <p style={sectionBodyStyle}>
            Manage downloaded chat media, cache, and auto-download settings.
          </p>
          <button type="button" style={sectionButtonStyle} disabled>
            Open Storage (Coming soon on web)
          </button>
        </section>

        <section style={cardStyle}>
          <h2 style={sectionTitleStyle}>About Us</h2>
          <p style={sectionBodyStyle}>
            AlumniConnect helps alumni stay connected through shuffle groups, community updates,
            and direct messaging with friends.
          </p>
          <ul style={{ margin: "8px 0 0 18px", padding: 0, color: "#cbd5e1", display: "grid", gap: 6 }}>
            <li>Meet fellow alumni through random shuffle groups.</li>
            <li>Stay updated with community announcements.</li>
            <li>Chat with your group and build lasting friendships.</li>
            <li>Direct message friends and expand your network.</li>
          </ul>
        </section>

        <section style={cardStyle}>
          <h2 style={sectionTitleStyle}>Legal</h2>
          <div style={{ display: "grid" }}>
            <button type="button" style={legalButtonStyle} onClick={() => window.alert("Coming soon")}>
              Terms of Service
            </button>
            <button type="button" style={legalButtonStyle} onClick={() => window.alert("Coming soon")}>
              Privacy Policy
            </button>
            <button type="button" style={legalButtonStyle} onClick={() => window.alert("Coming soon")}>
              Open Source Licenses
            </button>
          </div>
        </section>

        <section
          style={{
            ...cardStyle,
            borderColor: "rgba(249,115,22,0.35)",
          }}
        >
          <h2 style={{ ...sectionTitleStyle, color: "#fdba74" }}>Developer Tools</h2>
          <p style={sectionBodyStyle}>These options are for testing purposes.</p>
          <button
            type="button"
            style={{
              ...sectionButtonStyle,
              background: "rgba(249,115,22,0.18)",
              color: "#fdba74",
              border: "1px solid rgba(249,115,22,0.4)",
            }}
            onClick={() => void handleResetOnboarding()}
            disabled={resetting}
          >
            {resetting
              ? (hasCompletedOnboarding ? "Resetting..." : "Starting...")
              : (hasCompletedOnboarding ? "Reset Onboarding Status" : "Start Onboarding")}
          </button>
        </section>
      </section>
    </main>
  );
}

const cardStyle: React.CSSProperties = {
  background: "#050C19",
  border: "1px solid rgba(255,255,255,0.1)",
  borderRadius: 16,
  padding: 14,
};

const sectionTitleStyle: React.CSSProperties = {
  margin: "0 0 8px 0",
  color: "white",
  fontSize: 18,
};

const sectionBodyStyle: React.CSSProperties = {
  margin: 0,
  color: "#94a3b8",
  fontSize: 15,
  lineHeight: 1.5,
};

const sectionButtonStyle: React.CSSProperties = {
  marginTop: 12,
  border: "1px solid rgba(94,179,248,0.35)",
  borderRadius: 10,
  background: "#01294D",
  color: "#5eb3f8",
  padding: "10px 12px",
  fontWeight: 600,
};

const backLinkStyle: React.CSSProperties = {
  color: "#5eb3f8",
  textDecoration: "none",
  border: "1px solid rgba(94,179,248,0.35)",
  borderRadius: 8,
  padding: "6px 10px",
  fontSize: 14,
};

const legalButtonStyle: React.CSSProperties = {
  textAlign: "left",
  background: "transparent",
  color: "#cbd5e1",
  border: "none",
  borderBottom: "1px solid rgba(255,255,255,0.08)",
  padding: "10px 0",
  cursor: "pointer",
  fontSize: 14,
};

const errorStyle: React.CSSProperties = {
  margin: 0,
  color: "#fecaca",
  background: "rgba(239,68,68,0.1)",
  border: "1px solid rgba(239,68,68,0.35)",
  borderRadius: 10,
  padding: "8px 10px",
};

const successStyle: React.CSSProperties = {
  margin: 0,
  color: "#bbf7d0",
  background: "rgba(34,197,94,0.1)",
  border: "1px solid rgba(34,197,94,0.35)",
  borderRadius: 10,
  padding: "8px 10px",
};

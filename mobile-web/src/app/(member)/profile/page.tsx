"use client";

import Link from "next/link";
import { Suspense, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useAuth } from "@/lib/auth/AuthContext";
import { databases } from "@/lib/appwrite";
import { DATABASE_ID, PROFILES_COLLECTION_ID } from "@/lib/collections";
import { normalizeMemberType } from "@/lib/memberType";
import { parseProfileTags } from "@/lib/profileTags";

type ProfileDoc = {
  $id: string;
  displayName?: string;
  avatarUrl?: string | null;
  bio?: string;
  status?: string;
  tags?: unknown;
  memberType?: unknown;
};

const toStringTags = (value: unknown): string[] | null => {
  if (!Array.isArray(value)) return null;
  return value.map((item) => String(item));
};

function ProfilePageContent() {
  const searchParams = useSearchParams();
  const { profile, user } = useAuth();
  const [remoteProfile, setRemoteProfile] = useState<ProfileDoc | null>(null);
  const [loadingRemote, setLoadingRemote] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const requestedUserId = searchParams.get("userId")?.trim() || "";
  const targetUserId = requestedUserId || user?.$id || "";
  const from = searchParams.get("from")?.trim() || "";
  const isSelf = Boolean(user?.$id && targetUserId && user.$id === targetUserId);

  useEffect(() => {
    if (!targetUserId || isSelf) {
      setRemoteProfile(null);
      setLoadingRemote(false);
      setError(null);
      return;
    }

    let cancelled = false;
    const run = async () => {
      setLoadingRemote(true);
      setError(null);
      try {
        const doc = (await databases.getDocument(
          DATABASE_ID,
          PROFILES_COLLECTION_ID,
          targetUserId
        )) as unknown as ProfileDoc;
        if (!cancelled) {
          setRemoteProfile(doc);
        }
      } catch (fetchError) {
        if (!cancelled) {
          const message =
            (fetchError as { message?: string })?.message || "Failed to load profile.";
          setError(message);
          setRemoteProfile(null);
        }
      } finally {
        if (!cancelled) {
          setLoadingRemote(false);
        }
      }
    };

    void run();
    return () => {
      cancelled = true;
    };
  }, [isSelf, targetUserId]);

  const activeProfile = useMemo<ProfileDoc | null>(() => {
    if (isSelf) {
      return (profile as unknown as ProfileDoc | null) || null;
    }
    return remoteProfile;
  }, [isSelf, profile, remoteProfile]);

  const { interests, hasAlumniBadge } = parseProfileTags(
    toStringTags(activeProfile?.tags),
    normalizeMemberType(activeProfile?.memberType)
  );
  const displayName = activeProfile?.displayName || (isSelf ? user?.name || "Member" : "Member");
  const avatarUrl = activeProfile?.avatarUrl || null;
  const returnHref = from === "groups" ? "/groups" : "/feed";

  return (
    <main className="page" style={{ alignItems: "flex-start" }}>
      <section className="card" style={{ width: "min(760px, 100%)", margin: "0 auto" }}>
        <header
          style={{
            display: "flex",
            alignItems: "center",
            marginBottom: 12,
            gap: 10,
          }}
        >
          <div>
            <h1 style={{ marginBottom: 6 }}>{isSelf ? "My Profile" : "Profile Viewer"}</h1>
            <p style={{ margin: 0, color: "#94a3b8", fontSize: 13 }}>
              {isSelf ? "Your member profile details" : "Member profile details"}
            </p>
          </div>
        </header>

        {loadingRemote ? (
          <p style={{ color: "#94a3b8" }}>Loading profile...</p>
        ) : error ? (
          <p
            style={{
              margin: "0 0 12px 0",
              color: "#fecaca",
              background: "rgba(239,68,68,0.1)",
              border: "1px solid rgba(239,68,68,0.35)",
              borderRadius: 10,
              padding: "8px 10px",
            }}
          >
            {error}
          </p>
        ) : (
          <>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 14,
                marginBottom: 16,
              }}
            >
              {avatarUrl ? (
                <img
                  src={avatarUrl}
                  alt={`${displayName} avatar`}
                  style={{
                    width: 72,
                    height: 72,
                    borderRadius: 999,
                    objectFit: "cover",
                    border: "1px solid rgba(255,255,255,0.2)",
                  }}
                />
              ) : (
                <div
                  style={{
                    width: 72,
                    height: 72,
                    borderRadius: 999,
                    display: "grid",
                    placeItems: "center",
                    background: "#01294D",
                    color: "#5eb3f8",
                    fontWeight: 700,
                    fontSize: 28,
                    border: "1px solid rgba(94,179,248,0.3)",
                  }}
                >
                  {displayName.charAt(0).toUpperCase()}
                </div>
              )}

              <div>
                <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <h2 style={{ margin: "0 0 4px 0", color: "white" }}>{displayName}</h2>
                  {hasAlumniBadge ? (
                    <span style={alumniBadgeStyle}>🎓 Alumni</span>
                  ) : null}
                </div>
                {activeProfile?.status ? (
                  <p style={{ margin: 0, color: "#94a3b8", fontSize: 13 }}>{activeProfile.status}</p>
                ) : null}
              </div>
            </div>

            <div
              style={{
                background: "#0a1628",
                border: "1px solid rgba(255,255,255,0.1)",
                borderRadius: 12,
                padding: 12,
                marginBottom: 12,
              }}
            >
              <p style={{ marginTop: 0, marginBottom: 8, color: "#94a3b8" }}>Bio</p>
              <p style={{ margin: 0, color: "white" }}>{activeProfile?.bio || "No bio provided."}</p>
            </div>

            <div
              style={{
                background: "#0a1628",
                border: "1px solid rgba(255,255,255,0.1)",
                borderRadius: 12,
                padding: 12,
                marginBottom: 12,
              }}
            >
              <p style={{ marginTop: 0, marginBottom: 8, color: "#94a3b8" }}>Interests</p>
              {interests.length > 0 ? (
                <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                  {interests.map((tag) => (
                    <span
                      key={tag}
                      style={{
                        background: "#01294D",
                        border: "1px solid rgba(94,179,248,0.4)",
                        color: "#5eb3f8",
                        borderRadius: 999,
                        padding: "4px 10px",
                        fontSize: 12,
                      }}
                    >
                      {tag}
                    </span>
                  ))}
                </div>
              ) : (
                <p style={{ margin: 0, color: "#94a3b8" }}>No interests added yet.</p>
              )}
            </div>
          </>
        )}

        <div style={{ display: "flex", gap: 10 }}>
          <Link href={returnHref} style={secondaryLinkButton}>
            {from === "groups" ? "Back to My Group" : "Back to Feed"}
          </Link>
        </div>
      </section>
    </main>
  );
}

function ProfilePageFallback() {
  return (
    <main className="page">
      <section className="card">
        <p>Loading profile...</p>
      </section>
    </main>
  );
}

export default function ProfilePage() {
  return (
    <Suspense fallback={<ProfilePageFallback />}>
      <ProfilePageContent />
    </Suspense>
  );
}

const secondaryLinkButton: React.CSSProperties = {
  textDecoration: "none",
  borderRadius: 8,
  padding: "9px 12px",
  color: "white",
  border: "1px solid rgba(255,255,255,0.2)",
  background: "transparent",
};

const alumniBadgeStyle: React.CSSProperties = {
  marginTop: -3,
  borderRadius: 999,
  border: "1px solid rgba(251,191,36,0.35)",
  background: "rgba(245,158,11,0.12)",
  color: "#fde68a",
  fontSize: 12,
  fontWeight: 700,
  padding: "3px 8px",
  lineHeight: 1.1,
};

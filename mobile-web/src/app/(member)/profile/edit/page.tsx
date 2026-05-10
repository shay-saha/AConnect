"use client";

import Link from "next/link";
import { FormEvent, useEffect, useMemo, useState } from "react";
import { useAuth } from "@/lib/auth/AuthContext";
import { databases, ID, storage } from "@/lib/appwrite";
import { DATABASE_ID, FEED_BUCKET_ID, PROFILES_COLLECTION_ID } from "@/lib/collections";
import { normalizeMemberType } from "@/lib/memberType";
import { parseProfileTags } from "@/lib/profileTags";

export default function EditProfilePage() {
  const { user, profile, refreshProfile } = useAuth();
  const [displayName, setDisplayName] = useState("");
  const [bio, setBio] = useState("");
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [isNarrow, setIsNarrow] = useState(false);

  useEffect(() => {
    if (!profile) return;
    setDisplayName(profile.displayName || "");
    setBio(profile.bio || "");
  }, [profile]);

  useEffect(() => {
    const check = () => setIsNarrow(window.innerWidth < 520);
    check();
    window.addEventListener("resize", check);
    return () => window.removeEventListener("resize", check);
  }, []);

  const avatarPreview = useMemo(() => {
    if (avatarFile) return URL.createObjectURL(avatarFile);
    return profile?.avatarUrl || "";
  }, [avatarFile, profile?.avatarUrl]);

  useEffect(() => {
    return () => {
      if (avatarFile && avatarPreview.startsWith("blob:")) {
        URL.revokeObjectURL(avatarPreview);
      }
    };
  }, [avatarFile, avatarPreview]);

  const { interests, hasAlumniBadge } = parseProfileTags(
    profile?.tags,
    normalizeMemberType(profile?.memberType)
  );
  const displayNamePreview = displayName.trim() || user?.name?.trim() || "Member";

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!user) return;
    if (!displayName.trim()) {
      setError("Display name is required.");
      return;
    }

    setSaving(true);
    setError(null);
    setSuccess(null);

    try {
      let nextAvatarUrl = profile?.avatarUrl || null;

      if (avatarFile) {
        if (!FEED_BUCKET_ID) {
          throw new Error("Feed bucket is not configured for avatar upload.");
        }
        const uploaded = await storage.createFile(FEED_BUCKET_ID, ID.unique(), avatarFile);
        nextAvatarUrl = storage.getFileView(FEED_BUCKET_ID, uploaded.$id).toString();
      }

      await databases.updateDocument(
        DATABASE_ID,
        PROFILES_COLLECTION_ID,
        user.$id,
        {
          displayName: displayName.trim(),
          bio: bio.trim(),
          avatarUrl: nextAvatarUrl,
        }
      );

      await refreshProfile();
      setAvatarFile(null);
      setSuccess("Profile updated successfully.");
    } catch (saveError) {
      const message =
        (saveError as { message?: string })?.message ||
        "Failed to update profile.";
      setError(message);
    } finally {
      setSaving(false);
    }
  };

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
            <h1 style={{ marginBottom: 6 }}>Edit Profile</h1>
            <p style={{ margin: 0, color: "#94a3b8", fontSize: 13 }}>
              Update display name, bio, and avatar.
            </p>
          </div>
        </header>

        <form onSubmit={onSubmit} style={{ display: "grid", gap: 12 }}>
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
          {success ? (
            <p
              style={{
                margin: 0,
                color: "#bbf7d0",
                background: "rgba(34,197,94,0.1)",
                border: "1px solid rgba(34,197,94,0.35)",
                borderRadius: 8,
                padding: "8px 10px",
              }}
            >
              {success}
            </p>
          ) : null}

          <div
            style={{
              display: "grid",
              gridTemplateColumns: isNarrow ? "1fr" : "72px minmax(0, 1fr)",
              alignItems: "flex-start",
              gap: 12,
            }}
          >
            {avatarPreview ? (
              <img
                src={avatarPreview}
                alt="Avatar preview"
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
                {displayNamePreview.charAt(0).toUpperCase()}
              </div>
            )}
            <div style={{ display: "grid", gap: 8, minWidth: 0 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <h2 style={{ margin: 0, color: "white" }}>{displayNamePreview}</h2>
                {hasAlumniBadge ? (
                  <span style={alumniBadgeStyle}>🎓 Alumni</span>
                ) : null}
              </div>
              <label
                style={{
                  display: "grid",
                  gap: 6,
                  color: "#cbd5e1",
                  fontSize: 13,
                  minWidth: 0,
                  width: "100%",
                }}
              >
                <span>Avatar Image</span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={(event) => {
                    const file = event.target.files?.[0] || null;
                    setAvatarFile(file);
                  }}
                  style={{
                    width: "100%",
                    maxWidth: "100%",
                    minWidth: 0,
                    fontSize: 12,
                  }}
                />
              </label>
            </div>
          </div>

          <label style={{ display: "grid", gap: 6 }}>
            <span>Display Name</span>
            <input
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              type="text"
              maxLength={50}
              style={inputStyle}
            />
          </label>

          <label style={{ display: "grid", gap: 6 }}>
            <span>Bio</span>
            <textarea
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              maxLength={200}
              rows={5}
              style={{ ...inputStyle, resize: "vertical" }}
            />
            <span style={{ color: "#94a3b8", fontSize: 12 }}>{bio.length}/200</span>
          </label>

          <div
            style={{
              background: "#0a1628",
              border: "1px solid rgba(255,255,255,0.1)",
              borderRadius: 10,
              padding: 10,
            }}
          >
            <p style={{ marginTop: 0, marginBottom: 6, color: "#94a3b8", fontSize: 13 }}>
              Interests
            </p>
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
              <p style={{ margin: 0, color: "#94a3b8" }}>No interests yet.</p>
            )}
            <p style={{ margin: "8px 0 0 0", color: "#64748b", fontSize: 12 }}>
              Interests come from onboarding and cannot be edited here.
            </p>
          </div>

          <div style={{ display: "flex", gap: 10 }}>
            <button type="submit" disabled={saving} style={primaryButton}>
              {saving ? "Saving..." : "Save Profile"}
            </button>
            <Link href="/feed" style={secondaryLinkButton}>
              Cancel
            </Link>
          </div>
        </form>
      </section>
    </main>
  );
}

const inputStyle: React.CSSProperties = {
  borderRadius: 8,
  border: "1px solid rgba(255,255,255,0.2)",
  background: "#0a1628",
  color: "white",
  padding: "10px 12px",
};

const primaryButton: React.CSSProperties = {
  border: "none",
  borderRadius: 8,
  padding: "9px 12px",
  color: "white",
  background: "#0ea5e9",
  cursor: "pointer",
};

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

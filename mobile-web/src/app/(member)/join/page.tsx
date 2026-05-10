"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { databases, ID, Query } from "@/lib/appwrite";
import { useAuth } from "@/lib/auth/AuthContext";
import {
  COMMUNITIES_COLLECTION_ID,
  DATABASE_ID,
  MEMBERSHIPS_COLLECTION_ID,
} from "@/lib/collections";

export default function JoinCommunityPage() {
  const router = useRouter();
  const { user, membership, refreshMembership, logout } = useAuth();
  const [inviteCode, setInviteCode] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  if (!user) {
    return (
      <main className="page">
        <section className="card">
          <p>Redirecting to login...</p>
        </section>
      </main>
    );
  }

  const handleJoin = async (event: FormEvent) => {
    event.preventDefault();
    const code = inviteCode.trim().toUpperCase();
    if (!code) {
      setError("Please enter an invite code");
      return;
    }

    setLoading(true);
    setError("");
    try {
      const communities = await databases.listDocuments(
        DATABASE_ID,
        COMMUNITIES_COLLECTION_ID,
        [Query.equal("inviteCode", code), Query.limit(1)]
      );

      const community = communities.documents?.[0] as { $id: string } | undefined;
      if (!community) {
        setError("Invalid invite code. Please check and try again.");
        return;
      }

      const existing = await databases.listDocuments(
        DATABASE_ID,
        MEMBERSHIPS_COLLECTION_ID,
        [
          Query.equal("userId", user.$id),
          Query.equal("communityId", community.$id),
          Query.limit(1),
        ]
      );
      if ((existing.documents || []).length > 0) {
        setError("You are already a member of this community.");
        return;
      }

      await databases.createDocument(
        DATABASE_ID,
        MEMBERSHIPS_COLLECTION_ID,
        ID.unique(),
        {
          userId: user.$id,
          communityId: community.$id,
          role: "member",
        }
      );

      await refreshMembership();
    } catch (joinError) {
      const message =
        (joinError as { message?: string })?.message ||
        "Failed to join community. Please try again.";
      setError(message);
    } finally {
      setLoading(false);
    }
  };

  if (membership) {
    return (
      <main className="page">
        <section className="card">
          <h1>Community Connected</h1>
          <p>You are already a member and ready for the next phase.</p>
          <p style={{ color: "#94a3b8" }}>
            Membership: <code>{membership.communityId}</code>
          </p>
          <div style={{ display: "flex", gap: 10, marginTop: 14 }}>
            <button
              type="button"
              onClick={() => router.push("/")}
              style={{
                border: "none",
                borderRadius: 8,
                background: "#0ea5e9",
                color: "white",
                padding: "10px 12px",
                cursor: "pointer",
              }}
            >
              Continue
            </button>
            <button
              type="button"
              onClick={() => void logout()}
              style={{
                border: "1px solid rgba(255,255,255,0.2)",
                borderRadius: 8,
                background: "transparent",
                color: "white",
                padding: "10px 12px",
                cursor: "pointer",
              }}
            >
              Sign out
            </button>
          </div>
        </section>
      </main>
    );
  }

  return (
    <main className="page">
      <section className="card">
        <h1>Join Community</h1>
        <p>Enter your invite code to join your alumni network.</p>
        <form onSubmit={handleJoin} style={{ display: "grid", gap: 12 }}>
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
            <span>Invite Code</span>
            <input
              value={inviteCode}
              onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
              type="text"
              maxLength={6}
              placeholder="ABC123"
              style={{
                letterSpacing: "0.2em",
                textTransform: "uppercase",
                borderRadius: 8,
                border: "1px solid rgba(255,255,255,0.2)",
                background: "#0a1628",
                color: "white",
                padding: "10px 12px",
              }}
            />
          </label>
          <button
            type="submit"
            disabled={loading}
            style={{
              border: "none",
              borderRadius: 8,
              background: "#0ea5e9",
              color: "white",
              padding: "10px 12px",
              cursor: "pointer",
            }}
          >
            {loading ? "Joining..." : "Join"}
          </button>
        </form>
        <button
          type="button"
          onClick={() => void logout()}
          style={{
            marginTop: 12,
            border: "1px solid rgba(255,255,255,0.2)",
            borderRadius: 8,
            background: "transparent",
            color: "white",
            padding: "10px 12px",
            cursor: "pointer",
          }}
        >
          Sign out
        </button>
      </section>
    </main>
  );
}

"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import ChatScreen from "@/components/chat/ChatScreen";
import { databases } from "@/lib/appwrite";
import { useAuth } from "@/lib/auth/AuthContext";
import { DATABASE_ID, SHUFFLE_GROUPS_COLLECTION_ID } from "@/lib/collections";

type ShuffleGroup = {
  $id: string;
  roundNumber?: number;
  members?: string[];
  active?: boolean;
};

export default function GroupChatPage() {
  const params = useParams<{ groupId: string }>();
  const groupId = String(params?.groupId || "");
  const { membership } = useAuth();
  const [group, setGroup] = useState<ShuffleGroup | null>(null);
  const [loadingGroup, setLoadingGroup] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      if (!groupId) {
        setLoadingGroup(false);
        return;
      }
      setLoadingGroup(true);
      setError(null);
      try {
        const doc = (await databases.getDocument(
          DATABASE_ID,
          SHUFFLE_GROUPS_COLLECTION_ID,
          groupId
        )) as unknown as ShuffleGroup;
        if (!cancelled) setGroup(doc);
      } catch (fetchError) {
        if (!cancelled) {
          const message =
            (fetchError as { message?: string })?.message || "Failed to load group.";
          setError(message);
        }
      } finally {
        if (!cancelled) setLoadingGroup(false);
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [groupId]);

  return (
    <main className="page" style={{ alignItems: "flex-start" }}>
      <section className="card" style={{ width: "min(820px, 100%)", margin: "0 auto" }}>
        <header
          style={{
            display: "flex",
            alignItems: "center",
            marginBottom: 12,
            gap: 10,
          }}
        >
          <div>
            <h1 style={{ marginBottom: 6 }}>
              Group Chat {group?.roundNumber ? `#${group.roundNumber}` : ""}
            </h1>
            <p style={{ margin: 0, color: "#94a3b8", fontSize: 13 }}>
              Group ID: <code>{groupId}</code>
              {group?.members ? ` • ${group.members.length} members` : ""}
            </p>
          </div>
        </header>

        <div style={{ marginBottom: 10 }}>
          <Link href="/feed" style={backLinkStyle}>
            Back to Feed
          </Link>
        </div>

        {error ? (
          <p
            style={{
              margin: "0 0 10px 0",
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

        {loadingGroup ? (
          <p style={{ color: "#94a3b8" }}>Loading group details...</p>
        ) : (
          <ChatScreen
            conversationId={groupId}
            communityId={membership?.communityId}
            title="Group Conversation"
            showSenderMetaForIncoming
          />
        )}
      </section>
    </main>
  );
}

const backLinkStyle: React.CSSProperties = {
  color: "#5eb3f8",
  textDecoration: "none",
  fontSize: 14,
};

"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import ChatScreen from "@/components/chat/ChatScreen";
import { databases, Query } from "@/lib/appwrite";
import { useAuth } from "@/lib/auth/AuthContext";
import { buildDmConversationId } from "@/components/friends/friendListMapping";
import { DATABASE_ID, FRIENDSHIPS_COLLECTION_ID } from "@/lib/collections";

type FriendshipDoc = {
  $id: string;
  userA: string;
  userB: string;
  status: string;
};

export default function ConversationPage() {
  const params = useParams<{ conversationId: string }>();
  const conversationId = String(params?.conversationId || "");
  const { membership, user } = useAuth();
  const [friendshipId, setFriendshipId] = useState<string | null>(null);

  useEffect(() => {
    if (!user?.$id || !conversationId.startsWith("dm_")) {
      setFriendshipId(null);
      return;
    }

    let cancelled = false;
    const run = async () => {
      try {
        const [asA, asB] = await Promise.all([
          databases.listDocuments(DATABASE_ID, FRIENDSHIPS_COLLECTION_ID, [
            Query.equal("userA", user.$id),
            Query.equal("status", "accepted"),
            Query.limit(100),
          ]),
          databases.listDocuments(DATABASE_ID, FRIENDSHIPS_COLLECTION_ID, [
            Query.equal("userB", user.$id),
            Query.equal("status", "accepted"),
            Query.limit(100),
          ]),
        ]);

        const accepted = [
          ...(asA.documents as unknown as FriendshipDoc[]),
          ...(asB.documents as unknown as FriendshipDoc[]),
        ];
        const matched = accepted.find((friendship) => {
          const friendId = friendship.userA === user.$id ? friendship.userB : friendship.userA;
          return buildDmConversationId(user.$id, friendId) === conversationId;
        });

        if (!cancelled) {
          setFriendshipId(matched?.$id || null);
        }
      } catch {
        if (!cancelled) {
          setFriendshipId(null);
        }
      }
    };

    void run();
    return () => {
      cancelled = true;
    };
  }, [conversationId, user?.$id]);

  return (
    <main
      className="page"
      style={{
        alignItems: "stretch",
        minHeight: "calc(100dvh - 74px - env(safe-area-inset-bottom))",
        height: "calc(100dvh - 74px - env(safe-area-inset-bottom))",
        padding: "8px 10px 0",
        overflow: "hidden",
      }}
    >
      <section
        style={{
          width: "min(900px, 100%)",
          margin: "0 auto",
          minHeight: 0,
          height: "100%",
          display: "flex",
          flexDirection: "column",
        }}
      >
        <header
          style={{
            display: "flex",
            alignItems: "center",
            marginBottom: 8,
            gap: 10,
            paddingBottom: 8,
            borderBottom: "1px solid rgba(255,255,255,0.1)",
          }}
        >
          <div>
            <h1 style={{ margin: 0, fontSize: 16 }}>Direct Chat</h1>
          </div>
        </header>

        <div style={{ marginBottom: 8 }}>
          <Link href="/feed" style={backLinkStyle}>
            Back to Feed
          </Link>
        </div>

        <div style={{ minHeight: 0, flex: 1 }}>
          <ChatScreen
            conversationId={conversationId}
            communityId={membership?.communityId}
            friendshipId={friendshipId}
            title="Direct Message"
            showHeader={false}
            compactLayout
            fullHeight
          />
        </div>
      </section>
    </main>
  );
}

const backLinkStyle: React.CSSProperties = {
  color: "#5eb3f8",
  textDecoration: "none",
  fontSize: 14,
};

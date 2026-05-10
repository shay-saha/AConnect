"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "@/lib/auth/AuthContext";
import type { ChatMessage } from "@/lib/chat/chatService";
import {
  fetchConversationMessages,
  sendTextMessage,
  submitMessageReport,
  subscribeToConversationMessages,
} from "@/lib/chat/chatService";
import { canReportMessage } from "@/lib/chat/reportPolicy";
import { databases } from "@/lib/appwrite";
import {
  DATABASE_ID,
  FRIENDSHIPS_COLLECTION_ID,
  PROFILES_COLLECTION_ID,
} from "@/lib/collections";
import ChatComposer from "@/components/chat/ChatComposer";
import MessageBubble from "@/components/chat/MessageBubble";
import { getChatDateMarker } from "@/lib/chat/messageTimestamp";

type ChatScreenProps = {
  conversationId: string;
  communityId?: string | null;
  title?: string;
  showHeader?: boolean;
  fullHeight?: boolean;
  compactLayout?: boolean;
  showSenderMetaForIncoming?: boolean;
  friendshipId?: string | null;
};

type SenderProfile = {
  displayName: string;
  avatarUrl: string | null;
};

export default function ChatScreen({
  conversationId,
  communityId,
  title = "Conversation",
  showHeader = true,
  fullHeight = false,
  compactLayout = false,
  showSenderMetaForIncoming = false,
  friendshipId = null,
}: ChatScreenProps) {
  const { user } = useAuth();
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [senderProfiles, setSenderProfiles] = useState<Record<string, SenderProfile>>({});
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [input, setInput] = useState("");
  const [error, setError] = useState<string | null>(null);

  const canChat = Boolean(user?.$id);

  const touchFriendshipInteraction = useCallback(
    (iso: string) => {
      if (!friendshipId) return;
      void databases
        .updateDocument(
          DATABASE_ID,
          FRIENDSHIPS_COLLECTION_ID,
          friendshipId,
          { lastInteractionAt: iso }
        )
        .catch(() => {
          // non-fatal, chat send/receive should still continue
        });
    },
    [friendshipId]
  );

  const loadMessages = useCallback(
    async (withLoading: boolean) => {
      if (!conversationId) return;
      if (withLoading) {
        setLoading(true);
      }
      try {
        const fetched = await fetchConversationMessages(conversationId);
        setMessages(fetched);
        setError(null);
      } catch (fetchError) {
        const message =
          (fetchError as { message?: string })?.message || "Failed to load messages.";
        setError(message);
      } finally {
        if (withLoading) {
          setLoading(false);
        }
      }
    },
    [conversationId]
  );

  useEffect(() => {
    void loadMessages(true);
  }, [loadMessages]);

  useEffect(() => {
    if (!conversationId) return;
    let unsubscribe = () => {};
    try {
      unsubscribe = subscribeToConversationMessages(conversationId, (event) => {
        const payload = event.payload as { senderId?: string };
        if (payload?.senderId && payload.senderId !== user?.$id) {
          touchFriendshipInteraction(new Date().toISOString());
        }
        void loadMessages(false);
      });
    } catch {
      unsubscribe = () => {};
    }

    const interval = setInterval(() => {
      void loadMessages(false);
    }, 15000);

    return () => {
      clearInterval(interval);
      unsubscribe();
    };
  }, [conversationId, loadMessages, touchFriendshipInteraction, user?.$id]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [messages, loading]);

  useEffect(() => {
    setSenderProfiles({});
  }, [conversationId]);

  const missingSenderIds = useMemo(() => {
    if (!showSenderMetaForIncoming) return [];
    const currentUserId = user?.$id || "";
    const missing = new Set<string>();

    for (const message of messages) {
      const senderId = String(message.senderId || "").trim();
      if (!senderId || senderId === currentUserId) continue;
      if (senderProfiles[senderId]) continue;
      missing.add(senderId);
    }

    return Array.from(missing);
  }, [messages, senderProfiles, showSenderMetaForIncoming, user?.$id]);

  useEffect(() => {
    if (!showSenderMetaForIncoming || missingSenderIds.length === 0) return;

    let cancelled = false;
    const run = async () => {
      const entries = await Promise.all(
        missingSenderIds.map(async (senderId) => {
          try {
            const doc = (await databases.getDocument(
              DATABASE_ID,
              PROFILES_COLLECTION_ID,
              senderId
            )) as { displayName?: string; avatarUrl?: string | null };

            return [
              senderId,
              {
                displayName: String(doc.displayName || "Member"),
                avatarUrl: doc.avatarUrl || null,
              },
            ] as const;
          } catch {
            return [
              senderId,
              {
                displayName: "Member",
                avatarUrl: null,
              },
            ] as const;
          }
        })
      );

      if (cancelled) return;

      setSenderProfiles((prev) => {
        const next = { ...prev };
        for (const [senderId, senderProfile] of entries) {
          if (!next[senderId]) {
            next[senderId] = senderProfile;
          }
        }
        return next;
      });
    };

    void run();

    return () => {
      cancelled = true;
    };
  }, [missingSenderIds, showSenderMetaForIncoming]);

  const onSend = async () => {
    if (!user?.$id || sending) return;
    const body = input.trim();
    if (!body) return;

    setSending(true);
    setError(null);
    setInput("");
    try {
      await sendTextMessage({
        conversationId,
        communityId,
        senderId: user.$id,
        body,
      });
      touchFriendshipInteraction(new Date().toISOString());
      await loadMessages(false);
    } catch (sendError) {
      const message =
        (sendError as { message?: string })?.message || "Failed to send message.";
      setError(message);
      setInput(body);
    } finally {
      setSending(false);
    }
  };

  const onReport = async (message: ChatMessage) => {
    if (!user?.$id || !canReportMessage(message, user.$id)) return;
    const reason = window.prompt("Please enter a reason for reporting this message.");
    if (!reason || !reason.trim()) return;

    try {
      await submitMessageReport({
        messageId: message.$id,
        conversationId,
        reporterId: user.$id,
        reason,
        communityId,
      });
      window.alert("Report sent. An admin will review it.");
    } catch (reportError) {
      const reportMessage =
        (reportError as { message?: string })?.message || "Failed to submit report.";
      window.alert(reportMessage);
    }
  };

  const subtitle = useMemo(() => {
    return `${title} • text-only web chat`;
  }, [title]);

  const messageItems = useMemo(() => {
    const items: Array<
      | { kind: "marker"; key: string; label: string }
      | { kind: "message"; key: string; message: ChatMessage }
    > = [];
    let previousMarkerKey: string | null = null;

    for (const message of messages) {
      const marker = getChatDateMarker(message.$createdAt);
      if (marker && marker.key !== previousMarkerKey) {
        items.push({
          kind: "marker",
          key: `marker_${marker.key}_${message.$id}`,
          label: marker.label,
        });
      }
      previousMarkerKey = marker?.key || null;

      items.push({
        kind: "message",
        key: `message_${message.$id}`,
        message,
      });
    }

    return items;
  }, [messages]);

  return (
    <section
      style={{
        background: compactLayout ? "transparent" : "#050C19",
        border: compactLayout ? "none" : "1px solid rgba(255,255,255,0.1)",
        borderRadius: compactLayout ? 0 : 14,
        padding: compactLayout ? 0 : 10,
        display: "flex",
        flexDirection: "column",
        gap: compactLayout ? 6 : 8,
        minHeight: 0,
        height: fullHeight ? "100%" : "auto",
      }}
    >
      {showHeader ? (
        <header>
          <h2 style={{ margin: "0 0 6px 0", color: "white", fontSize: 18 }}>{title}</h2>
          <p style={{ margin: 0, color: "#94a3b8", fontSize: 13 }}>{subtitle}</p>
        </header>
      ) : null}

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

      <div
        ref={scrollRef}
        style={{
          border: compactLayout ? "none" : "1px solid rgba(255,255,255,0.08)",
          borderRadius: compactLayout ? 0 : 12,
          background: compactLayout ? "transparent" : "#000814",
          padding: compactLayout ? "2px 0" : "8px",
          minHeight: fullHeight ? 0 : compactLayout ? 260 : 300,
          maxHeight: fullHeight ? "none" : compactLayout ? 520 : 460,
          flex: fullHeight ? 1 : "0 0 auto",
          overflowY: "auto",
          display: "grid",
          alignContent: "start",
          gap: compactLayout ? 4 : 5,
        }}
      >
        {loading ? (
          <p style={{ color: "#94a3b8", margin: 0 }}>Loading messages...</p>
        ) : messages.length === 0 ? (
          <p style={{ color: "#94a3b8", margin: 0 }}>No messages yet. Start the conversation.</p>
        ) : (
          messageItems.map((item) =>
            item.kind === "marker" ? (
              <div
                key={item.key}
                style={{
                  display: "flex",
                  justifyContent: "center",
                  padding: "6px 0 4px",
                }}
              >
                <span
                  style={{
                    fontSize: 12,
                    color: "#cbd5e1",
                    background: "rgba(255,255,255,0.08)",
                    border: "1px solid rgba(255,255,255,0.12)",
                    borderRadius: 999,
                    padding: "3px 10px",
                    lineHeight: 1.1,
                    fontWeight: 600,
                  }}
                >
                  {item.label}
                </span>
              </div>
            ) : (
              <MessageBubble
                key={item.key}
                message={item.message}
                currentUserId={user?.$id || ""}
                onReport={onReport}
                showSenderMeta={showSenderMetaForIncoming}
                senderName={senderProfiles[String(item.message.senderId || "")]?.displayName}
                senderAvatarUrl={senderProfiles[String(item.message.senderId || "")]?.avatarUrl}
              />
            )
          )
        )}
      </div>

      <ChatComposer
        value={input}
        onChange={setInput}
        onSend={onSend}
        sending={sending}
        disabled={!canChat}
        compact={compactLayout}
      />
    </section>
  );
}

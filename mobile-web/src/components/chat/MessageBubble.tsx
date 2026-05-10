"use client";

import type { ChatMessage } from "@/lib/chat/chatService";
import {
  getRenderableMessageText,
  shouldRenderMediaFallback,
} from "@/lib/chat/messagePolicy";
import { canReportMessage } from "@/lib/chat/reportPolicy";
import { formatChatTime } from "@/lib/chat/messageTimestamp";

type MessageBubbleProps = {
  message: ChatMessage;
  currentUserId: string;
  onReport?: (message: ChatMessage) => void;
  showSenderMeta?: boolean;
  senderName?: string;
  senderAvatarUrl?: string | null;
};

const normalizeBubbleText = (value: string): string =>
  value
    .replace(/\r\n/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trimEnd();

export default function MessageBubble({
  message,
  currentUserId,
  onReport,
  showSenderMeta = false,
  senderName,
  senderAvatarUrl,
}: MessageBubbleProps) {
  const isOwn = message.senderId === currentUserId;
  const isIncomingMediaFallback = shouldRenderMediaFallback(message, currentUserId);
  const text = normalizeBubbleText(getRenderableMessageText(message, currentUserId));
  const senderLabel = String(senderName || "Member").trim() || "Member";
  const showSenderHeader = showSenderMeta && !isOwn;
  const showReportButton = Boolean(onReport) && canReportMessage(message, currentUserId);

  return (
    <div
      style={{
        display: "flex",
        justifyContent: isOwn ? "flex-end" : "flex-start",
      }}
    >
      <div
        style={{
          maxWidth: isOwn ? "76%" : "82%",
          background: isOwn ? "#01294D" : "#0a1628",
          border: "1px solid rgba(255,255,255,0.12)",
          borderRadius: 14,
          padding: "7px 10px 5px",
        }}
      >
        {showSenderHeader ? (
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 6,
              marginBottom: 5,
            }}
          >
            {senderAvatarUrl ? (
              <img
                src={senderAvatarUrl}
                alt={`${senderLabel} avatar`}
                style={{
                  width: 18,
                  height: 18,
                  borderRadius: 999,
                  objectFit: "cover",
                  border: "1px solid rgba(255,255,255,0.22)",
                }}
              />
            ) : (
              <span
                style={{
                  width: 18,
                  height: 18,
                  borderRadius: 999,
                  display: "grid",
                  placeItems: "center",
                  fontSize: 10,
                  fontWeight: 700,
                  color: "#cbd5e1",
                  background: "#10243b",
                  border: "1px solid rgba(255,255,255,0.18)",
                }}
              >
                {senderLabel.charAt(0).toUpperCase()}
              </span>
            )}
            <span
              style={{
                color: "#cbd5e1",
                fontSize: 11,
                lineHeight: 1.1,
                fontWeight: 600,
              }}
            >
              {senderLabel}
            </span>
          </div>
        ) : null}

        <p
          style={{
            margin: 0,
            color: "white",
            whiteSpace: "pre-wrap",
            wordBreak: "break-word",
            fontStyle: isIncomingMediaFallback ? "italic" : "normal",
            fontSize: 14,
            lineHeight: 1.34,
          }}
        >
          {text || " "}
        </p>
        <div
          style={{
            marginTop: 3,
            display: "flex",
            alignItems: "center",
            justifyContent: isOwn ? "flex-end" : "space-between",
            gap: 8,
          }}
        >
          <span style={{ color: "#94a3b8", fontSize: 11 }}>
            {formatChatTime(message.$createdAt)}
          </span>
          {showReportButton ? (
            <button
              type="button"
              onClick={() => onReport?.(message)}
              style={{
                border: "none",
                background: "transparent",
                color: "#fda4af",
                fontSize: 11,
                cursor: "pointer",
                padding: 0,
              }}
            >
              Report
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}

"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type {
  FriendListItem,
  PendingRequestItem,
} from "@/components/friends/friendListMapping";
import type { ReminderDaysByConversationId } from "@/components/friends/friendChatPreferences";

type FriendsListProps = {
  friends: FriendListItem[];
  pendingRequests: PendingRequestItem[];
  onAccept: (friendshipId: string) => Promise<void> | void;
  onDecline: (friendshipId: string) => Promise<void> | void;
  onOpenChat: (friend: FriendListItem) => void;
  busyRequestId?: string | null;
  reminderDaysByConversationId?: ReminderDaysByConversationId;
  isReminderDue?: (friend: FriendListItem) => boolean;
  onTogglePin?: (friend: FriendListItem) => void;
  onSetReminder?: (friend: FriendListItem) => void;
  onClearReminder?: (friend: FriendListItem) => void;
};

const LONG_PRESS_MS = 420;

export default function FriendsList({
  friends,
  pendingRequests,
  onAccept,
  onDecline,
  onOpenChat,
  busyRequestId,
  reminderDaysByConversationId,
  isReminderDue,
  onTogglePin,
  onSetReminder,
  onClearReminder,
}: FriendsListProps) {
  const [actionMenuFriendshipId, setActionMenuFriendshipId] = useState<string | null>(null);
  const actionRootRef = useRef<HTMLDivElement | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const longPressTriggeredRef = useRef(false);

  const actionable = useMemo(
    () => Boolean(onTogglePin || onSetReminder || onClearReminder),
    [onTogglePin, onSetReminder, onClearReminder]
  );

  useEffect(() => {
    if (!actionMenuFriendshipId) return;

    const onDocumentPointerDown = (event: PointerEvent) => {
      if (!actionRootRef.current) return;
      const target = event.target as Node | null;
      if (!target || !actionRootRef.current.contains(target)) {
        setActionMenuFriendshipId(null);
      }
    };

    const onEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setActionMenuFriendshipId(null);
      }
    };

    window.addEventListener("pointerdown", onDocumentPointerDown);
    window.addEventListener("keydown", onEscape);
    return () => {
      window.removeEventListener("pointerdown", onDocumentPointerDown);
      window.removeEventListener("keydown", onEscape);
    };
  }, [actionMenuFriendshipId]);

  const clearLongPressTimer = (resetTriggered: boolean) => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    if (resetTriggered) {
      longPressTriggeredRef.current = false;
    }
  };

  const startLongPress = (friendshipId: string) => {
    if (!actionable) return;
    clearLongPressTimer(true);
    longPressTimerRef.current = window.setTimeout(() => {
      longPressTriggeredRef.current = true;
      setActionMenuFriendshipId(friendshipId);
    }, LONG_PRESS_MS);
  };

  const handleFriendRowClick = (friend: FriendListItem) => {
    if (longPressTriggeredRef.current) {
      longPressTriggeredRef.current = false;
      return;
    }
    setActionMenuFriendshipId(null);
    onOpenChat(friend);
  };

  return (
    <div style={{ display: "grid", gap: 10 }}>
      {pendingRequests.length > 0 ? (
        <section
          style={{
            borderTop: "1px solid rgba(255,255,255,0.1)",
            borderBottom: "1px solid rgba(255,255,255,0.1)",
          }}
        >
          <h3 style={{ margin: "8px 14px", color: "white", fontSize: 14 }}>
            Incoming Requests
          </h3>
          <div style={{ display: "grid", gap: 8 }}>
            {pendingRequests.map((request) => (
              <div
                key={request.friendshipId}
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 8,
                  padding: "10px 14px",
                  borderTop: "1px solid rgba(255,255,255,0.08)",
                }}
              >
                <div>
                  <p style={{ margin: 0, color: "white", fontSize: 17 }}>{request.displayName}</p>
                  {request.status ? (
                    <p style={{ margin: "4px 0 0 0", color: "#94a3b8", fontSize: 12 }}>
                      {request.status}
                    </p>
                  ) : null}
                </div>
                <div style={{ display: "flex", gap: 8 }}>
                  <button
                    type="button"
                    onClick={() => void onDecline(request.friendshipId)}
                    disabled={busyRequestId === request.friendshipId}
                    style={declineButtonStyle}
                  >
                    Decline
                  </button>
                  <button
                    type="button"
                    onClick={() => void onAccept(request.friendshipId)}
                    disabled={busyRequestId === request.friendshipId}
                    style={acceptButtonStyle}
                  >
                    Accept
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      <section
        style={{
          borderTop: "1px solid rgba(255,255,255,0.1)",
          borderBottom: "1px solid rgba(255,255,255,0.1)",
        }}
      >
        {friends.length === 0 ? (
          <p style={{ margin: "10px 14px", color: "#94a3b8" }}>
            No friends yet. Connect from your group member list.
          </p>
        ) : (
          <div style={{ display: "grid" }} ref={actionRootRef}>
            {friends.map((friend) => {
              const reminderDays = reminderDaysByConversationId?.[friend.conversationId];
              const reminderDue = isReminderDue?.(friend) || false;
              const actionMenuOpen = actionMenuFriendshipId === friend.friendshipId;

              return (
                <div
                  key={friend.friendshipId}
                  style={{
                    display: "flex",
                    alignItems: "stretch",
                    borderTop: "1px solid rgba(255,255,255,0.08)",
                    position: "relative",
                  }}
                >
                  <button
                    type="button"
                    onClick={() => handleFriendRowClick(friend)}
                    onPointerDown={() => startLongPress(friend.friendshipId)}
                    onPointerUp={() => clearLongPressTimer(false)}
                    onPointerCancel={() => clearLongPressTimer(true)}
                    onPointerLeave={() => clearLongPressTimer(true)}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 10,
                      flex: 1,
                      padding: "10px 10px 10px 14px",
                      background: "transparent",
                      border: "none",
                      cursor: "pointer",
                      textAlign: "left",
                      color: "inherit",
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: 12, minWidth: 0 }}>
                      {friend.avatarUrl ? (
                        <img
                          src={friend.avatarUrl}
                          alt={`${friend.displayName} avatar`}
                          style={avatarStyle}
                        />
                      ) : (
                        <div style={fallbackAvatarStyle}>
                          {friend.displayName.charAt(0).toUpperCase()}
                        </div>
                      )}

                      <div style={{ minWidth: 0 }}>
                        <p
                          style={{
                            margin: 0,
                            color: "white",
                            fontSize: 16,
                            fontWeight: 600,
                            whiteSpace: "nowrap",
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                          }}
                        >
                          {friend.displayName}
                        </p>
                        <p style={{ margin: "3px 0 0 0", color: "#94a3b8", fontSize: 12 }}>
                          {friend.status?.trim() || "online"}
                        </p>
                      </div>
                    </div>

                    <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                      {friend.pinned ? <span style={pinChipStyle}>Pinned</span> : null}
                      {typeof reminderDays === "number" ? (
                        <span style={reminderDue ? reminderDueChipStyle : reminderChipStyle}>
                          {reminderDue ? "Reconnect" : `${reminderDays}d`}
                        </span>
                      ) : null}
                      <span style={{ color: "#94a3b8", fontSize: 20, lineHeight: 1 }}>›</span>
                    </div>
                  </button>

                  {actionable ? (
                    <button
                      type="button"
                      aria-label={`Open actions for ${friend.displayName}`}
                      onClick={() =>
                        setActionMenuFriendshipId((prev) =>
                          prev === friend.friendshipId ? null : friend.friendshipId
                        )
                      }
                      style={rowActionButtonStyle}
                    >
                      ⋯
                    </button>
                  ) : null}

                  {actionMenuOpen ? (
                    <div role="menu" aria-label={`${friend.displayName} actions`} style={rowMenuStyle}>
                      {onTogglePin ? (
                        <button
                          type="button"
                          style={rowMenuItemStyle}
                          onClick={() => {
                            onTogglePin(friend);
                            setActionMenuFriendshipId(null);
                          }}
                        >
                          {friend.pinned ? "Unpin chat" : "Pin chat"}
                        </button>
                      ) : null}
                      {onSetReminder ? (
                        <button
                          type="button"
                          style={rowMenuItemStyle}
                          onClick={() => {
                            onSetReminder(friend);
                            setActionMenuFriendshipId(null);
                          }}
                        >
                          Set reconnect reminder
                        </button>
                      ) : null}
                      {onClearReminder ? (
                        <button
                          type="button"
                          style={{
                            ...rowMenuItemStyle,
                            color:
                              typeof reminderDays === "number"
                                ? "#fecaca"
                                : "rgba(254,202,202,0.5)",
                            cursor: typeof reminderDays === "number" ? "pointer" : "not-allowed",
                          }}
                          disabled={typeof reminderDays !== "number"}
                          onClick={() => {
                            onClearReminder(friend);
                            setActionMenuFriendshipId(null);
                          }}
                        >
                          Clear reminder
                        </button>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

const acceptButtonStyle: React.CSSProperties = {
  border: "none",
  borderRadius: 8,
  background: "#0ea5e9",
  color: "white",
  padding: "7px 10px",
  cursor: "pointer",
};

const declineButtonStyle: React.CSSProperties = {
  border: "1px solid rgba(255,255,255,0.2)",
  borderRadius: 8,
  background: "transparent",
  color: "white",
  padding: "7px 10px",
  cursor: "pointer",
};

const avatarStyle: React.CSSProperties = {
  width: 52,
  height: 52,
  borderRadius: 999,
  objectFit: "cover",
  border: "1px solid rgba(255,255,255,0.2)",
  flexShrink: 0,
};

const fallbackAvatarStyle: React.CSSProperties = {
  width: 52,
  height: 52,
  borderRadius: 999,
  display: "grid",
  placeItems: "center",
  background: "#01294D",
  color: "#5eb3f8",
  fontWeight: 700,
  border: "1px solid rgba(94,179,248,0.3)",
  flexShrink: 0,
};

const pinChipStyle: React.CSSProperties = {
  background: "rgba(14,165,233,0.2)",
  border: "1px solid rgba(14,165,233,0.4)",
  color: "#bae6fd",
  borderRadius: 999,
  fontSize: 11,
  padding: "2px 8px",
  fontWeight: 600,
};

const reminderChipStyle: React.CSSProperties = {
  background: "rgba(255,255,255,0.06)",
  border: "1px solid rgba(255,255,255,0.12)",
  color: "#cbd5e1",
  borderRadius: 999,
  fontSize: 11,
  padding: "2px 8px",
  fontWeight: 600,
};

const reminderDueChipStyle: React.CSSProperties = {
  background: "rgba(245,158,11,0.2)",
  border: "1px solid rgba(245,158,11,0.4)",
  color: "#fde68a",
  borderRadius: 999,
  fontSize: 11,
  padding: "2px 8px",
  fontWeight: 700,
};

const rowActionButtonStyle: React.CSSProperties = {
  width: 36,
  border: "none",
  borderLeft: "1px solid rgba(255,255,255,0.08)",
  background: "transparent",
  color: "#94a3b8",
  fontSize: 20,
  cursor: "pointer",
};

const rowMenuStyle: React.CSSProperties = {
  position: "absolute",
  right: 8,
  top: "calc(100% - 8px)",
  minWidth: 180,
  zIndex: 20,
  background: "#050C19",
  border: "1px solid rgba(255,255,255,0.14)",
  borderRadius: 10,
  overflow: "hidden",
  boxShadow: "0 10px 24px rgba(0,0,0,0.35)",
};

const rowMenuItemStyle: React.CSSProperties = {
  width: "100%",
  textAlign: "left",
  border: "none",
  borderBottom: "1px solid rgba(255,255,255,0.08)",
  background: "transparent",
  color: "#e2e8f0",
  padding: "10px 12px",
  fontSize: 13,
  cursor: "pointer",
};

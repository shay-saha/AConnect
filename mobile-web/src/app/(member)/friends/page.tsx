"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import ChatScreen from "@/components/chat/ChatScreen";
import FriendsList from "@/components/friends/FriendsList";
import {
  acceptFriendshipRequest,
  declineFriendshipRequest,
} from "@/components/friends/friendshipMutations";
import {
  clearReminderForConversation,
  getPinnedStorageKey,
  getReminderStorageKey,
  isReconnectReminderDue,
  parsePinnedConversationIds,
  parseReminderDaysMap,
  serializePinnedConversationIds,
  serializeReminderDaysMap,
  setReminderDaysForConversation,
  togglePinnedConversationId,
  type ReminderDaysByConversationId,
} from "@/components/friends/friendChatPreferences";
import {
  mapAcceptedFriendships,
  mapPendingInboundRequests,
  type FriendListItem,
  type FriendshipDoc,
  type ProfileSummary,
} from "@/components/friends/friendListMapping";
import { dedupeFriendshipsByPair } from "@/components/friends/friendshipState";
import { useAuth } from "@/lib/auth/AuthContext";
import { databases, Query } from "@/lib/appwrite";
import {
  DATABASE_ID,
  FRIENDSHIPS_COLLECTION_ID,
  PROFILES_COLLECTION_ID,
} from "@/lib/collections";

const LEGACY_UNKNOWN_INTERACTION_ISO = "1970-01-01T00:00:00.000Z";

const toValidIso = (value: string | null | undefined): string | null => {
  const iso = String(value || "").trim();
  if (!iso) return null;
  const ms = new Date(iso).getTime();
  return Number.isFinite(ms) ? iso : null;
};

const resolveMissingInteractionIso = (_friendship: FriendshipDoc): string =>
  LEGACY_UNKNOWN_INTERACTION_ISO;

export default function FriendsPage() {
  const { user, membership } = useAuth();
  const [acceptedFriendships, setAcceptedFriendships] = useState<FriendshipDoc[]>([]);
  const [pendingFriendships, setPendingFriendships] = useState<FriendshipDoc[]>([]);
  const [profilesById, setProfilesById] = useState<Record<string, ProfileSummary>>({});
  const [activeFriend, setActiveFriend] = useState<FriendListItem | null>(null);
  const [pinnedConversationIds, setPinnedConversationIds] = useState<Set<string>>(new Set());
  const [reminderDaysByConversationId, setReminderDaysByConversationId] =
    useState<ReminderDaysByConversationId>({});
  const [loading, setLoading] = useState(true);
  const [busyRequestId, setBusyRequestId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const healedFriendshipIdsRef = useRef<Set<string>>(new Set());

  const pinnedStorageKey = useMemo(() => getPinnedStorageKey(user?.$id), [user?.$id]);
  const reminderStorageKey = useMemo(() => getReminderStorageKey(user?.$id), [user?.$id]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    setPinnedConversationIds(parsePinnedConversationIds(window.localStorage.getItem(pinnedStorageKey)));
    setReminderDaysByConversationId(
      parseReminderDaysMap(window.localStorage.getItem(reminderStorageKey))
    );
  }, [pinnedStorageKey, reminderStorageKey]);

  const persistPinnedIds = useCallback(
    (next: Set<string>) => {
      if (typeof window === "undefined") return;
      window.localStorage.setItem(pinnedStorageKey, serializePinnedConversationIds(next));
    },
    [pinnedStorageKey]
  );

  const persistReminderDays = useCallback(
    (next: ReminderDaysByConversationId) => {
      if (typeof window === "undefined") return;
      window.localStorage.setItem(reminderStorageKey, serializeReminderDaysMap(next));
    },
    [reminderStorageKey]
  );

  const loadData = useCallback(async () => {
    if (!user?.$id) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);

    try {
      const [asA, asB, pendingInbound] = await Promise.all([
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
        databases.listDocuments(DATABASE_ID, FRIENDSHIPS_COLLECTION_ID, [
          Query.equal("userB", user.$id),
          Query.equal("status", "pending"),
          Query.limit(100),
        ]),
      ]);

      const accepted = [
        ...(asA.documents as unknown as FriendshipDoc[]),
        ...(asB.documents as unknown as FriendshipDoc[]),
      ];
      const pending = pendingInbound.documents as unknown as FriendshipDoc[];
      const dedupedPairFriendships = dedupeFriendshipsByPair([...accepted, ...pending]);
      const dedupedAccepted = dedupedPairFriendships.filter(
        (friendship) => friendship.status === "accepted"
      );
      const dedupedPending = dedupedPairFriendships.filter(
        (friendship) =>
          friendship.status === "pending" && friendship.userB === user.$id
      );

      const healUpdates: Array<{ friendshipId: string; lastInteractionAt: string }> = [];
      const acceptedWithInteraction = dedupedAccepted.map((friendship) => {
        if (toValidIso(friendship.lastInteractionAt)) {
          return friendship;
        }

        const healedIso = resolveMissingInteractionIso(friendship);
        if (!healedFriendshipIdsRef.current.has(friendship.$id)) {
          healedFriendshipIdsRef.current.add(friendship.$id);
          healUpdates.push({
            friendshipId: friendship.$id,
            lastInteractionAt: healedIso,
          });
        }

        return {
          ...friendship,
          lastInteractionAt: healedIso,
        };
      });

      setAcceptedFriendships(acceptedWithInteraction);
      setPendingFriendships(dedupedPending);

      if (healUpdates.length > 0) {
        void Promise.all(
          healUpdates.map(async ({ friendshipId, lastInteractionAt }) => {
            try {
              await databases.updateDocument(
                DATABASE_ID,
                FRIENDSHIPS_COLLECTION_ID,
                friendshipId,
                { lastInteractionAt }
              );
            } catch {
              healedFriendshipIdsRef.current.delete(friendshipId);
            }
          })
        );
      }

      const profileIds = new Set<string>();
      for (const friendship of acceptedWithInteraction) {
        profileIds.add(friendship.userA === user.$id ? friendship.userB : friendship.userA);
      }
      for (const friendship of dedupedPending) {
        profileIds.add(friendship.userA);
      }

      const profileEntries = await Promise.all(
        Array.from(profileIds).map(async (id) => {
          try {
            const doc = (await databases.getDocument(
              DATABASE_ID,
              PROFILES_COLLECTION_ID,
              id
            )) as unknown as ProfileSummary;
            return [id, doc] as const;
          } catch {
            return [id, { $id: id, displayName: "Unknown User" } as ProfileSummary] as const;
          }
        })
      );
      setProfilesById(Object.fromEntries(profileEntries));
    } catch (loadError) {
      const message =
        (loadError as { message?: string })?.message || "Failed to load friends.";
      setError(message);
      setAcceptedFriendships([]);
      setPendingFriendships([]);
    } finally {
      setLoading(false);
    }
  }, [user?.$id]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const acceptedList = useMemo(() => {
    if (!user?.$id) return [];
    return mapAcceptedFriendships({
      currentUserId: user.$id,
      friendships: acceptedFriendships,
      profilesById,
      pinnedConversationIds,
    });
  }, [user?.$id, acceptedFriendships, profilesById, pinnedConversationIds]);

  const pendingList = useMemo(() => {
    if (!user?.$id) return [];
    return mapPendingInboundRequests({
      currentUserId: user.$id,
      friendships: pendingFriendships,
      profilesById,
    });
  }, [user?.$id, pendingFriendships, profilesById]);

  useEffect(() => {
    if (!activeFriend) return;
    const stillExists = acceptedList.find(
      (item) => item.friendshipId === activeFriend.friendshipId
    );
    if (!stillExists) {
      setActiveFriend(null);
    }
  }, [acceptedList, activeFriend]);

  const onAccept = async (friendshipId: string) => {
    setBusyRequestId(friendshipId);
    try {
      await acceptFriendshipRequest(friendshipId);
      await loadData();
    } finally {
      setBusyRequestId(null);
    }
  };

  const onDecline = async (friendshipId: string) => {
    setBusyRequestId(friendshipId);
    try {
      await declineFriendshipRequest(friendshipId);
      await loadData();
    } finally {
      setBusyRequestId(null);
    }
  };

  const onTogglePin = (friend: FriendListItem) => {
    setPinnedConversationIds((prev) => {
      const next = togglePinnedConversationId(prev, friend.conversationId);
      persistPinnedIds(next);
      return next;
    });
  };

  const onSetReminder = (friend: FriendListItem) => {
    const current = reminderDaysByConversationId[friend.conversationId] || 7;
    const raw = window.prompt(
      `Set reconnect reminder in days for ${friend.displayName} (1-365):`,
      String(current)
    );
    if (raw === null) return;
    const parsed = Number.parseInt(raw.trim(), 10);
    if (!Number.isFinite(parsed) || parsed < 1 || parsed > 365) {
      window.alert("Please enter a whole number between 1 and 365.");
      return;
    }

    setReminderDaysByConversationId((prev) => {
      const next = setReminderDaysForConversation(prev, friend.conversationId, parsed);
      persistReminderDays(next);
      return next;
    });
  };

  const onClearReminder = (friend: FriendListItem) => {
    setReminderDaysByConversationId((prev) => {
      const next = clearReminderForConversation(prev, friend.conversationId);
      persistReminderDays(next);
      return next;
    });
  };

  const isReminderDue = useCallback(
    (friend: FriendListItem): boolean => {
      const reminderDays = reminderDaysByConversationId[friend.conversationId];
      return isReconnectReminderDue(friend.lastInteractionAt, reminderDays);
    },
    [reminderDaysByConversationId]
  );

  return (
    <main
      className="page"
      style={{
        alignItems: "stretch",
        minHeight: "calc(100dvh - 74px - env(safe-area-inset-bottom))",
        height: "calc(100dvh - 74px - env(safe-area-inset-bottom))",
        padding: "8px 0 0",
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
          gap: 6,
        }}
      >
        <header
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 10,
            marginBottom: activeFriend ? 2 : 6,
            padding: "0 14px 8px",
            borderBottom: "1px solid rgba(255,255,255,0.1)",
          }}
        >
          {activeFriend ? (
            <>
              <button
                type="button"
                onClick={() => setActiveFriend(null)}
                style={backButtonStyle}
              >
                ← Back
              </button>
              <div style={{ minWidth: 0 }}>
                <h1 style={{ margin: 0, fontSize: 18 }}>{activeFriend.displayName}</h1>
                <p style={{ margin: "3px 0 0 0", color: "#94a3b8", fontSize: 12 }}>
                  Direct message
                </p>
              </div>
            </>
          ) : (
            <div>
              <h1 style={{ margin: 0, fontSize: 16 }}>Friends</h1>
              <p style={{ margin: 0, color: "#94a3b8", fontSize: 13 }}>
                {acceptedList.length} friends
              </p>
            </div>
          )}
        </header>

        {error ? (
          <p
            style={{
              margin: "0 14px 8px",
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

        {activeFriend ? (
          <div style={{ minHeight: 0, flex: 1, padding: "0 10px 0" }}>
            <ChatScreen
              conversationId={activeFriend.conversationId}
              communityId={membership?.communityId}
              friendshipId={activeFriend.friendshipId}
              title={`Chat with ${activeFriend.displayName}`}
              showHeader={false}
              fullHeight
              compactLayout
            />
          </div>
        ) : loading ? (
          <p style={{ color: "#94a3b8", margin: "0 14px" }}>Loading friends...</p>
        ) : (
          <FriendsList
            friends={acceptedList}
            pendingRequests={pendingList}
            onAccept={onAccept}
            onDecline={onDecline}
            onOpenChat={setActiveFriend}
            busyRequestId={busyRequestId}
            reminderDaysByConversationId={reminderDaysByConversationId}
            isReminderDue={isReminderDue}
            onTogglePin={onTogglePin}
            onSetReminder={onSetReminder}
            onClearReminder={onClearReminder}
          />
        )}
      </section>
    </main>
  );
}

const backButtonStyle: React.CSSProperties = {
  border: "1px solid rgba(255,255,255,0.2)",
  borderRadius: 8,
  background: "transparent",
  color: "#5eb3f8",
  padding: "8px 10px",
  cursor: "pointer",
  fontSize: 13,
};

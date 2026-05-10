"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import ChatScreen from "@/components/chat/ChatScreen";
import {
  buildDmConversationId,
  type ProfileSummary,
} from "@/components/friends/friendListMapping";
import { requestFriendship } from "@/components/friends/friendshipMutations";
import {
  dedupeFriendshipsByPair,
  getFriendshipPairKey,
} from "@/components/friends/friendshipState";
import GroupList from "@/components/groups/GroupList";
import {
  getInitialSelectedGroupId,
  normalizePastGroups,
  selectGroupById,
  type ShuffleGroupSummary,
} from "@/components/groups/groupSelectionState";
import { useAuth } from "@/lib/auth/AuthContext";
import { databases, Query } from "@/lib/appwrite";
import {
  DATABASE_ID,
  FRIENDSHIPS_COLLECTION_ID,
  PROFILES_COLLECTION_ID,
  SHUFFLE_GROUPS_COLLECTION_ID,
} from "@/lib/collections";

const initials = (value: string): string => {
  const trimmed = value.trim();
  return trimmed ? trimmed.charAt(0).toUpperCase() : "?";
};

const VIEWPORT_WITH_TABS_HEIGHT = "calc(100dvh - 74px - env(safe-area-inset-bottom))";

type FriendStatus = "accepted" | "pending";
type MemberFriendStatus = "self" | "none" | FriendStatus;

export default function GroupsPage() {
  const router = useRouter();
  const { user, membership } = useAuth();
  const [activeGroup, setActiveGroup] = useState<ShuffleGroupSummary | null>(null);
  const [pastGroups, setPastGroups] = useState<ShuffleGroupSummary[]>([]);
  const [profilesById, setProfilesById] = useState<Record<string, ProfileSummary>>({});
  const [friendStatuses, setFriendStatuses] = useState<Record<string, FriendStatus>>({});
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);
  const [memberListOpen, setMemberListOpen] = useState(false);
  const [showPastGroups, setShowPastGroups] = useState(false);
  const [requestingMemberId, setRequestingMemberId] = useState<string | null>(null);
  const [friendActionError, setFriendActionError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    if (!user?.$id || !membership?.communityId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);

    try {
      const [activeResponse, pastResponse, asAAccepted, asAPending, asBAccepted, asBPending] =
        await Promise.all([
        databases.listDocuments(DATABASE_ID, SHUFFLE_GROUPS_COLLECTION_ID, [
          Query.equal("communityId", membership.communityId),
          Query.equal("active", true),
          Query.contains("members", user.$id),
          Query.limit(1),
        ]),
        databases.listDocuments(DATABASE_ID, SHUFFLE_GROUPS_COLLECTION_ID, [
          Query.equal("communityId", membership.communityId),
          Query.equal("active", false),
          Query.contains("members", user.$id),
          Query.orderDesc("$createdAt"),
          Query.limit(20),
        ]),
        databases.listDocuments(DATABASE_ID, FRIENDSHIPS_COLLECTION_ID, [
          Query.equal("userA", user.$id),
          Query.equal("status", "accepted"),
          Query.limit(200),
        ]),
        databases.listDocuments(DATABASE_ID, FRIENDSHIPS_COLLECTION_ID, [
          Query.equal("userA", user.$id),
          Query.equal("status", "pending"),
          Query.limit(200),
        ]),
        databases.listDocuments(DATABASE_ID, FRIENDSHIPS_COLLECTION_ID, [
          Query.equal("userB", user.$id),
          Query.equal("status", "accepted"),
          Query.limit(200),
        ]),
        databases.listDocuments(DATABASE_ID, FRIENDSHIPS_COLLECTION_ID, [
          Query.equal("userB", user.$id),
          Query.equal("status", "pending"),
          Query.limit(200),
        ]),
      ]);

      const nextActive =
        ((activeResponse.documents?.[0] || null) as unknown as ShuffleGroupSummary | null) ||
        null;
      const nextPast = normalizePastGroups(
        pastResponse.documents as unknown as ShuffleGroupSummary[]
      );

      setActiveGroup(nextActive);
      setPastGroups(nextPast);

      const defaultSelectedId = getInitialSelectedGroupId({
        activeGroup: nextActive,
        pastGroups: nextPast,
      });
      setSelectedGroupId((prev) => prev || defaultSelectedId);

      const memberIds = new Set<string>();
      if (nextActive?.members) {
        for (const id of nextActive.members) memberIds.add(id);
      }
      for (const group of nextPast) {
        for (const id of group.members || []) memberIds.add(id);
      }

      const profileEntries = await Promise.all(
        Array.from(memberIds).map(async (id) => {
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

      const statusMap: Record<string, FriendStatus> = {};
      const friendshipDocs = dedupeFriendshipsByPair([
        ...((asAAccepted.documents as unknown) as Array<{
          $id: string;
          userA: string;
          userB: string;
          status: FriendStatus;
        }>),
        ...((asAPending.documents as unknown) as Array<{
          $id: string;
          userA: string;
          userB: string;
          status: FriendStatus;
        }>),
        ...((asBAccepted.documents as unknown) as Array<{
          $id: string;
          userA: string;
          userB: string;
          status: FriendStatus;
        }>),
        ...((asBPending.documents as unknown) as Array<{
          $id: string;
          userA: string;
          userB: string;
          status: FriendStatus;
        }>),
      ]);
      for (const doc of friendshipDocs) {
        statusMap[getFriendshipPairKey(doc.userA, doc.userB)] = doc.status as FriendStatus;
      }
      setFriendStatuses(statusMap);
    } catch (loadError) {
      const message =
        (loadError as { message?: string })?.message || "Failed to load groups.";
      setError(message);
      setActiveGroup(null);
      setPastGroups([]);
      setProfilesById({});
      setFriendStatuses({});
      setSelectedGroupId(null);
    } finally {
      setLoading(false);
    }
  }, [user?.$id, membership?.communityId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const selectedGroup = useMemo(() => {
    return selectGroupById(selectedGroupId, activeGroup, pastGroups);
  }, [selectedGroupId, activeGroup, pastGroups]);

  const memberIds = selectedGroup?.members || [];

  useEffect(() => {
    setMemberListOpen(false);
  }, [selectedGroupId]);

  const getMemberFriendStatus = useCallback(
    (memberId: string): MemberFriendStatus => {
      if (!user?.$id) return "none";
      if (memberId === user.$id) return "self";
      return friendStatuses[getFriendshipPairKey(user.$id, memberId)] || "none";
    },
    [friendStatuses, user?.$id]
  );

  const onSendFriendRequest = async (memberId: string) => {
    if (!user?.$id || memberId === user.$id) return;
    const status = getMemberFriendStatus(memberId);
    if (status === "accepted" || status === "pending") return;

    setRequestingMemberId(memberId);
    setFriendActionError(null);
    try {
      const nextStatus = await requestFriendship({
        currentUserId: user.$id,
        targetUserId: memberId,
      });
      setFriendStatuses((prev) => ({
        ...prev,
        [getFriendshipPairKey(user.$id, memberId)]: nextStatus,
      }));
    } catch (friendError) {
      const message =
        (friendError as { message?: string })?.message ||
        "Failed to send friend request.";
      setFriendActionError(message);
    } finally {
      setRequestingMemberId(null);
    }
  };

  const onOpenDirectMessage = (memberId: string) => {
    if (!user?.$id || memberId === user.$id) return;
    router.push(`/chat/${buildDmConversationId(user.$id, memberId)}`);
  };

  if (memberListOpen && selectedGroup) {
    return (
      <main className="page" style={groupPageMainStyle}>
        <section
          className="card"
          style={{
            width: "min(860px, 100%)",
            margin: "0 auto",
            height: "100%",
            display: "grid",
            gridTemplateRows: "auto auto minmax(0, 1fr)",
            gap: 10,
            padding: 14,
          }}
        >
          <header
            style={{
              display: "grid",
              gridTemplateColumns: "auto 1fr auto",
              alignItems: "center",
              gap: 8,
              borderBottom: "1px solid rgba(255,255,255,0.1)",
              paddingBottom: 10,
            }}
          >
            <button type="button" onClick={() => setMemberListOpen(false)} style={backButtonStyle}>
              ← Back
            </button>
            <h1 style={{ margin: 0, textAlign: "center", fontSize: 18 }}>Group Members</h1>
            <div />
          </header>

          <p style={{ margin: 0, color: "#94a3b8", fontSize: 13 }}>
            {memberIds.length} members
            {selectedGroup.roundNumber ? ` • Shuffle #${selectedGroup.roundNumber}` : ""}
          </p>

          {friendActionError ? (
            <p
              style={{
                margin: 0,
                color: "#fecaca",
                background: "rgba(239,68,68,0.1)",
                border: "1px solid rgba(239,68,68,0.35)",
                borderRadius: 8,
                padding: "7px 9px",
                fontSize: 12,
              }}
            >
              {friendActionError}
            </p>
          ) : null}

          <div style={{ display: "grid", gap: 8, overflowY: "auto", paddingRight: 2 }}>
            {memberIds.map((memberId) => {
              const profile = profilesById[memberId];
              const displayName = profile?.displayName || "Unknown User";
              const isSelf = memberId === user?.$id;
              const avatarUrl = profile?.avatarUrl || "";
              const status = getMemberFriendStatus(memberId);

              return (
                <div
                  key={memberId}
                  role="button"
                  tabIndex={0}
                  onClick={() => router.push(`/profile?userId=${memberId}&from=groups`)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      router.push(`/profile?userId=${memberId}&from=groups`);
                    }
                  }}
                  style={memberRowStyle}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0, flex: 1 }}>
                    {avatarUrl ? (
                      <img
                        src={avatarUrl}
                        alt={`${displayName} avatar`}
                        style={memberAvatarStyle}
                      />
                    ) : (
                      <div style={memberFallbackAvatarStyle}>{initials(displayName)}</div>
                    )}

                    <div style={{ minWidth: 0, flex: 1 }}>
                      <p
                        style={{
                          margin: 0,
                          color: "white",
                          fontSize: 15,
                          fontWeight: 600,
                          whiteSpace: "nowrap",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                        }}
                      >
                        {displayName}
                      </p>
                      <p style={{ margin: "2px 0 0 0", color: "#94a3b8", fontSize: 12 }}>
                        {isSelf ? "This is you" : "Member"}
                      </p>
                    </div>
                  </div>

                  {!isSelf ? (
                    <button
                      type="button"
                      onClick={(event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        if (status === "accepted") {
                          onOpenDirectMessage(memberId);
                          return;
                        }
                        void onSendFriendRequest(memberId);
                      }}
                      disabled={status === "pending" || requestingMemberId === memberId}
                      style={{
                        ...memberActionButtonStyle,
                        background:
                          status === "accepted"
                            ? "#01294D"
                            : status === "pending"
                              ? "rgba(148,163,184,0.15)"
                              : "#0ea5e9",
                        borderColor:
                          status === "accepted"
                            ? "rgba(94,179,248,0.4)"
                            : status === "pending"
                              ? "rgba(148,163,184,0.35)"
                              : "rgba(14,165,233,0.5)",
                        color: status === "pending" ? "#94a3b8" : "white",
                        cursor:
                          status === "pending" || requestingMemberId === memberId
                            ? "not-allowed"
                            : "pointer",
                      }}
                      aria-label={
                        status === "accepted"
                          ? `DM ${displayName}`
                          : `Add friend request for ${displayName}`
                      }
                    >
                      {requestingMemberId === memberId
                        ? "..."
                        : status === "accepted"
                          ? "DM"
                          : status === "pending"
                            ? "Pending"
                            : "Add Friend"}
                    </button>
                  ) : null}
                </div>
              );
            })}
          </div>
        </section>
      </main>
    );
  }

  return (
    <main className="page" style={groupPageMainStyle}>
      <section
        style={{
          width: "min(900px, 100%)",
          margin: "0 auto",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          gap: 8,
          padding: "6px 6px 0",
          minHeight: 0,
        }}
      >
        <header
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 8,
          }}
        >
          <div>
            <h1
              style={{
                margin: 0,
                fontSize: 16,
                lineHeight: 1.2,
                fontWeight: 700,
              }}
            >
              {selectedGroup?.roundNumber ? `Shuffle Group #${selectedGroup.roundNumber}` : "My Group"}
            </h1>
            <p style={{ margin: "2px 0 0 0", color: "#94a3b8", fontSize: 11 }}>
              {selectedGroup?.members?.length
                ? `${selectedGroup.members.length} members`
                : "No active group selected"}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowPastGroups((prev) => !prev)}
            style={secondaryButtonStyle}
          >
            {showPastGroups ? "Hide" : "Past groups"}
          </button>
        </header>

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

        {loading ? (
          <p style={{ color: "#94a3b8", margin: 0 }}>Loading groups...</p>
        ) : (
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: 8,
              minHeight: 0,
              flex: 1,
            }}
          >
            {showPastGroups ? (
              <div style={{ maxHeight: 150, overflowY: "auto", paddingRight: 2 }}>
                <GroupList
                  activeGroup={activeGroup}
                  pastGroups={pastGroups}
                  selectedGroupId={selectedGroupId}
                  onSelect={setSelectedGroupId}
                />
              </div>
            ) : null}

            {selectedGroup ? (
              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  gap: 8,
                  minHeight: 0,
                  flex: 1,
                }}
              >
                <button
                  type="button"
                  onClick={() => setMemberListOpen(true)}
                  style={membersBannerStyle}
                >
                  <div style={{ textAlign: "left" }}>
                    <p style={{ margin: 0, fontSize: 13, fontWeight: 600 }}>Members</p>
                    <p style={{ margin: "1px 0 0 0", color: "#94a3b8", fontSize: 11 }}>
                      Tap to view member list
                    </p>
                  </div>
                  <span style={{ fontWeight: 700, fontSize: 16 }}>{memberIds.length}</span>
                </button>

                <div style={{ minHeight: 0, flex: 1 }}>
                  <ChatScreen
                    conversationId={selectedGroup.$id}
                    communityId={membership?.communityId}
                    title={`Group Chat${selectedGroup.roundNumber ? ` #${selectedGroup.roundNumber}` : ""}`}
                    showHeader={false}
                    fullHeight
                    compactLayout
                    showSenderMetaForIncoming
                  />
                </div>
              </div>
            ) : (
              <p style={{ color: "#94a3b8", margin: 0 }}>
                No group available yet. Check again after the next shuffle.
              </p>
            )}
          </div>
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
  padding: "7px 10px",
  cursor: "pointer",
  fontSize: 12,
};

const groupPageMainStyle: React.CSSProperties = {
  minHeight: VIEWPORT_WITH_TABS_HEIGHT,
  height: VIEWPORT_WITH_TABS_HEIGHT,
  alignItems: "stretch",
  justifyContent: "flex-start",
  padding: "10px 10px 0",
  overflow: "hidden",
};

const secondaryButtonStyle: React.CSSProperties = {
  borderRadius: 999,
  border: "1px solid rgba(255,255,255,0.2)",
  background: "rgba(1,41,77,0.35)",
  color: "#dbeafe",
  padding: "5px 9px",
  cursor: "pointer",
  fontSize: 11,
  lineHeight: 1.1,
};

const membersBannerStyle: React.CSSProperties = {
  background: "rgba(5,12,25,0.7)",
  border: "1px solid rgba(255,255,255,0.15)",
  borderRadius: 10,
  padding: "6px 10px",
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  color: "white",
  cursor: "pointer",
};

const memberRowStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 8,
  background: "#050C19",
  border: "1px solid rgba(255,255,255,0.1)",
  borderRadius: 12,
  padding: "8px 10px",
  minHeight: 62,
  cursor: "pointer",
};

const memberAvatarStyle: React.CSSProperties = {
  width: 38,
  height: 38,
  borderRadius: 999,
  border: "1px solid rgba(255,255,255,0.2)",
  objectFit: "cover",
  flexShrink: 0,
};

const memberFallbackAvatarStyle: React.CSSProperties = {
  width: 38,
  height: 38,
  borderRadius: 999,
  display: "grid",
  placeItems: "center",
  background: "#01294D",
  color: "#5eb3f8",
  fontWeight: 700,
  fontSize: 16,
  border: "1px solid rgba(94,179,248,0.3)",
  flexShrink: 0,
};

const memberActionButtonStyle: React.CSSProperties = {
  borderRadius: 10,
  border: "1px solid transparent",
  padding: "7px 10px",
  fontSize: 12,
  fontWeight: 600,
  minWidth: 92,
  textAlign: "center",
};

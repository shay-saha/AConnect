import React, { useState, useEffect, useCallback } from "react";
import { View, Text, ActivityIndicator, TouchableOpacity, ScrollView, Alert, BackHandler, Platform } from "react-native";
import { useAuth } from "../lib/AuthContext";
import {
  databases,
  storage,
  DATABASE_ID,
  SHUFFLE_GROUPS_COLLECTION_ID,
  FRIENDSHIPS_COLLECTION_ID,
  STORAGE_BUCKET_ID,
  COMMUNITIES_COLLECTION_ID,
} from "../lib/appwrite";
import { Query } from "react-native-appwrite";
import ChatScreen from "./ChatScreen";
import ProfileViewerScreen from "./ProfileViewerScreen";
import { ShuffleClock } from "../components/ShuffleClock";
import {
  dedupeFriendshipsByPair,
  getFriendshipPairKey,
} from "./utils/friendshipState";
import {
  cancelPendingFriendshipForPair,
  requestFriendship,
} from "./utils/friendshipMutations";
import { events } from "../lib/events";
import { getBlockedUsers } from "../services/blocking";
import ProfileAvatar from "../components/ProfileAvatar";


interface ShuffleGroup {
  $id: string;
  communityId: string;
  active: boolean;
  members: string[];
  roundNumber: number;
}

interface Profile {
  $id: string;
  displayName: string;
  avatarUrl?: string | null;
  status?: string | null;
}

interface Community {
  lastShuffleAt?: string;
  shuffleIntervalDays?: number;
  shuffleEnabled: boolean;
  name: string;
}

interface MyGroupScreenProps {
  onOpenPost?: (postId: string) => void;
  isFocused?: boolean;
}

/** Shows the current shuffle group, past groups, and member actions for direct connection. */
export default function MyGroupScreen({ onOpenPost, isFocused = true }: MyGroupScreenProps) {
  const { user, membership } = useAuth();
  const [community, setCommunity] = useState<Community | null>(null);
  const [group, setGroup] = useState<ShuffleGroup | null>(null);
  const [pastGroups, setPastGroups] = useState<ShuffleGroup[]>([]);
  const [selectedHistoryGroup, setSelectedHistoryGroup] = useState<ShuffleGroup | null>(null);
  const [loading, setLoading] = useState(true);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [profiles, setProfiles] = useState<Record<string, Profile>>({});
  const [friendStatuses, setFriendStatuses] = useState<Record<string, "accepted" | "pending">>({});
  const [blockedUserIds, setBlockedUserIds] = useState<Set<string>>(new Set());
  const [requestingId, setRequestingId] = useState<string | null>(null);
  const [historyMode, setHistoryMode] = useState(false);
  const [memberListGroup, setMemberListGroup] = useState<ShuffleGroup | null>(null);
  const [viewingProfileId, setViewingProfileId] = useState<string | null>(null);
  const [activeDmUserId, setActiveDmUserId] = useState<string | null>(null);

  useEffect(() => {
    if (Platform.OS !== "android" || !isFocused) return;

    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      if (activeDmUserId) {
        setActiveDmUserId(null);
        return true;
      }
      if (viewingProfileId) {
        setViewingProfileId(null);
        return true;
      }
      if (memberListGroup) {
        setMemberListGroup(null);
        return true;
      }
      if (historyMode && selectedHistoryGroup) {
        setSelectedHistoryGroup(null);
        return true;
      }
      if (historyMode) {
        setHistoryMode(false);
        return true;
      }
      return false;
    });

    return () => subscription.remove();
  }, [activeDmUserId, historyMode, isFocused, memberListGroup, selectedHistoryGroup, viewingProfileId]);

  /** Builds a stable DM conversation id from two member ids. */
  const generateConversationId = (a: string, b: string) => `dm_${[a, b].sort().join("_")}`;

  /** Resolves stored avatar values into displayable remote URLs. */
  const getAvatarUrl = (avatarUrl?: string | null): string | null => {
    if (!avatarUrl) return null;
    if (avatarUrl.startsWith("http")) return avatarUrl;
    try {
      return storage.getFileViewURL(STORAGE_BUCKET_ID, avatarUrl).toString();
    } catch {
      return null;
    }
  };

  /** Loads profile documents for any group members not already cached locally. */
  const fetchProfiles = useCallback(
    async (ids: string[]) => {
      const missing = ids.filter((id) => !profiles[id]);
      if (missing.length === 0) return;

      const nextProfiles: Record<string, Profile> = { ...profiles };

      for (const id of missing) {
        try {
          const profileDoc = await databases.getDocument(DATABASE_ID, "profiles", id);
          nextProfiles[id] = profileDoc as unknown as Profile;
        } catch (err) {
          nextProfiles[id] = { $id: id, displayName: "Unknown User" };
        }
      }

      setProfiles(nextProfiles);
    },
    [profiles]
  );

  /** Loads current friendship states so member actions can be labeled correctly. */
  const fetchFriendStatuses = useCallback(async () => {
    if (!user) return;

    try {
      const [asAAccepted, asAPending, asBAccepted] = await Promise.all([
        databases.listDocuments(DATABASE_ID, FRIENDSHIPS_COLLECTION_ID, [
          Query.equal("userA", user.$id),
          Query.equal("status", "accepted"),
        ]),
        databases.listDocuments(DATABASE_ID, FRIENDSHIPS_COLLECTION_ID, [
          Query.equal("userA", user.$id),
          Query.equal("status", "pending"),
        ]),
        databases.listDocuments(DATABASE_ID, FRIENDSHIPS_COLLECTION_ID, [
          Query.equal("userB", user.$id),
          Query.equal("status", "accepted"),
        ]),
      ]);

      const map: Record<string, "accepted" | "pending"> = {};
      const all = dedupeFriendshipsByPair([
        ...(asAAccepted.documents as any[]),
        ...(asAPending.documents as any[]),
        ...(asBAccepted.documents as any[]),
      ]);
      for (const doc of all) {
        map[getFriendshipPairKey(doc.userA, doc.userB)] = doc.status as "accepted" | "pending";
      }
      setFriendStatuses(map);
    } catch (err) {
      console.warn("Failed to fetch friendships", err);
    }
  }, [user]);

  /** Fetches the active shuffle group for the signed-in member. */
  const fetchGroup = useCallback(async () => {
    if (!user || !membership) {
      setLoading(false);
      return;
    }

    try {
      const response = await databases.listDocuments(
        DATABASE_ID,
        SHUFFLE_GROUPS_COLLECTION_ID,
        [
          Query.equal("communityId", membership.communityId),
          Query.equal("active", true),
          Query.contains("members", user.$id),
        ]
      );

      if (response.documents.length > 0) {
        const activeGroup = response.documents[0] as unknown as ShuffleGroup;
        setGroup(activeGroup);
        fetchProfiles(activeGroup.members || []);
      } else {
        setGroup(null);
      }
    } catch (error) {
      console.error("Error fetching group:", error);
      setGroup(null);
    } finally {
      setLoading(false);
    }
  }, [user, membership, fetchProfiles]);

  /** Retrieves the set of users blocked by the current member. */
  const fetchBlockedUserIds = useCallback(async () => {
    if (!user) return;

    try {
      const result = await getBlockedUsers(user.$id);
      if (!result.success || !result.data) {
        return;
      }

      const blockedIds = new Set<string>(
        (result.data.blocks || [])
          .map((block: any) => String(block?.blockedUserId || ""))
          .filter(Boolean)
      );

      setBlockedUserIds(blockedIds);
    } catch (error) {
      console.warn("Failed to fetch blocked users", error);
    }
  }, [user]);

  useEffect(() => {
    fetchGroup();
    fetchFriendStatuses();
    fetchBlockedUserIds();
  }, [fetchGroup, fetchFriendStatuses, fetchBlockedUserIds]);

  useEffect(() => {
    return events.onFriendshipsChanged(() => {
      void fetchFriendStatuses();
      void fetchBlockedUserIds();
    });
  }, [fetchBlockedUserIds, fetchFriendStatuses]);

  useEffect(() => {
    const fetchPastGroups = async () => {
      if (!user || !membership) return;
      setHistoryLoading(true);
      try {
        const response = await databases.listDocuments(
          DATABASE_ID,
          SHUFFLE_GROUPS_COLLECTION_ID,
          [
            Query.equal("communityId", membership.communityId),
            Query.equal("active", false),
            Query.contains("members", user.$id),
            Query.orderDesc("$createdAt"),
            Query.limit(20),
          ]
        );
        setPastGroups(response.documents as unknown as ShuffleGroup[]);
      } catch (err) {
        console.error("Error fetching past groups:", err);
        setPastGroups([]);
      } finally {
        setHistoryLoading(false);
      }
    };

    fetchPastGroups();
  }, [user, membership]);

  /** Returns the current relationship label for a member in the visible group. */
  const getStatusForMember = (memberId: string) => {
    if (!user) return "";
    if (memberId === user.$id) return "you";
    const status = friendStatuses[getFriendshipPairKey(user.$id, memberId)];
    return status || "none";
  };

  /** Syncs local friendship badges after a profile action changes state. */
  const handleFriendshipStatusChange = useCallback(
    (targetUserId: string, status: "none" | "pending" | "accepted") => {
      if (!user) return;

      const pairKey = getFriendshipPairKey(user.$id, targetUserId);
      setFriendStatuses((prev) => {
        if (status === "none") {
          const next = { ...prev };
          delete next[pairKey];
          return next;
        }

        return {
          ...prev,
          [pairKey]: status,
        };
      });
    },
    [user]
  );

  /** Closes the profile viewer and refreshes relationship state. */
  const handleProfileBack = useCallback(() => {
    setViewingProfileId(null);
    void fetchFriendStatuses();
    void fetchBlockedUserIds();
  }, [fetchBlockedUserIds, fetchFriendStatuses]);

  /** Sends a friend request to a member from the current shuffle group. */
  const sendFriendRequest = async (memberId: string) => {
    if (!user || memberId === user.$id) return;
    const status = getStatusForMember(memberId);
    if (status === "accepted" || status === "pending") return;

    setRequestingId(memberId);
    try {
      const newStatus = await requestFriendship({
        currentUserId: user.$id,
        targetUserId: memberId
      });

      setFriendStatuses((prev) => ({
        ...prev,
        [getFriendshipPairKey(user.$id, memberId)]: newStatus
      }));
    } catch (err: any) {
      console.error("Failed to send friend request", err);
      if (err.message?.includes("blocked") || err.message?.includes("blocking")) {
        Alert.alert(
          "Cannot Send Request",
          err.message
        );
      } else {
        Alert.alert("Couldn't send request", err.message || "Please try again.");
      }
    } finally {
      setRequestingId(null);
    }
  };

  /** Cancels a pending outbound friend request for a group member. */
  const cancelFriendRequest = async (memberId: string) => {
    if (!user || memberId === user.$id) return;
    if (getStatusForMember(memberId) !== "pending") return;

    setRequestingId(memberId);
    try {
      await cancelPendingFriendshipForPair({
        currentUserId: user.$id,
        targetUserId: memberId,
      });

      setFriendStatuses((prev) => {
        const next = { ...prev };
        delete next[getFriendshipPairKey(user.$id, memberId)];
        return next;
      });
    } catch (err: any) {
      console.error("Failed to cancel friend request", err);
      Alert.alert("Couldn't cancel request", err?.message || "Please try again.");
    } finally {
      setRequestingId(null);
    }
  };

  /** Decides whether tapping a member should open chat, cancel, or create a request. */
  const handleMemberAction = useCallback(
    (memberId: string) => {
      if (!user || memberId === user.$id) return;

      const status = getStatusForMember(memberId);
      if (status === "accepted") {
        setActiveDmUserId(memberId);
        return;
      }

      if (status === "pending") {
        Alert.alert(
          "Cancel Friend Request",
          "Do you want to cancel this pending friend request?",
          [
            { text: "Keep", style: "cancel" },
            {
              text: "Cancel Request",
              style: "destructive",
              onPress: () => {
                void cancelFriendRequest(memberId);
              },
            },
          ]
        );
        return;
      }

      void sendFriendRequest(memberId);
    },
    [user, getStatusForMember]
  );

  /** Loads shuffle timing settings for the current community. */
  const fetchCommunity = useCallback(async () => {
    if (!membership?.communityId) return;
    
    try {
      const doc = await databases.getDocument(
        DATABASE_ID,
        COMMUNITIES_COLLECTION_ID,
        membership.communityId
      );
      setCommunity({
        lastShuffleAt: doc.lastShuffleAt,
        shuffleIntervalDays: doc.shuffleIntervalDays,
        shuffleEnabled: doc.shuffleEnabled !== false,
        name: doc.name,
      });
    } catch (err) {
      console.error("Error fetching community:", err);
    }
  }, [membership?.communityId]);

  useEffect(() => {
    fetchCommunity();
  }, [fetchCommunity]);

  useEffect(() => {
    if (!isFocused) {
      setHistoryMode(false);
      setSelectedHistoryGroup(null);
      setMemberListGroup(null);
      setViewingProfileId(null);
      setActiveDmUserId(null);
    }
  }, [isFocused]);

  /** Renders the tappable roster for a shuffle group member list. */
  const renderMemberList = (memberIds: string[]) => (
    <View className="mt-4">
      <Text className="text-slate-400 text-sm mb-2">Group members</Text>
      <View className="gap-2">
        {memberIds.map((id) => {
          const profile = profiles[id];
          const avatarUrl = getAvatarUrl(profile?.avatarUrl);
          const status = getStatusForMember(id);
          const isSelf = status === "you";
          const isBlocked = blockedUserIds.has(id);
          const label =
            isBlocked
              ? "Blocked"
              : status === "accepted"
              ? "Send Message"
              : status === "pending"
                ? "Pending"
                : isSelf
                  ? "You"
                  : "Add Friend";

          return (
            <TouchableOpacity
              key={id}
              onPress={() => setViewingProfileId(id)}
              className="flex-row items-center justify-between bg-[#050C19] border border-white/10 rounded-xl px-4 py-3"
              activeOpacity={0.7}
            >
	              {/* Avatar */}
	              <View className="flex-row items-center flex-1">
	                <ProfileAvatar
	                  avatarUrl={avatarUrl}
	                  displayName={profile?.displayName}
	                  status={profile?.status}
	                  size={40}
	                  containerClassName="mr-3"
	                />
	                <View className="flex-1">
	                  <Text className="text-white font-medium">{profile?.displayName || "Unknown User"}</Text>
	                  <Text className="text-slate-500 text-xs">{isSelf ? "This is you" : "Member"}</Text>
                </View>
              </View>
              {!isSelf && (
                <TouchableOpacity
                  onPress={(e) => {
                    e.stopPropagation();
                    handleMemberAction(id);
                  }}
                  disabled={isBlocked || status === "pending" || requestingId === id}
                  className={`px-3 py-2 rounded-lg ${isBlocked
                    ? "bg-red-500/10 border border-red-500/30"
                    : status === "accepted"
                    ? "bg-[#01294D]"
                    : status === "pending"
                      ? "bg-white/5"
                      : "bg-[#01294D]"
                    }`}
                >
                  <Text className={`${isBlocked ? "text-red-200" : "text-white"} text-sm`}>
                    {requestingId === id ? "..." : label}
                  </Text>
                </TouchableOpacity>
              )}
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );

  if (loading) {
    return (
      <View className="flex-1 bg-[#000814] items-center justify-center">
        <ActivityIndicator size="large" color="#5eb3f8" />
      </View>
    );
  }

  if (activeDmUserId && user) {
    const conversationId = generateConversationId(user.$id, activeDmUserId);
    const dmProfile = profiles[activeDmUserId];
    const avatarUrl = getAvatarUrl(dmProfile?.avatarUrl);

    return (
      <View className="flex-1 bg-[#000814]">
        <View className="bg-[#050C19] border-b border-white/10 px-4 pt-12 pb-4 flex-row items-center">
          <TouchableOpacity onPress={() => setActiveDmUserId(null)}>
            <Text className="text-[#5eb3f8] text-lg">← Back</Text>
          </TouchableOpacity>
	          <View className="flex-row items-center ml-3 flex-1">
	            <ProfileAvatar
	              avatarUrl={avatarUrl}
	              displayName={dmProfile?.displayName}
	              status={dmProfile?.status}
	              size={36}
	              containerClassName="mr-3"
	            />
	            <Text className="text-white font-bold text-lg" numberOfLines={1}>
	              {dmProfile?.displayName || "Direct Message"}
	            </Text>
          </View>
        </View>
        <ChatScreen
          conversationId={conversationId}
          communityId={membership?.communityId}
          onOpenPost={onOpenPost}
        />
      </View>
    );
  }

  if (viewingProfileId) {
    return (
      <ProfileViewerScreen
        userId={viewingProfileId}
        onBack={handleProfileBack}
        onFriendshipStatusChange={handleFriendshipStatusChange}
        onMessage={(targetUserId) => {
          if (!user || targetUserId === user.$id) {
            Alert.alert("Can't send message", "Select another member to start a direct message.");
            return;
          }
          setActiveDmUserId(targetUserId);
        }}
      />
    );
  }

  if (memberListGroup) {
    const memberIds = memberListGroup.members || [];
    fetchProfiles(memberIds);

    return (
      <View className="flex-1 bg-[#000814]">
        <View className="bg-[#050C19] border-b border-white/10 px-4 pt-12 pb-4 flex-row items-center justify-between">
          <TouchableOpacity onPress={() => setMemberListGroup(null)}>
            <Text className="text-[#5eb3f8] text-lg">← Back</Text>
          </TouchableOpacity>
          <Text className="text-white font-bold text-lg">Group Members</Text>
          <View style={{ width: 40 }} />
        </View>

        <View className="flex-1" style={{ padding: 16 }}>
          <Text className="text-slate-400 text-sm mb-3">
            {memberIds.length} members{memberListGroup.roundNumber ? ` • Shuffle #${memberListGroup.roundNumber}` : ""}
          </Text>
          <ScrollView showsVerticalScrollIndicator={false}>{renderMemberList(memberIds)}</ScrollView>
        </View>
      </View>
    );
  }

  if (!group) {
    return (
      <View className="flex-1 bg-[#000814] items-center justify-center px-6">
        <View className="bg-[#050C19] border border-white/10 rounded-2xl p-8 items-center">
          <Text className="text-4xl mb-4">🎲</Text>
          <Text className="text-white text-xl font-semibold text-center mb-2">Waiting for Next Shuffle</Text>
          <Text className="text-slate-400 text-center">
            You'll be matched with other members soon.{"\n"}
            Check back after the next shuffle round!
          </Text>
          <TouchableOpacity
            onPress={() => setHistoryMode(true)}
            className="mt-4 bg-[#01294D] px-4 py-2 rounded-xl"
            disabled={historyLoading || pastGroups.length === 0}
          >
            <Text className="text-white">{historyLoading ? "Loading history..." : "View past groups"}</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  if (historyMode) {
    if (selectedHistoryGroup) {
      const memberIds = selectedHistoryGroup.members || [];
      fetchProfiles(memberIds);
      return (
        <View className="flex-1 bg-[#000814]">
          <View className="bg-[#050C19] border-b border-white/10 px-4 pt-12 pb-4 flex-row items-center justify-between">
            <TouchableOpacity onPress={() => setSelectedHistoryGroup(null)}>
              <Text className="text-[#5eb3f8] text-lg">← Back</Text>
            </TouchableOpacity>
            <Text className="text-white font-bold text-lg">Past Group #{selectedHistoryGroup.roundNumber}</Text>
            <View style={{ width: 40 }} />
          </View>

          <View className="flex-1">
            <View style={{ paddingHorizontal: 16, paddingTop: 16 }}>
              <Text className="text-slate-400 text-sm mb-2">
                {memberIds.length} members • Chat history is read/write for this group
              </Text>
              <TouchableOpacity
                onPress={() => setMemberListGroup(selectedHistoryGroup)}
                className="bg-[#050C19] border border-white/15 rounded-xl px-4 py-3 flex-row items-center justify-between"
              >
                <View>
                  <Text className="text-white font-semibold">Members</Text>
                  <Text className="text-slate-400 text-xs">Tap to view member list</Text>
                </View>
                <Text className="text-white font-semibold">{memberIds.length}</Text>
              </TouchableOpacity>
            </View>
            <View className="flex-1 mt-4">
              <ChatScreen
                conversationId={selectedHistoryGroup.$id}
                communityId={membership?.communityId}
                isGroupChat={true}
                profiles={profiles}
                onUserAvatarPress={(targetUserId) => setViewingProfileId(targetUserId)}
                onOpenPost={onOpenPost}
              />
            </View>
          </View>
        </View>
      );
    }

    return (
      <View className="flex-1 bg-[#000814]">
        <View className="bg-[#050C19] border-b border-white/10 px-4 pt-12 pb-4 flex-row items-center justify-between">
          <TouchableOpacity onPress={() => setHistoryMode(false)}>
            <Text className="text-[#5eb3f8] text-lg">← Back</Text>
          </TouchableOpacity>
          <Text className="text-white font-bold text-lg">Past Shuffle Groups</Text>
          <View style={{ width: 40 }} />
        </View>

        {historyLoading ? (
          <View className="flex-1 items-center justify-center">
            <ActivityIndicator size="large" color="#5eb3f8" />
          </View>
        ) : pastGroups.length === 0 ? (
          <View className="flex-1 items-center justify-center px-6">
            <Text className="text-slate-400 text-center">No past groups yet.</Text>
          </View>
        ) : (
          <ScrollView className="flex-1" contentContainerStyle={{ padding: 16, gap: 12 }}>
            {pastGroups.map((g) => (
              <TouchableOpacity
                key={g.$id}
                onPress={() => setSelectedHistoryGroup(g)}
                className="bg-[#050C19] border border-white/10 rounded-2xl p-4"
              >
                <Text className="text-white font-semibold">Shuffle Group #{g.roundNumber}</Text>
                <Text className="text-slate-400 text-sm mt-1">{g.members.length} members</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        )}
      </View>
    );
  }

  fetchProfiles(group.members || []);

  return (
    <View className="flex-1 bg-[#000814]">
      <View className="bg-[#050C19] border-b border-white/10 px-3 pt-9 pb-2 flex-row items-center justify-between">
        <TouchableOpacity onPress={() => setMemberListGroup(group)} activeOpacity={0.8} className="pr-2">
          <Text className="text-white font-semibold text-base">Shuffle Group #{group.roundNumber}</Text>
          <Text className="text-slate-400 text-xs mt-0.5">{group.members.length} members</Text>
        </TouchableOpacity>

        {community?.shuffleEnabled && (
          <ShuffleClock
            lastShuffleAt={community?.lastShuffleAt}
            intervalDays={community?.shuffleIntervalDays}
            className="mr-2"
          />
        )}

        <TouchableOpacity
          onPress={() => setHistoryMode(true)}
          className="bg-[#01294D] px-2.5 py-1.5 rounded-md"
          disabled={historyLoading}
        >
          <Text className="text-white text-xs">{historyLoading ? "..." : "Past groups"}</Text>
        </TouchableOpacity>
      </View>

      <View className="flex-1">
        <ChatScreen
          conversationId={group.$id}
          communityId={membership?.communityId}
          isGroupChat={true}
          profiles={profiles}
          onUserAvatarPress={(targetUserId) => setViewingProfileId(targetUserId)}
          onOpenPost={onOpenPost}
        />
      </View>
    </View>
  );
}

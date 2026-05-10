import React, { useState, useEffect, useCallback } from "react";
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  RefreshControl,
} from "react-native";
import { useAuth } from "../lib/AuthContext";
import {
  databases,
  DATABASE_ID,
  PROFILES_COLLECTION_ID,
  storage,
  STORAGE_BUCKET_ID,
} from "../lib/appwrite";
import { getBlockedUsers, unblockUser, MAX_BLOCKED_USERS } from "../services/blocking";
import { Ionicons } from "@expo/vector-icons";
import { events } from "../lib/events";
import ProfileAvatar from "../components/ProfileAvatar";

interface BlockedUsersScreenProps {
  onBack: () => void;
  onViewProfile?: (userId: string) => void;
}

interface BlockedUserItem {
  $id: string;
  blockedUserId: string;
  blockedAt: string;
  profile?: BlockedUserProfile | null;
}

interface BlockedUserProfile {
  $id: string;
  displayName: string;
  avatarUrl?: string | null;
  status?: string | null;
}

/**
 * Show blocked users and allow the current user to unblock them.
 */
export default function BlockedUsersScreen({ onBack, onViewProfile }: BlockedUsersScreenProps) {
  const { user } = useAuth();
  const [blockedUsers, setBlockedUsers] = useState<BlockedUserItem[]>([]);
  const [profilesById, setProfilesById] = useState<Record<string, BlockedUserProfile>>({});
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [unblockingId, setUnblockingId] = useState<string | null>(null);

  /**
   * Load profile details for every blocked user in the current result set.
   */
  const fetchBlockedProfiles = useCallback(async (blocks: BlockedUserItem[]) => {
    const blockedUserIds = [...new Set(blocks.map((block) => block.blockedUserId).filter(Boolean))];

    if (blockedUserIds.length === 0) {
      setProfilesById({});
      return;
    }

    const nextProfiles: Record<string, BlockedUserProfile> = {};

    await Promise.all(
      blockedUserIds.map(async (blockedUserId) => {
        try {
          const profileDoc = await databases.getDocument(
            DATABASE_ID,
            PROFILES_COLLECTION_ID,
            blockedUserId
          );

          nextProfiles[blockedUserId] = profileDoc as unknown as BlockedUserProfile;
        } catch (error) {
          nextProfiles[blockedUserId] = {
            $id: blockedUserId,
            displayName: "Unknown User",
          };
        }
      })
    );

    setProfilesById(nextProfiles);
  }, []);

  /**
   * Refresh the blocked-user list and its associated profile data.
   */
  const fetchBlockedUsers = useCallback(async () => {
    if (!user) return;

    try {
      const result = await getBlockedUsers(user.$id);
      if (result.success && result.data) {
        const blocks = (result.data.blocks || []) as BlockedUserItem[];
        setBlockedUsers(blocks);
        await fetchBlockedProfiles(blocks);
      }
    } catch (error) {
      console.error("Error fetching blocked users:", error);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [fetchBlockedProfiles, user]);

  useEffect(() => {
    fetchBlockedUsers();
  }, [fetchBlockedUsers]);

  /**
   * Confirm and perform an unblock action for the selected user.
   */
  const handleUnblock = async (blockedUserId: string, displayName: string) => {
    if (!user) return;

    Alert.alert(
      "Unblock User",
      `Are you sure you want to unblock ${displayName}? They will be able to interact with you again.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Unblock",
          style: "destructive",
          onPress: async () => {
            setUnblockingId(blockedUserId);
            try {
              const result = await unblockUser(user.$id, blockedUserId);
              if (result.success) {
                events.emitFriendshipsChanged();
                await fetchBlockedUsers();
              } else {
                Alert.alert("Error", result.error || "Failed to unblock user.");
              }
            } catch (error) {
              Alert.alert("Error", "Failed to unblock user.");
            } finally {
              setUnblockingId(null);
            }
          },
        },
      ]
    );
  };

  /**
   * Resolve a profile avatar into a directly usable image URL.
   */
  const getAvatarUrl = (avatarUrl?: string | null): string | null => {
    if (!avatarUrl) return null;
    if (avatarUrl.startsWith("http")) return avatarUrl;
    try {
      return storage.getFileViewURL(STORAGE_BUCKET_ID, avatarUrl).toString();
    } catch {
      return null;
    }
  };

  /**
   * Format the block timestamp for display in the list.
   */
  const formatDate = (dateString: string) => {
    const date = new Date(dateString);
    return date.toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  };

  if (loading) {
    return (
      <View className="flex-1 bg-[#000814] items-center justify-center">
        <ActivityIndicator size="large" color="#5eb3f8" />
      </View>
    );
  }

  return (
    <View className="flex-1 bg-[#000814]">
      <View className="bg-[#050C19] border-b border-white/10 px-4 pt-12 pb-4">
        <View className="flex-row items-center justify-between">
          <TouchableOpacity onPress={onBack} className="mr-4">
            <Text className="text-[#5eb3f8] text-lg">← Back</Text>
          </TouchableOpacity>
          <Text className="text-white font-bold text-xl">Blocked Users</Text>
          <View className="w-10">
            <Text className="text-slate-400 text-sm">{blockedUsers.length}/{MAX_BLOCKED_USERS}</Text>
          </View>
        </View>
      </View>

      {blockedUsers.length === 0 ? (
        <View className="flex-1 items-center justify-center px-6">
          <Ionicons name="shield-checkmark-outline" size={64} color="#5eb3f8" />
          <Text className="text-white text-lg font-semibold mt-4">No blocked users</Text>
          <Text className="text-slate-400 text-center mt-2">
            When you block someone, they'll appear here. You can block up to {MAX_BLOCKED_USERS} users.
          </Text>
        </View>
      ) : (
        <FlatList
          data={blockedUsers}
          keyExtractor={(item) => item.$id}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={fetchBlockedUsers} tintColor="#5eb3f8" />
          }
          contentContainerStyle={{ padding: 16 }}
          renderItem={({ item }) => {
            const profile = item.profile || profilesById[item.blockedUserId];
            const avatarUrl = getAvatarUrl(profile?.avatarUrl);
            const displayName = profile?.displayName || "Unknown User";

            return (
              <View className="bg-[#050C19] border border-white/10 rounded-2xl p-4 mb-3">
                <View className="flex-row items-center">
                  <TouchableOpacity
                    onPress={() => onViewProfile?.(item.blockedUserId)}
                    className="flex-row items-center flex-1"
                    activeOpacity={0.7}
	                  >
	                    <ProfileAvatar
	                      avatarUrl={avatarUrl}
	                      displayName={displayName}
	                      status={profile?.status}
	                      size={48}
	                    />

	                    <View className="flex-1 ml-3">
                      <Text className="text-white font-semibold">{displayName}</Text>
                      <Text className="text-slate-400 text-xs mt-1">
                        Blocked {formatDate(item.blockedAt)}
                      </Text>
                    </View>
                  </TouchableOpacity>

                  <TouchableOpacity
                    onPress={() => handleUnblock(item.blockedUserId, displayName)}
                    disabled={unblockingId === item.blockedUserId}
                    className="bg-[#01294D] px-4 py-2 rounded-xl"
                  >
                    {unblockingId === item.blockedUserId ? (
                      <ActivityIndicator size="small" color="#5eb3f8" />
                    ) : (
                      <Text className="text-[#5eb3f8] font-medium">Unblock</Text>
                    )}
                  </TouchableOpacity>
                </View>
              </View>
            );
          }}
        />
      )}
    </View>
  );
}

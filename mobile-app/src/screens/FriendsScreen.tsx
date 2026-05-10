import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  Modal,
  TextInput,
  Alert,
  ActivityIndicator,
  RefreshControl,
  ScrollView,
  Dimensions,
  BackHandler,
  Platform,
} from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Swipeable } from "react-native-gesture-handler";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useAuth } from "../lib/AuthContext";
import { events } from "../lib/events";
import {
  databases,
  storage,
  DATABASE_ID,
  FRIENDSHIPS_COLLECTION_ID,
  PROFILES_COLLECTION_ID,
  STORAGE_BUCKET_ID,
} from "../lib/appwrite";
import { Query } from "react-native-appwrite";
import ChatScreen from "./ChatScreen";
import ProfileViewerScreen from "./ProfileViewerScreen";
import { checkBlockStatus } from "../services/blocking";
import {
  acceptFriendshipRequest,
  declineFriendshipRequest,
} from "./utils/friendshipMutations";
import { dedupeFriendshipsByPair } from "./utils/friendshipState";
import ProfileAvatar from "../components/ProfileAvatar";

interface Friendship {
  $id: string;
  $createdAt?: string;
  userA: string;
  userB: string;
  status: string;
  lastInteractionAt?: string | null;
}

interface Profile {
  $id: string;
  displayName: string;
  avatarUrl?: string;
  status?: string;
}

interface FriendWithProfile extends Friendship {
  friendProfile?: Profile;
  friendId: string;
}

interface FriendsScreenProps {
  onOpenPost?: (postId: string) => void;
  isFocused?: boolean;
}

/**
 * Show friends, pending requests, reminders, and direct-message entry points.
 */
export default function FriendsScreen({ onOpenPost, isFocused = true }: FriendsScreenProps) {
  const { user } = useAuth();
  const [friends, setFriends] = useState<FriendWithProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [selectedFriend, setSelectedFriend] = useState<FriendWithProfile | null>(null);
  const [pendingRequests, setPendingRequests] = useState<FriendWithProfile[]>([]);
  const [pendingOpen, setPendingOpen] = useState(false);
  const [viewingProfileId, setViewingProfileId] = useState<string | null>(null);
  const [pinnedConversationIds, setPinnedConversationIds] = useState<Set<string>>(new Set());

  const MS_PER_DAY = 24 * 60 * 60 * 1000;

  type ReminderDaysByConversationId = Record<string, number>;
  const [reminderDaysByConversationId, setReminderDaysByConversationId] = useState<ReminderDaysByConversationId>({});

  const [reminderModalVisible, setReminderModalVisible] = useState(false);
  const [reminderTarget, setReminderTarget] = useState<{ conversationId: string; friendName: string } | null>(null);
  const [customReminderDays, setCustomReminderDays] = useState("");

  const SCREEN_WIDTH = Dimensions.get("window").width;
  const SWIPE_ACTION_WIDTH = Math.round(SCREEN_WIDTH * 0.25);

  const openRowRef = useRef<Swipeable | null>(null);

  /**
   * Build the canonical DM conversation id for a pair of users.
   */
  const generateConversationId = useCallback((userId1: string, userId2: string): string => {
    const sorted = [userId1, userId2].sort();
    return `dm_${sorted[0]}_${sorted[1]}`;
  }, []);

  const pinnedStorageKey = useMemo(() => {
    return user ? `pinnedConversationIds_${user.$id}` : "pinnedConversationIds_guest";
  }, [user]);

  const remindersStorageKey = useMemo(() => {
    return user ? `conversationReminders_${user.$id}` : "conversationReminders_guest";
  }, [user]);

  /**
   * Load pinned conversation ids from local storage.
   */
  const loadPinnedConversations = useCallback(async () => {
    try {
      const raw = await AsyncStorage.getItem(pinnedStorageKey);
      if (!raw) {
        setPinnedConversationIds(new Set());
        return;
      }
      const parsed = JSON.parse(raw);
      const arr = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.pinnedConversationIds)
          ? parsed.pinnedConversationIds
          : [];

      setPinnedConversationIds(new Set(arr.filter((x: unknown) => typeof x === "string")));
    } catch {
      setPinnedConversationIds(new Set());
    }
  }, [pinnedStorageKey]);

  /**
   * Persist the latest pinned conversation set to local storage.
   */
  const savePinnedConversations = useCallback(
    async (next: Set<string>) => {
      try {
        await AsyncStorage.setItem(
          pinnedStorageKey,
          JSON.stringify({ pinnedConversationIds: Array.from(next) })
        );
      } catch {}
    },
    [pinnedStorageKey]
  );

  /**
   * Toggle a pinned conversation and persist the change immediately.
   */
  const togglePinConversation = useCallback(
    (conversationId: string) => {
      setPinnedConversationIds((prev) => {
        const next = new Set(prev);
        if (next.has(conversationId)) next.delete(conversationId);
        else next.add(conversationId);
        savePinnedConversations(next);
        return next;
      });
    },
    [savePinnedConversations]
  );

  /**
   * Load per-conversation reminder intervals and migrate legacy values if needed.
   */
  const loadConversationReminders = useCallback(async () => {
    try {
      const raw = await AsyncStorage.getItem(remindersStorageKey);
      if (!raw) {
        setReminderDaysByConversationId({});
        return;
      }

      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        setReminderDaysByConversationId({});
        return;
      }

      const next: ReminderDaysByConversationId = {};
      let needsMigrationSave = false;

      for (const [conversationId, value] of Object.entries(parsed as Record<string, unknown>)) {
        if (typeof conversationId !== "string" || typeof value !== "number" || !Number.isFinite(value)) continue;

        if (value > 1_000_000_000_000) {
          const inferredDays = Math.round((value - Date.now()) / MS_PER_DAY);
          const normalizedDays = Math.max(1, Math.min(365, Math.floor(inferredDays) || 1));
          next[conversationId] = normalizedDays;
          needsMigrationSave = true;
          continue;
        }

        const normalizedDays = Math.max(1, Math.min(365, Math.floor(value) || 1));
        next[conversationId] = normalizedDays;
      }

      setReminderDaysByConversationId(next);
      if (needsMigrationSave) {
        await AsyncStorage.setItem(remindersStorageKey, JSON.stringify(next));
      }
    } catch {
      setReminderDaysByConversationId({});
    }
  }, [MS_PER_DAY, remindersStorageKey]);

  /**
   * Persist the latest reminder-interval map to local storage.
   */
  const saveConversationReminders = useCallback(
    async (next: ReminderDaysByConversationId) => {
      try {
        await AsyncStorage.setItem(remindersStorageKey, JSON.stringify(next));
      } catch {}
    },
    [remindersStorageKey]
  );

  /**
   * Set or update the reminder interval for a conversation.
   */
  const setConversationReminderInDays = useCallback(
    (conversationId: string, days: number) => {
      const normalizedDays = Math.max(1, Math.min(365, Math.floor(days)));

      setReminderDaysByConversationId((prev) => {
        const next: ReminderDaysByConversationId = { ...prev, [conversationId]: normalizedDays };
        saveConversationReminders(next);
        return next;
      });
      
      events.emit();

      return normalizedDays;
    },
    [friends, generateConversationId, user?.$id, MS_PER_DAY, saveConversationReminders]
  );

  /**
   * Remove the reminder interval for a conversation.
   */
  const clearConversationReminder = useCallback(
    (conversationId: string) => {
      setReminderDaysByConversationId((prev) => {
        const next = { ...prev };
        delete next[conversationId];
        saveConversationReminders(next);
        return next;
      });
      events.emit();
    },
    [saveConversationReminders]
  );

  /**
   * Open the reminder picker for a specific friend conversation.
   */
  const openReminderPicker = useCallback((conversationId: string, friendName: string) => {
    setReminderTarget({ conversationId, friendName });
    setCustomReminderDays("");
    setReminderModalVisible(true);
  }, []);

  /**
   * Close the reminder picker and clear its temporary inputs.
   */
  const closeReminderPicker = useCallback(() => {
    setReminderModalVisible(false);
    setReminderTarget(null);
    setCustomReminderDays("");
  }, []);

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
   * Load accepted friendships and hydrate each friend profile.
   */
  const fetchFriends = useCallback(async () => {
    if (!user) {
      setLoading(false);
      return;
    }

    try {
      const [responseA, responseB] = await Promise.all([
        databases.listDocuments(DATABASE_ID, FRIENDSHIPS_COLLECTION_ID, [
          Query.equal("userA", user.$id),
          Query.equal("status", "accepted"),
        ]),
        databases.listDocuments(DATABASE_ID, FRIENDSHIPS_COLLECTION_ID, [
          Query.equal("userB", user.$id),
          Query.equal("status", "accepted"),
        ]),
      ]);

      const allFriendships = dedupeFriendshipsByPair([
        ...(responseA.documents as unknown as Friendship[]),
        ...(responseB.documents as unknown as Friendship[]),
      ]);

      const friendshipsWithFriendId: FriendWithProfile[] = allFriendships.map((f) => ({
        ...f,
        friendId: f.userA === user.$id ? f.userB : f.userA,
      }));

      const friendIds = friendshipsWithFriendId.map((f) => f.friendId);
      const uniqueFriendIds = [...new Set(friendIds)];

      const profiles: Record<string, Profile> = {};
      for (const friendId of uniqueFriendIds) {
        try {
          const profileDoc = await databases.getDocument(DATABASE_ID, PROFILES_COLLECTION_ID, friendId);
          profiles[friendId] = profileDoc as unknown as Profile;
        } catch {}
      }

      const friendsWithProfiles = friendshipsWithFriendId.map((f) => ({
        ...f,
        friendProfile: profiles[f.friendId],
      }));

      setFriends(friendsWithProfiles);

      await Promise.all(
        friendsWithProfiles.map((f) => {
          const cid = generateConversationId(user.$id, f.friendId);
          const iso = f.lastInteractionAt || f.$createdAt || null;
          return iso ? AsyncStorage.setItem(`lastInteractionAt:${cid}`, iso).catch(() => {}) : Promise.resolve();
        })
      );
      events.emit();
    } catch (error) {
      console.error("Error fetching friends:", error);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [user]);

  /**
   * Load inbound pending friend requests and hydrate requester profiles.
   */
  const fetchPending = useCallback(async () => {
    if (!user) return;
    try {
      const [acceptedAsA, acceptedAsB, pending] = await Promise.all([
        databases.listDocuments(DATABASE_ID, FRIENDSHIPS_COLLECTION_ID, [
          Query.equal("userA", user.$id),
          Query.equal("status", "accepted"),
        ]),
        databases.listDocuments(DATABASE_ID, FRIENDSHIPS_COLLECTION_ID, [
          Query.equal("userB", user.$id),
          Query.equal("status", "accepted"),
        ]),
        databases.listDocuments(DATABASE_ID, FRIENDSHIPS_COLLECTION_ID, [
          Query.equal("userB", user.$id),
          Query.equal("status", "pending"),
        ]),
      ]);

      const pendingDocs = dedupeFriendshipsByPair([
        ...(acceptedAsA.documents as unknown as Friendship[]),
        ...(acceptedAsB.documents as unknown as Friendship[]),
        ...(pending.documents as unknown as Friendship[]),
      ]).filter(
        (friendship) =>
          friendship.status === "pending" && friendship.userB === user.$id
      );
      const requesters = [...new Set(pendingDocs.map((p) => p.userA))];

      const profiles: Record<string, Profile> = {};
      for (const requesterId of requesters) {
        try {
          const profileDoc = await databases.getDocument(DATABASE_ID, PROFILES_COLLECTION_ID, requesterId);
          profiles[requesterId] = profileDoc as unknown as Profile;
        } catch {}
      }

      const pendingWithProfiles: FriendWithProfile[] = pendingDocs.map((p) => ({
        ...p,
        friendId: p.userA,
        friendProfile: profiles[p.userA],
      }));

      setPendingRequests(pendingWithProfiles);
    } catch (err) {
      console.warn("Failed to fetch pending requests", err);
      setPendingRequests([]);
    }
  }, [user]);

  useEffect(() => {
    fetchFriends();
    fetchPending();
  }, [fetchFriends, fetchPending]);

  useEffect(() => {
    return events.onFriendshipsChanged(() => {
      void fetchFriends();
      void fetchPending();
    });
  }, [fetchFriends, fetchPending]);

  useEffect(() => {
    loadPinnedConversations();
    loadConversationReminders();
  }, [loadPinnedConversations, loadConversationReminders]);

  /**
   * Refresh friendships, pending requests, pins, and reminder settings.
   */
  const onRefresh = useCallback(() => {
    setRefreshing(true);
    fetchFriends();
    fetchPending();
    loadPinnedConversations();
    loadConversationReminders();
  }, [fetchFriends, fetchPending, loadPinnedConversations, loadConversationReminders]);

  /**
   * Accept a pending request after confirming the pair is not blocked.
   */
  const handleAccept = async (request: FriendWithProfile) => {
    const blockCheck = await checkBlockStatus(user!.$id, request.friendId);
    if (blockCheck.success && blockCheck.data?.anyBlock) {
      Alert.alert(
        "Cannot Accept",
        "You cannot accept this friend request due to blocking. The request will be deleted."
      );
      await databases.deleteDocument(DATABASE_ID, FRIENDSHIPS_COLLECTION_ID, request.$id);
      fetchPending();
      return;
    }
  
    try {
      await acceptFriendshipRequest(request.$id);
      fetchFriends();
      fetchPending();
      setPendingOpen(false);
    } catch (err) {
      console.error("Failed to accept request", err);
    }
  };

  const handleDecline = async (request: FriendWithProfile) => {
    try {
      await declineFriendshipRequest(request.$id);
      fetchPending();
    } catch (err) {
      console.error("Failed to decline request", err);
    }
  };

  const handleSelectFriend = (friend: FriendWithProfile) => {
    openRowRef.current?.close();
    setSelectedFriend(friend);
  };

  const handleBackToList = () => {
    setSelectedFriend(null);
    fetchFriends();
  };

  const handleFriendshipStatusChange = useCallback(
    (targetUserId: string, status: "none" | "pending" | "accepted") => {
      if (status === "none") {
        setFriends((prev) => prev.filter((friend) => friend.friendId !== targetUserId));
        setPendingRequests((prev) => prev.filter((request) => request.friendId !== targetUserId));
        if (selectedFriend?.friendId === targetUserId) {
          setSelectedFriend(null);
        }
      }
    },
    [selectedFriend]
  );

  const handleProfileBack = useCallback(() => {
    setViewingProfileId(null);
    void fetchFriends();
    void fetchPending();
  }, [fetchFriends, fetchPending]);

  useEffect(() => {
    if (Platform.OS !== "android" || !isFocused) return;

    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      if (reminderModalVisible) {
        closeReminderPicker();
        return true;
      }
      if (pendingOpen) {
        setPendingOpen(false);
        return true;
      }
      if (viewingProfileId) {
        setViewingProfileId(null);
        return true;
      }
      if (selectedFriend) {
        handleBackToList();
        return true;
      }
      return false;
    });

    return () => subscription.remove();
  }, [closeReminderPicker, handleBackToList, isFocused, pendingOpen, reminderModalVisible, selectedFriend, viewingProfileId]);

  /**
   * Close any open swipe row when the screen loses focus.
   */
  useEffect(() => {
    if (!isFocused && openRowRef.current) {
      openRowRef.current.close();
      openRowRef.current = null;
    }
  }, [isFocused]);

  /**
   * Sort friends with pinned conversations first, then by display name.
   */
  const sortedFriends = useMemo(() => {
    if (!user) return friends;

    const copy = [...friends];
    copy.sort((a, b) => {
      const aCid = generateConversationId(user.$id, a.friendId);
      const bCid = generateConversationId(user.$id, b.friendId);

      const aPinned = pinnedConversationIds.has(aCid) ? 1 : 0;
      const bPinned = pinnedConversationIds.has(bCid) ? 1 : 0;

      if (aPinned !== bPinned) return bPinned - aPinned;

      const aName = (a.friendProfile?.displayName || "").toLowerCase();
      const bName = (b.friendProfile?.displayName || "").toLowerCase();
      return aName.localeCompare(bName);
    });
    return copy;
  }, [friends, pinnedConversationIds, user, generateConversationId]);

  /**
   * Render the left swipe action used for pinning.
   */
  const renderSwipeRightActions = useCallback(
    (conversationId: string, isPinned: boolean, closeRow: () => void) => {
      return (
        <View style={{ width: SWIPE_ACTION_WIDTH }} className="h-full justify-center bg-[#0EA5E9]">
          <TouchableOpacity
            onPress={() => {
              togglePinConversation(conversationId);
              closeRow();
            }}
            activeOpacity={0.85}
            className="h-full justify-center items-center"
          >
            <MaterialCommunityIcons
              name={isPinned ? "pin" : "pin-outline"}
              size={28}
              color="#ffffff"
            />
          </TouchableOpacity>
        </View>
      );
    },
    [SWIPE_ACTION_WIDTH, togglePinConversation]
  );

  /**
   * Render the right swipe action used for reminder configuration.
   */
  const renderSwipeLeftActions = useCallback(
    (conversationId: string, friendName: string, closeRow: () => void) => {
      return (
        <View style={{ width: SWIPE_ACTION_WIDTH }} className="h-full justify-center bg-[#7C3AED]">
          <TouchableOpacity
            onPress={() => {
              closeRow();
              openReminderPicker(conversationId, friendName);
            }}
            activeOpacity={0.85}
            className="h-full justify-center items-center"
          >
            <MaterialCommunityIcons name="clock-outline" size={28} color="#ffffff" />
          </TouchableOpacity>
        </View>
      );
    },
    [SWIPE_ACTION_WIDTH, openReminderPicker]
  );

  /**
   * Render the reminder configuration modal for the selected conversation.
   */
  const renderReminderPickerModal = () => {
    if (!reminderModalVisible || !reminderTarget) return null;

    const { conversationId, friendName } = reminderTarget;
    const currentIntervalDays = reminderDaysByConversationId[conversationId];
    const presets = [1, 3, 7, 14, 30];

    const friendshipForConversation = user
      ? friends.find((f) => generateConversationId(user.$id, f.friendId) === conversationId)
      : undefined;
    const baseIso =
      friendshipForConversation?.lastInteractionAt ||
      friendshipForConversation?.$createdAt ||
      null;
    const baseMs = baseIso ? new Date(baseIso).getTime() : Number.NaN;
    const nextDueDate =
      typeof currentIntervalDays === "number" &&
      Number.isFinite(currentIntervalDays) &&
      Number.isFinite(baseMs)
        ? new Date(baseMs + currentIntervalDays * MS_PER_DAY)
        : null;

    const applyDays = (days: number) => {
      const appliedDays = setConversationReminderInDays(conversationId, days);
      closeReminderPicker();
      Alert.alert(
        "Reminder set",
        `We'll remind you if you haven't interacted with ${friendName} for ${appliedDays} day${appliedDays === 1 ? "" : "s"}.`
      );
    };

    const applyCustomDays = () => {
      const parsed = Number.parseInt(customReminderDays.trim(), 10);
      if (!Number.isFinite(parsed) || parsed <= 0) {
        Alert.alert("Invalid days", "Enter a positive whole number of days.");
        return;
      }
      if (parsed > 365) {
        Alert.alert("Maximum days exceeded", "Maximum allowed reconnect interval is 365 days.");
        return;
      }
      applyDays(parsed);
    };

    const clear = () => {
      clearConversationReminder(conversationId);
      closeReminderPicker();
      Alert.alert("Reminder cleared", `Removed reminder for ${friendName}.`);
    };

    return (
      <Modal transparent visible animationType="fade" onRequestClose={closeReminderPicker}>
        <TouchableOpacity
          activeOpacity={1}
          onPress={closeReminderPicker}
          className="flex-1 bg-black/60 items-center justify-center px-5"
        >
          <TouchableOpacity
            activeOpacity={1}
            onPress={() => {
            }}
            className="w-full bg-[#050C19] border border-white/10 rounded-2xl p-5"
          >
            <Text className="text-white font-bold text-lg">Reconnect reminder</Text>
            <Text className="text-slate-400 text-xs mt-1">We count from your last interaction with {friendName}.</Text>

            {typeof currentIntervalDays === "number" && Number.isFinite(currentIntervalDays) && (
              <View className="mt-3 bg-white/5 border border-white/10 rounded-xl p-3">
                <Text className="text-slate-300 text-xs">Current setting</Text>
                <Text className="text-white font-semibold mt-0.5">
                  After {currentIntervalDays} day{currentIntervalDays === 1 ? "" : "s"} without interaction
                </Text>
                {nextDueDate && (
                  <Text className="text-slate-300 text-xs mt-1">Next reminder on {nextDueDate.toLocaleDateString("en-GB", 
                  { day: "2-digit",
                    month: "short",
                    year: "numeric",
                  })}.
                </Text>
                )}
              </View>
            )}

            <View className="flex-row flex-wrap gap-2 mt-4">
              {presets.map((d) => (
                <TouchableOpacity
                  key={d}
                  onPress={() => applyDays(d)}
                  className="px-3 py-2 rounded-full bg-white/10 border border-white/10"
                >
                  <Text className="text-white text-sm">{d}d</Text>
                </TouchableOpacity>
              ))}
            </View>

            <View className="mt-4">
              <Text className="text-slate-300 text-xs mb-2">Custom days</Text>
              <View className="flex-row items-center gap-2">
                <View className="flex-1 bg-white/5 border border-white/10 rounded-xl px-3 py-2">
                  <TextInput
                    value={customReminderDays}
                    onChangeText={setCustomReminderDays}
                    placeholder="e.g. 10"
                    placeholderTextColor="#94A3B8"
                    keyboardType="number-pad"
                    className="text-white"
                  />
                </View>
                <TouchableOpacity onPress={applyCustomDays} className="px-4 py-2 rounded-xl bg-[#7C3AED]">
                  <Text className="text-white font-semibold">Set</Text>
                </TouchableOpacity>
              </View>
            </View>

            <View className="flex-row items-center justify-between mt-5">
              <TouchableOpacity onPress={closeReminderPicker} className="px-4 py-2 rounded-xl bg-white/10">
                <Text className="text-white">Cancel</Text>
              </TouchableOpacity>

              {typeof currentIntervalDays === "number" && Number.isFinite(currentIntervalDays) && (
                <TouchableOpacity
                  onPress={clear}
                  className="px-4 py-2 rounded-xl bg-red-500/20 border border-red-500/30"
                >
                  <Text className="text-red-200 font-semibold">Clear</Text>
                </TouchableOpacity>
              )}
            </View>
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>
    );
  };

  if (loading) {
    return (
      <View className="flex-1 bg-[#000814] items-center justify-center">
        <ActivityIndicator size="large" color="#5eb3f8" />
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
          const targetFriend = friends.find((f) => f.friendId === targetUserId);
          if (!targetFriend) {
            Alert.alert("Can't send message", "You can only message accepted friends.");
            return;
          }
          setViewingProfileId(null);
          setSelectedFriend(targetFriend);
        }}
      />
    );
  }

  if (selectedFriend && user) {
    const conversationId = generateConversationId(user.$id, selectedFriend.friendId);
    const friendAvatarUrl = getAvatarUrl(selectedFriend.friendProfile?.avatarUrl);

    return (
      <>
        <View className="flex-1 bg-[#000814]">
          <View className="bg-[#050C19] border-b border-white/10 px-4 pt-12 pb-4 flex-row items-center">
            <TouchableOpacity onPress={handleBackToList} className="mr-3">
              <Text className="text-[#5eb3f8] text-lg">← Back</Text>
            </TouchableOpacity>

	            <TouchableOpacity
	              onPress={() => setViewingProfileId(selectedFriend.friendId)}
	              className="flex-row items-center flex-1"
	              activeOpacity={0.7}
		            >
		              <View className="mr-3">
		                <ProfileAvatar
		                  avatarUrl={friendAvatarUrl}
		                  displayName={selectedFriend.friendProfile?.displayName}
		                  status={selectedFriend.friendProfile?.status}
		                  size={40}
		                />
		              </View>

              <View>
                <View className="flex-row items-center gap-2">
                  <Text className="text-white font-bold text-lg">
                    {selectedFriend.friendProfile?.displayName || "Friend"}
                  </Text>
                </View>

                {selectedFriend.friendProfile?.status && (
                  <Text className="text-slate-400 text-xs">{selectedFriend.friendProfile.status}</Text>
                )}
              </View>
            </TouchableOpacity>
          </View>

          <ChatScreen
            conversationId={conversationId}
            friendshipId={selectedFriend.$id}
            onOpenPost={onOpenPost}
            onReconnected={(conversationId: string) => {
              clearConversationReminder(conversationId);
            }}
          />
        </View>
        {renderReminderPickerModal()}
      </>
    );
  }

  return (
    <>
      <View className="flex-1 bg-[#000814]">
        <View className="bg-[#050C19] border-b border-white/10 px-4 pt-12 pb-4">
          <Text className="text-white font-bold text-xl">Friends</Text>
          <Text className="text-slate-400 text-sm mt-1">
            {friends.length} friend{friends.length !== 1 ? "s" : ""}
          </Text>
        </View>

        {pendingRequests.length > 0 && (
          <View className="px-4 pt-3">
            <TouchableOpacity
              onPress={() => setPendingOpen(true)}
              className="bg-[#01294D] border border-white/10 rounded-xl px-4 py-3 flex-row items-center justify-between"
            >
              <View>
                <Text className="text-white font-semibold">Incoming requests</Text>
                <Text className="text-slate-400 text-xs">Tap to review</Text>
              </View>
              <View className="relative">
                <Text className="text-white font-semibold">{pendingRequests.length === 1 ? "1" : "View"}</Text>
                {pendingRequests.length > 1 && (
                  <View className="absolute -top-2 -right-3 bg-red-500 rounded-full px-2 py-0.5">
                    <Text className="text-white text-xs font-bold">{pendingRequests.length}</Text>
                  </View>
                )}
              </View>
            </TouchableOpacity>
          </View>
        )}

        <FlatList
          data={sortedFriends}
          keyExtractor={(item) => item.$id}
	          renderItem={({ item }) => {
	            const avatarUrl = getAvatarUrl(item.friendProfile?.avatarUrl);

	            const conversationId = user ? generateConversationId(user.$id, item.friendId) : `dm__${item.friendId}`;
	            const isPinned = pinnedConversationIds.has(conversationId);
	            const intervalDays = reminderDaysByConversationId[conversationId];
	            const lastInteractionIso = item.lastInteractionAt || item.$createdAt || null;
	            const lastInteractionMs = lastInteractionIso ? new Date(lastInteractionIso).getTime() : Number.NaN;
	            const isReminderDue =
	              typeof intervalDays === "number" &&
	              Number.isFinite(intervalDays) &&
	              Number.isFinite(lastInteractionMs) &&
	              Date.now() - lastInteractionMs >= intervalDays * MS_PER_DAY;

	            let rowRef: Swipeable | null = null;
	            const closeRow = () => rowRef?.close();

	            const friendName = item.friendProfile?.displayName || "this friend";

            return (
              <Swipeable
                ref={(ref) => {
                  rowRef = ref;
                }}
                renderLeftActions={() => renderSwipeRightActions(conversationId, isPinned, closeRow)}
                renderRightActions={() => renderSwipeLeftActions(conversationId, friendName, closeRow)}
                leftThreshold={SWIPE_ACTION_WIDTH * 0.25}
                rightThreshold={SWIPE_ACTION_WIDTH * 0.25}
                overshootLeft={false}
                overshootRight={false}
                onSwipeableWillOpen={() => {
                  if (openRowRef.current && openRowRef.current !== rowRef) {
                    openRowRef.current.close();
                  }
                }}
                onSwipeableOpen={() => {
                  if (rowRef) openRowRef.current = rowRef;
                }}
              >
	                <TouchableOpacity
	                  onPress={() => handleSelectFriend(item)}
	                  activeOpacity={0.7}
	                  className="relative flex-row items-center px-4 py-4 border-b border-white/5 bg-[#000814]"
		                >
		                  <View className="relative">
		                    <ProfileAvatar
		                      avatarUrl={avatarUrl}
		                      displayName={item.friendProfile?.displayName}
		                      status={item.friendProfile?.status}
		                      size={48}
		                    />
		                    {isPinned && (
		                      <View className="absolute -top-1 -right-1 w-5 h-5 rounded-full bg-[#0EA5E9] items-center justify-center border border-[#000814]">
		                      <MaterialCommunityIcons
		                        name="pin"
		                        size={10}
		                        color="#ffffff"
		                        style={{ transform: [{ rotate: "45deg" }] }}
		                      />
		                    </View>
		                    )}
		                  </View>

		                  <View className="flex-1 ml-3">
	                    <Text className="text-white font-medium">{item.friendProfile?.displayName || "Unknown User"}</Text>

	                    {item.friendProfile?.status && (
	                      <Text className="text-slate-400 text-sm" numberOfLines={1}>
	                        {item.friendProfile.status}
	                      </Text>
	                    )}
	                  </View>

	                  {typeof intervalDays === "number" && Number.isFinite(intervalDays) && (
	                    <View
	                      className={[
	                        "mr-2 px-2 py-1 rounded-full border",
	                        isReminderDue ? "bg-amber-500/15 border-amber-500/30" : "bg-white/5 border-white/10",
	                      ].join(" ")}
	                    >
	                      <Text
	                        className={[
	                          "text-xs font-semibold",
	                          isReminderDue ? "text-amber-200" : "text-slate-200",
	                        ].join(" ")}
	                      >
	                        {isReminderDue ? "Reconnect" : `${intervalDays}d`}
	                      </Text>
	                    </View>
	                  )}

	                  <Text className="text-slate-500">›</Text>
	                </TouchableOpacity>
	              </Swipeable>
	            );
	          }}
          contentContainerStyle={{ flexGrow: 1 }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor="#5eb3f8" />}
          ListEmptyComponent={
            <View className="flex-1 items-center justify-center py-20">
              <Text className="text-4xl mb-4">👥</Text>
              <Text className="text-slate-400 text-center">
                No friends yet.{"\n"}
                Connect with people in your shuffle groups!
              </Text>
            </View>
          }
        />

        {pendingOpen && pendingRequests.length > 0 && (
          <View className="absolute inset-0 bg-black/60 items-center justify-center px-6">
            <View className="w-full max-h-[70%] bg-[#050C19] border border-white/10 rounded-2xl p-4">
              <View className="flex-row items-center justify-between mb-3">
                <Text className="text-white font-bold text-lg">Incoming Requests</Text>
                <TouchableOpacity onPress={() => setPendingOpen(false)}>
                  <Text className="text-[#5eb3f8] font-semibold">Close</Text>
                </TouchableOpacity>
              </View>
              <ScrollView showsVerticalScrollIndicator={false}>
                {pendingRequests.map((req) => {
                  const reqAvatarUrl = getAvatarUrl(req.friendProfile?.avatarUrl);

                  return (
                    <View
                      key={req.$id}
                      className="flex-row items-center justify-between bg-white/5 rounded-xl px-4 py-3 mb-3"
	                    >
	                      <ProfileAvatar
	                        avatarUrl={reqAvatarUrl}
	                        displayName={req.friendProfile?.displayName}
	                        status={req.friendProfile?.status}
	                        size={40}
	                        containerClassName="mr-3"
	                      />

                      <View className="flex-1 pr-3">
                        <Text className="text-white font-medium">{req.friendProfile?.displayName || "Unknown"}</Text>
                        <Text className="text-slate-400 text-xs">wants to connect</Text>
                      </View>
                      <View className="flex-row gap-2">
                        <TouchableOpacity
                          onPress={() => handleDecline(req)}
                          className="px-3 py-2 rounded-lg bg-white/10"
                        >
                          <Text className="text-white text-sm">Decline</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          onPress={() => handleAccept(req)}
                          className="px-3 py-2 rounded-lg bg-[#0EA5E9]"
                        >
                          <Text className="text-white text-sm">Accept</Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  );
                })}
              </ScrollView>
            </View>
          </View>
        )}
      </View>
      {renderReminderPickerModal()}
    </>
  );
}

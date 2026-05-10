import React, { useState, useEffect, useCallback } from "react";
import {
  View,
  Text,
  Image,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  Alert,
} from "react-native";
import {
  databases,
  storage,
  account,
  DATABASE_ID,
  PROFILES_COLLECTION_ID,
  PROFILE_KUDOS_COLLECTION_ID,
  STORAGE_BUCKET_ID,
  ID,
} from "../lib/appwrite";
import { Query, Permission, Role } from "react-native-appwrite";
import { Feather, FontAwesome } from "@expo/vector-icons";
import { useAuth } from "../lib/AuthContext";
import { parseProfileTags } from "../lib/profileTags";
import { applyKudosToggle } from "./utils/postInteractions";
import { blockUser, unblockUser, checkBlockStatus, getBlockStats } from "../services/blocking";
import { Ionicons } from "@expo/vector-icons";
import BlockWarningModal from "../components/BlockWarningModal";
import {
  cancelPendingFriendshipForPair,
  getFriendshipRelationshipState,
  requestFriendship,
} from "./utils/friendshipMutations";
import { events } from "../lib/events";

interface Profile {
  $id: string;
  displayName: string;
  bio?: string;
  avatarUrl?: string;
  status?: string;
  tags?: string[];
  availableToWork?: boolean;
  topSkills?: string[];
  memberType?: string | null;
}

const PROFILE_AVATAR_SIZE = 128;

const STATUS_LABELS: Record<string, string> = {
  online: "Online",
  busy: "Busy",
  offline: "Offline",
};

const STATUS_DOT_STYLES: Record<string, string> = {
  online: "bg-emerald-400",
  busy: "bg-amber-400",
  offline: "bg-red-400",
};

const OPEN_TO_WORK_BADGE_STYLE = "bg-emerald-500/15 border border-emerald-400/30";

const normalizeStatus = (value: unknown): keyof typeof STATUS_LABELS => {
  const key = String(value || "").toLowerCase();
  if (key === "away") return "busy";
  if (key in STATUS_LABELS) return key as keyof typeof STATUS_LABELS;
  return "online";
};

/** Cleans and deduplicates a stored list of profile skills. */
const parseTopSkills = (value: unknown): string[] => {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    if (typeof item !== "string") continue;
    const cleaned = item.trim().replace(/\s+/g, " ");
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(cleaned);
  }
  return out;
};

interface ProfileViewerScreenProps {
  userId: string;
  onBack: () => void;
  onMessage?: (userId: string) => void;
  onFriendshipStatusChange?: (
    targetUserId: string,
    status: "none" | "pending" | "accepted"
  ) => void;
}

/** Displays a member profile with friendship, kudos, and blocking actions. */
export default function ProfileViewerScreen({
  userId,
  onBack,
  onMessage,
  onFriendshipStatusChange,
}: ProfileViewerScreenProps) {
  const { user, membership  } = useAuth();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isEmailVerified, setIsEmailVerified] = useState(false);
  const [friendStatus, setFriendStatus] = useState<"self" | "none" | "pending" | "accepted">("none");
  const [friendshipLoading, setFriendshipLoading] = useState(true);
  const [sendingFriendRequest, setSendingFriendRequest] = useState(false);
  const [cancellingFriendRequest, setCancellingFriendRequest] = useState(false);
  const [kudosCount, setKudosCount] = useState(0);
  const [kudosGivenByMe, setKudosGivenByMe] = useState(false);
  const [kudosDocId, setKudosDocId] = useState<string | null>(null);
  const [kudosToggling, setKudosToggling] = useState(false);
  const [isBlockedByMe, setIsBlockedByMe] = useState(false);
  const [blockingInProgress, setBlockingInProgress] = useState(false);
  const [blockRemaining, setBlockRemaining] = useState<number | null>(null);
  const [checkingBlockStatus, setCheckingBlockStatus] = useState(true);
  const [showBlockWarning, setShowBlockWarning] = useState(false);

  /** Displays a consistent alert for block-related validation and failures. */
  const showBlockErrorAlert = (title: string, message: string) => {
    Alert.alert(title, message);
  };

  /** Detects duplicate-document errors returned by Appwrite kudos writes. */
  const isAlreadyExistsError = (err: any) => {
    const msg = String(err?.message || err || "").toLowerCase();
    return err?.code === 409 || msg.includes("already exists") || msg.includes("document with the requested id");
  };

  useEffect(() => {
    fetchProfile();
    fetchVerificationFlag();
    fetchFriendshipStatus();
  }, [userId, user?.$id]);

  useEffect(() => {
    if (!user || !userId || user.$id === userId) {
      setCheckingBlockStatus(false);
      return;
    }

    const checkBlock = async () => {
      setCheckingBlockStatus(true);
      try {
        const [statusResult, statsResult] = await Promise.all([
          checkBlockStatus(user.$id, userId),
          getBlockStats(user.$id)
        ]);

        if (statusResult.success && statusResult.data) {
          setIsBlockedByMe(statusResult.data.userBlockedTarget || false);
        }

        if (statsResult.success && statsResult.data) {
          setBlockRemaining(statsResult.data.remaining || 0);
        }
      } catch (error) {
        console.error("Error checking block status:", error);
      } finally {
        setCheckingBlockStatus(false);
      }
    };

    checkBlock();
  }, [user, userId]);

  useEffect(() => {
    if (!user?.$id || !userId) return;
    let isMounted = true;
    const checkKudos = async () => {
      try {
        const existing = await databases.listDocuments(
          DATABASE_ID,
          PROFILE_KUDOS_COLLECTION_ID,
          [
            Query.equal("profileId", userId),
            Query.equal("giverId", user.$id),
            Query.limit(1),
          ]
        );
        if (!isMounted) return;
        const existingDocId = existing.documents[0]?.$id;
        setKudosGivenByMe(!!existingDocId);
        setKudosDocId(existingDocId ?? null);
      }
      catch (err) {
        console.error("Error fetching profile kudos:", err);
      }
    };
    checkKudos();
    return () => {
      isMounted = false;
    };
  }, [userId, user?.$id]);

  /** Loads the viewed member profile and current kudos total. */
  const fetchProfile = async () => {
    try {
      const profileDoc = await databases.getDocument(
        DATABASE_ID,
        PROFILES_COLLECTION_ID,
        userId
      );
      setProfile(profileDoc as unknown as Profile);
      setKudosCount(profileDoc.kudosCount ?? 0)
    } catch (err: any) {
      console.error("Error fetching profile:", err);
      setError("Unable to load profile");
    } finally {
      setLoading(false);
    }
  };

  /** Confirms the block request against the backend and updates local state. */
  const executeBlock = async () => {
    if (!user || !membership) return;
    
    setBlockingInProgress(true);
    setShowBlockWarning(false);
    
    try {
      const result = await blockUser(
        user.$id,
        userId,
        membership.communityId
      );

      if (result.success) {
        setIsBlockedByMe(true);
        setFriendStatus("none");
        onFriendshipStatusChange?.(userId, "none");
        events.emitFriendshipsChanged();
        console.log(`Successfully blocked user: ${userId}`);
      } else {
        if (result.error?.includes("only block users you have been in a group with")) {
          showBlockErrorAlert(
            "Cannot Block User",
            "You can only block users you have been in a shuffle group with before."
          );
          console.error("Cannot block - users have never been in a group together");
        } else if (result.error?.includes("Max 50 blocks reached")) {
          showBlockErrorAlert(
            "Block Limit Reached",
            "You can only block up to 50 users."
          );
        } else {
          showBlockErrorAlert(
            "Block Failed",
            result.error || "Please try again."
          );
          console.error("Block failed:", result.error);
        }
      }
    } catch (error) {
      showBlockErrorAlert("Block Failed", "Please try again.");
      console.error("Exception during block operation:", error);
    } finally {
      setBlockingInProgress(false);
    }
  };

  /** Validates whether the viewed profile can be blocked before showing the warning modal. */
  const handleBlockUser = async () => {
    if (!user || !membership) {
      showBlockErrorAlert(
        "Cannot Block User",
        "You need an active community membership to block this user."
      );
      console.error("Cannot block - user not logged in or no membership");
      return;
    }
    
    if (user.$id === userId) {
      showBlockErrorAlert("Cannot Block User", "You cannot block yourself.");
      console.error("Cannot block self");
      return;
    }
    
    if (blockRemaining !== null && blockRemaining <= 0) {
      showBlockErrorAlert(
        "Block Limit Reached",
        "You can only block up to 50 users."
      );
      console.error("Block limit reached (50 max)");
      return;
    }

    setShowBlockWarning(true);
  };

  /** Removes a previously created block for the viewed member. */
  const handleUnblockUser = async () => {
    if (!user) {
      console.error("Cannot unblock - user not logged in");
      return;
    }

    setBlockingInProgress(true);
    try {
      const result = await unblockUser(user.$id, userId);

      if (result.success) {
        setIsBlockedByMe(false);
        events.emitFriendshipsChanged();
        console.log(`Successfully unblocked user: ${userId}`);
      } else {
        console.error("Unblock failed:", result.error);
      }
    } catch (error) {
      console.error("Exception during unblock operation:", error);
    } finally {
      setBlockingInProgress(false);
    }
  };

  /** Optimistically toggles kudos and reconciles the Appwrite document state. */
  const handleToggleKudos = useCallback(async () => {
    if (!user) return;
    if (kudosToggling || user?.$id === userId) return;
    const previous = {
      givenByMe: kudosGivenByMe,
      count: kudosCount,
    };
    const nextGivenByMe = !previous.givenByMe;
    const optimistic = applyKudosToggle(previous, nextGivenByMe);
    let kudosMutationSucceeded = false;
    setKudosToggling(true);
    setKudosGivenByMe(nextGivenByMe);
    setKudosCount(optimistic.count);
    try {
      if (nextGivenByMe) {
        try {
          const kudosDoc = await databases.createDocument(
            DATABASE_ID,
            PROFILE_KUDOS_COLLECTION_ID,
            ID.unique(),
            {
              profileId: userId,
              giverId: user.$id,
            },
            [
              Permission.read(Role.users()),
              Permission.delete(Role.user(user.$id)),
            ]
          );
          setKudosDocId(kudosDoc.$id);
          kudosMutationSucceeded = true;
        } catch (err) {
          if (!isAlreadyExistsError(err)) throw err;
          const existing = await databases.listDocuments(DATABASE_ID, PROFILE_KUDOS_COLLECTION_ID, [
            Query.equal("giverId", user.$id),
            Query.equal("profileId", userId),
            Query.limit(1),
          ]);
          const existingDocId = existing.documents[0]?.$id;
          if (!existingDocId) throw err;
          setKudosDocId(existingDocId);
          kudosMutationSucceeded = true;
        }
      }
      else {
        let docId = kudosDocId;
        if (!docId) {
          const existing = await databases.listDocuments(DATABASE_ID, PROFILE_KUDOS_COLLECTION_ID, [
            Query.equal("giverId", user.$id),
            Query.equal("profileId", userId),
            Query.limit(1),
          ]);
          docId = existing.documents[0]?.$id;
        }
        if (docId) {
          await databases.deleteDocument(DATABASE_ID, PROFILE_KUDOS_COLLECTION_ID, docId);
          setKudosDocId(null);
        }
        kudosMutationSucceeded = true;
      }
    }
    catch (error) {
      console.error("Failed to update kudos:", error);
      if (!kudosMutationSucceeded) {
        setKudosGivenByMe(previous.givenByMe);
        setKudosCount(previous.count);
        Alert.alert("Kudos could not be processed", "Please try again.");
      }
    }
    finally {
      setKudosToggling(false);
    }
  }, [user, userId, kudosGivenByMe, kudosCount, kudosToggling, kudosDocId]);

  /** Checks whether the signed-in account has a verified email address. */
  const fetchVerificationFlag = async () => {
    try {
      const me = await account.get();
      setIsEmailVerified(!!me.emailVerification);
    } catch {
      setIsEmailVerified(false);
    }
  };

  /** Loads the current friendship relationship between the viewer and this profile. */
  const fetchFriendshipStatus = async () => {
    if (!user) {
      setFriendStatus("none");
      setFriendshipLoading(false);
      return;
    }

    if (user.$id === userId) {
      setFriendStatus("self");
      setFriendshipLoading(false);
      return;
    }

    setFriendshipLoading(true);
    try {
      const relationship = await getFriendshipRelationshipState({
        currentUserId: user.$id,
        targetUserId: userId,
      });

      if (relationship.status === "accepted") {
        setFriendStatus("accepted");
      } else if (relationship.status === "pending_outbound") {
        setFriendStatus("pending");
      } else {
        setFriendStatus("none");
      }
    } catch (err) {
      console.warn("Failed to fetch friendship status", err);
      setFriendStatus("none");
    } finally {
      setFriendshipLoading(false);
    }
  };

  /** Sends a friend request to the viewed profile when eligible. */
  const handleAddFriend = async () => {
    if (!user || user.$id === userId || friendStatus !== "none" || sendingFriendRequest) {
      return;
    }

    setSendingFriendRequest(true);
    try {
      const status = await requestFriendship({
        currentUserId: user.$id,
        targetUserId: userId
      });

      setFriendStatus(status);
      onFriendshipStatusChange?.(userId, status);
      Alert.alert("Success", status === "accepted" ? "You are now friends!" : "Friend request sent.");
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
      setSendingFriendRequest(false);
    }
  };

  /** Prompts for and cancels an outbound pending friend request. */
  const handleCancelFriendRequest = () => {
    if (!user || friendStatus !== "pending" || cancellingFriendRequest) {
      return;
    }

    Alert.alert(
      "Cancel Friend Request",
      "Do you want to cancel this pending friend request?",
      [
        { text: "Keep", style: "cancel" },
        {
          text: "Cancel Request",
          style: "destructive",
          onPress: async () => {
            setCancellingFriendRequest(true);
            try {
              await cancelPendingFriendshipForPair({
                currentUserId: user.$id,
                targetUserId: userId,
              });
              setFriendStatus("none");
              onFriendshipStatusChange?.(userId, "none");
            } catch (err: any) {
              console.error("Failed to cancel friend request", err);
              Alert.alert("Couldn't cancel request", err?.message || "Please try again.");
            } finally {
              setCancellingFriendRequest(false);
            }
          },
        },
      ]
    );
  };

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

  /** Opens the DM action when available or shows a temporary fallback notice. */
  const handleMessage = () => {
    if (onMessage) {
      onMessage(userId);
    } else {
      Alert.alert("Coming Soon", "Direct messaging will be available soon!");
    }
  };

  if (loading || checkingBlockStatus) {
    return (
      <View className="flex-1 bg-[#000814] items-center justify-center">
        <ActivityIndicator size="large" color="#5eb3f8" />
      </View>
    );
  }

  if (error || !profile) {
    return (
      <View className="flex-1 bg-[#000814]">
        <View className="bg-[#050C19] border-b border-white/10 px-4 pt-12 pb-4">
          <TouchableOpacity onPress={onBack}>
            <Text className="text-[#5eb3f8] text-lg">← Back</Text>
          </TouchableOpacity>
        </View>
        <View className="flex-1 items-center justify-center">
          <Text className="text-slate-400">{error || "Profile not found"}</Text>
        </View>
      </View>
    );
  }

  const avatarUrl = getAvatarUrl(profile.avatarUrl);
  const topSkills = parseTopSkills(profile.topSkills);
  const statusKey = normalizeStatus(profile.status);
  const statusLabel = STATUS_LABELS[statusKey];
  const statusDotClass = STATUS_DOT_STYLES[statusKey];
  const availableToWork = Boolean(profile.availableToWork);
  const { interests, hasAlumniBadge } = parseProfileTags(
    profile.tags,
    profile.memberType
  );
  const hasTags = interests.length > 0;

  return (
    <View className="flex-1 bg-[#000814]">
      <View className="bg-[#050C19] border-b border-white/10 px-4 pt-12 pb-4">
        <TouchableOpacity onPress={onBack}>
          <Text className="text-[#5eb3f8] text-lg">← Back</Text>
        </TouchableOpacity>
      </View>

      <ScrollView className="flex-1">
        <View className="items-center pt-8 pb-6 px-4">
          {/* Large Avatar */}
          <View
            className="relative mb-4"
            style={{ width: PROFILE_AVATAR_SIZE, height: PROFILE_AVATAR_SIZE }}
          >
            <View
              className="rounded-full overflow-hidden"
              style={{ width: PROFILE_AVATAR_SIZE, height: PROFILE_AVATAR_SIZE }}
            >
              {avatarUrl ? (
                <Image
                  source={{ uri: avatarUrl }}
                  className="w-full h-full rounded-full"
                  resizeMode="cover"
                />
              ) : (
                <View className="w-full h-full rounded-full bg-[#01294D] items-center justify-center">
                  <Text className="text-[#5eb3f8] text-5xl font-bold">
                    {profile.displayName?.charAt(0)?.toUpperCase() || "?"}
                  </Text>
                </View>
              )}
            </View>

            <View className="absolute right-5 bottom-2">
              <View className="w-4 h-4 rounded-full bg-[#000814] items-center justify-center border border-white/10">
                <View className={`w-4 h-4 rounded-full ${statusDotClass}`} />
              </View>
            </View>
          </View>

          <View className="flex-row items-center justify-center">
            <Text className="text-white text-2xl font-bold text-center">
              {profile.displayName}
            </Text>

            {isEmailVerified && (
              <View className="ml-2 px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-400/30">
                <Text className="text-emerald-300 text-xs font-semibold">✔ Verified</Text>
              </View>
            )}

            {hasAlumniBadge && (
              <View className="ml-2 px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-400/30">
                <Text className="text-amber-300 text-xs font-semibold">🎓 Alumni</Text>
              </View>
            )}

            {isBlockedByMe && (
              <View className="ml-2 px-2 py-0.5 rounded-full bg-red-500/15 border border-red-400/30">
                <Text className="text-red-300 text-xs font-semibold">🚫 Blocked</Text>
              </View>
            )}
          </View>


          {/* Open To Work Badge */}
          {availableToWork && (
            <View className={`mt-2 px-3 py-1 rounded-full ${OPEN_TO_WORK_BADGE_STYLE}`}>
              <Text className="text-white text-sm font-medium">Open for Work</Text>
            </View>
          )}

          <View className="mt-3 px-3 py-1 rounded-full bg-[#01294D] flex-row items-center">
            <Feather name="star" size={14} color="#5eb3f8" />
            <Text className="text-[#5eb3f8] text-sm"> {kudosCount} Kudos</Text>
          </View>
        </View>

        <View className="px-4 mb-4">
          <View className="bg-[#050C19] border border-white/10 rounded-2xl p-4">
            <Text className="text-slate-400 text-sm font-medium mb-2">About</Text>
            {profile.bio ? (
              <Text className="text-white leading-relaxed">{profile.bio}</Text>
            ) : (
              <Text className="text-slate-500 italic">No bio provided</Text>
            )}
          </View>
        </View>

        <View className="px-4 mb-4">
          <View className="bg-[#050C19] border border-white/10 rounded-2xl p-4">
            <Text className="text-slate-400 text-sm font-medium mb-3">Top Skills</Text>
            {topSkills.length > 0 ? (
              <View className="flex-row flex-wrap" style={{ gap: 8 }}>
                {topSkills.map((skill, index) => (
                  <View
                    key={`${skill}-${index}`}
                    className="bg-[#0b2340] px-3 py-1.5 rounded-full border border-[#5eb3f8]/30"
                  >
                    <Text className="text-[#9bd2ff] text-sm font-medium">{skill}</Text>
                  </View>
                ))}
              </View>
            ) : (
              <Text className="text-slate-500 italic">No top skills added yet</Text>
            )}
          </View>
        </View>

        <View className="px-4 mb-6">
          <View className="bg-[#050C19] border border-white/10 rounded-2xl p-4">
            <Text className="text-slate-400 text-sm font-medium mb-3">Interests</Text>
            {hasTags ? (
              <View className="flex-row flex-wrap" style={{ gap: 8 }}>
                {interests.map((tag, index) => (
                  <View
                    key={`${tag}-${index}`}
                    className="bg-[#01294D] px-3 py-1.5 rounded-full"
                  >
                    <Text className="text-[#5eb3f8] text-sm font-medium">{tag}</Text>
                  </View>
                ))}
              </View>
            ) : (
              <Text className="text-slate-500 italic">No interests added yet</Text>
            )}
          </View>
        </View>

        <View className="px-4 pb-6 mt-2">
          {friendStatus !== "self" && (
            friendStatus === "accepted" ? (
              <TouchableOpacity
                onPress={handleMessage}
                className="bg-[#01294D] rounded-xl py-4 items-center"
              >
                <Text className="text-white font-semibold">💬  Send Message</Text>
              </TouchableOpacity>
            ) : friendshipLoading ? (
              <View className="bg-white/10 rounded-xl py-4 items-center">
                <Text className="text-slate-300 font-semibold">
                  Checking friendship...
                </Text>
              </View>
            ) : friendStatus === "pending" ? (
              <TouchableOpacity
                onPress={handleCancelFriendRequest}
                disabled={cancellingFriendRequest}
                className="bg-white/10 rounded-xl py-4 items-center"
              >
                <Text className="text-slate-300 font-semibold">
                  {cancellingFriendRequest ? "Cancelling..." : "⏳ Request Pending"}
                </Text>
                {!cancellingFriendRequest && (
                  <Text className="text-slate-500 text-xs mt-1">Tap to cancel</Text>
                )}
              </TouchableOpacity>
            ) : (
              <TouchableOpacity
                onPress={handleAddFriend}
                disabled={sendingFriendRequest}
                className={`rounded-xl py-4 items-center justify-center flex-row ${sendingFriendRequest ? "bg-[#01294D]/60" : "bg-[#01294D]"}`}
              >
                <Feather name="user-plus" size={18} color="white" />
                <Text className="text-white font-semibold">
                  {sendingFriendRequest ? "  Sending..." : "  Add Friend"}
                </Text>
              </TouchableOpacity>
            )
          )}
        </View>
        <View className="px-4 pb-6">
          {friendStatus !== "self" && (
            <TouchableOpacity
              onPress={handleToggleKudos}
              disabled={kudosToggling}
              className={`rounded-xl py-4 items-center justify-center flex-row ${
                kudosGivenByMe
                  ? "bg-amber-500/30 border border-amber-400/30"
                  : "bg-[#050C19] border border-[#5eb3f8]/30"
              }`}
            >
              <FontAwesome
                  name={kudosGivenByMe ? "star" : "star-o"}
                  size={18}
                  color={kudosGivenByMe ? "#fbbf24" : "#5eb3f8"}
                />
              <Text className={`${kudosGivenByMe ? "text-white" : "text-[#5eb3f8]"} font-semibold`}>
                {kudosToggling ? "  Updating..." : kudosGivenByMe ? "  Given!" : "  Give Kudos"}
              </Text>
            </TouchableOpacity>
          )}
        </View>
        
        <View className="px-4 pb-6">
          {friendStatus !== "self" && (
            <View className="mt-3">
              {isBlockedByMe ? (
                <TouchableOpacity
                  onPress={handleUnblockUser}
                  disabled={blockingInProgress}
                  className="bg-white/5 border border-white/10 rounded-xl py-4 items-center justify-center flex-row"
                >
                  {blockingInProgress ? (
                    <ActivityIndicator size="small" color="#5eb3f8" />
                  ) : (
                    <>
                      <Ionicons name="shield-checkmark" size={18} color="#5eb3f8" />
                      <Text className="text-[#5eb3f8] font-semibold ml-2">Unblock User</Text>
                    </>
                  )}
                </TouchableOpacity>
              ) : (
                <TouchableOpacity
                  onPress={handleBlockUser}
                  disabled={blockingInProgress}
                  className="bg-red-500/10 border border-red-500/30 rounded-xl py-4 items-center justify-center flex-row"
                >
                  {blockingInProgress ? (
                    <ActivityIndicator size="small" color="#fca5a5" />
                  ) : (
                    <>
                      <Ionicons name="shield-outline" size={18} color="#fca5a5" />
                      <Text className="text-red-200 font-semibold ml-2">Block User</Text>
                    </>
                  )}
                </TouchableOpacity>
              )}
            </View>
          )}
        </View>

        <BlockWarningModal
          visible={showBlockWarning}
          onClose={() => setShowBlockWarning(false)}
          onConfirm={executeBlock}
          friendName={profile?.displayName || "this user"}
          isFriend={friendStatus === "accepted"}
          loading={blockingInProgress}
        />
      
      </ScrollView>
    </View>
  );
}

import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
  Modal,
  Pressable,
  TextInput,
  Alert,
  Linking,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  InteractionManager,
} from "react-native";
import { useAuth } from "../lib/AuthContext";
import {
  databases,
  storage,
  DATABASE_ID,
  POSTS_COLLECTION_ID,
  POLLS_COLLECTION_ID,
  POLL_VOTES_COLLECTION_ID,
  COMMUNITIES_COLLECTION_ID,
  FEED_BUCKET_ID,
  FRIENDSHIPS_COLLECTION_ID,
  SHUFFLE_GROUPS_COLLECTION_ID,
  PROFILES_COLLECTION_ID,
  MESSAGES_COLLECTION_ID,
  POST_LIKES_COLLECTION_ID,
  POST_COMMENTS_COLLECTION_ID,
  POST_EXTERNAL_SHARES_COLLECTION_ID,
  PUBLIC_WEB_BASE_URL,
} from "../lib/appwrite";
import { ID, Permission, Query, Role } from "react-native-appwrite";
import { Feather, Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import ProfileHeader from "../components/ProfileHeader";
import MediaGrid from "../components/MediaGrid";
import MusicPlayer, { MusicPlayerInline } from "../components/MusicPlayer";
import PollCard from "../components/PollCard";
import {
  bumpPostShareCount,
  deletePostCommentCascade,
  syncPostCommentCount,
  syncPostLikeCount,
} from "../services/postCounters";
import { submitPollVote } from "../services/pollVotes";
import {
  applyCommentDecrement,
  applyCommentIncrement,
  applyLikeToggle,
  applyShareIncrement,
  buildCommentTree,
  collectCascadeCommentIds,
  deriveInteractionFromPost,
  type FeedCommentNode,
  type PostInteractionState,
} from "./utils/postInteractions";
import {
  buildPostSharePayload,
  serializePostSharePayload,
} from "./utils/postSharePayload";
import {
  applyPollVoteSnapshot,
  buildPollFeedState,
  computeOptimisticPollVote,
  isPollClosed,
  shouldShowPollResults,
} from "./utils/pollFeed";
import type { PollData, PollVoteDoc } from "../types/polls";

const CONTENT_CHAR_LIMIT = 280;
const POSTS_PER_PAGE = 20;
const COMMENTS_PER_POST = 200;
const LIKED_HEART_COLOR = "#E60023";

const AUDIO_EXTENSIONS = [".mp3", ".flac", ".ogg", ".wav", ".aac", ".m4a", ".wma", ".aiff", ".opus"];

/**
 * Detect whether a feed attachment should be treated as audio media.
 */
function isAudioFile(mimeType?: string, fileName?: string): boolean {
  if (mimeType && mimeType.startsWith("audio/")) return true;
  if (fileName) {
    const lowerName = fileName.toLowerCase();
    return AUDIO_EXTENSIONS.some((ext) => lowerName.endsWith(ext));
  }
  return false;
}

type FileMeta = { mimeType?: string; name?: string };
type FileMetaById = Record<string, FileMeta>;

const META_BATCH_SIZE = 100;

/**
 * Split an array into fixed-size chunks for batched requests.
 */
function chunk<T>(arr: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

/**
 * Load feed bucket metadata for a set of attachment file ids.
 */
async function fetchFileMetaByIds(ids: string[]): Promise<FileMetaById> {
  if (!ids.length) return {};

  const uniqueIds = Array.from(new Set(ids));
  const batches = chunk(uniqueIds, META_BATCH_SIZE);

  const results = await Promise.all(
    batches.map(async (batch) => {
      const res = await storage.listFiles(FEED_BUCKET_ID, [
        Query.equal("$id", batch),
        Query.limit(batch.length),
      ]);
      return res.files;
    })
  );

  const map: FileMetaById = {};
  for (const f of results.flat() as any[]) {
    map[f.$id] = { mimeType: f.mimeType, name: f.name };
  }
  return map;
}

/**
 * Shorten large counts for compact engagement labels.
 */
const formatCompactCount = (value: number) => {
  if (value >= 1000000) return `${(value / 1000000).toFixed(1)}M`;
  if (value >= 1000) return `${(value / 1000).toFixed(1)}K`;
  return `${value}`;
};

/**
 * Detect unknown-attribute errors for optional post schema fields.
 */
const isUnknownAttributeError = (err: any, attr: string) => {
  const msg = String(err?.message || err || "");
  return msg.includes(`Unknown attribute: "${attr}"`) || msg.includes(`Unknown attribute: '${attr}'`);
};

/**
 * Detect duplicate-document errors returned by Appwrite.
 */
const isAlreadyExistsError = (err: any) => {
  const msg = String(err?.message || err || "").toLowerCase();
  return err?.code === 409 || msg.includes("already exists") || msg.includes("document with the requested id");
};

interface Post {
  $id: string;
  $createdAt: string;
  communityId: string;
  authorId: string;
  type: string;
  title: string;
  content: string;
  mediaUrls?: string[];
  likeCount?: number;
  commentCount?: number;
  shareCount?: number;
}

interface PollDoc {
  $id: string;
  communityId?: string;
  authorId?: string;
  title?: string;
  options?: unknown;
  voteCounts?: unknown;
  totalVotes?: unknown;
  resultsVisibility?: unknown;
  allowUnvote?: unknown;
  closesAt?: unknown;
}

interface Community {
  $id: string;
  name: string;
  bannerUrl?: string;
  inviteCode: string;
  adminUserId: string;
}

interface PostComment {
  $id: string;
  $createdAt: string;
  communityId: string;
  postId: string;
  userId: string;
  authorName?: string;
  content: string;
  parentCommentId?: string | null;
  rootCommentId?: string | null;
}

interface ReplyTarget {
  $id: string;
  authorName?: string;
  rootCommentId?: string | null;
}

interface ShareTarget {
  conversationId: string;
  label: string;
  subtitle?: string;
  type: "group" | "dm";
}

/**
 * Render a single feed post card with media and interaction actions.
 */
function PostCard({
  post,
  fileMetaById,
  isVisible,
  interaction,
  likeBusy,
  isFocused,
  onToggleLike,
  onOpenComments,
  onOpenShare,
}: {
  post: Post;
  fileMetaById: FileMetaById;
  isVisible: boolean;
  interaction: PostInteractionState;
  likeBusy: boolean;
  isFocused: boolean;
  onToggleLike: () => void;
  onOpenComments: () => void;
  onOpenShare: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [showMusicPlayer, setShowMusicPlayer] = useState(false);
  const [activeMusicFileId, setActiveMusicFileId] = useState<string | null>(null);
  const [autoPlayOnOpen, setAutoPlayOnOpen] = useState(false);

  const [musicPlaybackState, setMusicPlaybackState] = useState<Record<string, {
    playing: boolean;
    position: number;
    duration: number;
  }>>({});

  const visibilityTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wasVisibleRef = useRef(isVisible);

  const shouldTruncate = post.content && post.content.length > CONTENT_CHAR_LIMIT;
  const displayContent =
    shouldTruncate && !expanded
      ? post.content.slice(0, CONTENT_CHAR_LIMIT) + "..."
      : post.content;

  const formatDate = (dateString: string) => {
    const date = new Date(dateString);
    return date.toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });
  };

  const audioFiles: string[] = [];
  const otherMedia: string[] = [];

  if (post.mediaUrls) {
    for (const url of post.mediaUrls) {
      const meta = fileMetaById[url];
      if (isAudioFile(meta?.mimeType, meta?.name)) {
        audioFiles.push(url);
      } else {
        otherMedia.push(url);
      }
    }
  }

  useEffect(() => {
    if (isVisible) {
      if (visibilityTimeoutRef.current) {
        clearTimeout(visibilityTimeoutRef.current);
        visibilityTimeoutRef.current = null;
      }
    } else if (wasVisibleRef.current && !isVisible) {
      visibilityTimeoutRef.current = setTimeout(() => {
        setMusicPlaybackState({});
      }, 5000);
    }
    wasVisibleRef.current = isVisible;

    return () => {
      if (visibilityTimeoutRef.current) {
        clearTimeout(visibilityTimeoutRef.current);
      }
    };
  }, [isVisible]);

  const handleTapMusicBlock = (fileId: string) => {
    setActiveMusicFileId(fileId);
    setAutoPlayOnOpen(false);
    setShowMusicPlayer(true);
  };

  const handleTapPlayButton = (fileId: string) => {
    setActiveMusicFileId(fileId);
    setAutoPlayOnOpen(true);
    setShowMusicPlayer(true);
  };

  const handlePlaybackUpdate = useCallback((state: { playing: boolean; position: number; duration: number }) => {
    if (activeMusicFileId) {
      setMusicPlaybackState((prev) => ({
        ...prev,
        [activeMusicFileId]: state,
      }));
    }
  }, [activeMusicFileId]);

  const handleClosePlayer = () => {
    setAutoPlayOnOpen(false);
    setShowMusicPlayer(false);
  };

  const getInitialPosition = (fileId: string) => {
    return musicPlaybackState[fileId]?.position || 0;
  };

  return (
    <View
      className={`border rounded-xl p-4 mb-3 ${isFocused
        ? "bg-[#071d33] border-[#5eb3f8]/40"
        : "bg-[#050C19] border-white/5"
        }`}
    >
      <View className="flex-row items-center mb-3">
        <View className="bg-[#01294D] px-2.5 py-1 rounded-full">
          <Text className="text-[#5eb3f8] text-xs font-medium">{post.type}</Text>
        </View>
        <Text className="text-slate-500 text-xs ml-2">
          {formatDate(post.$createdAt)}
        </Text>
      </View>

      <Text className="text-white font-semibold text-lg mb-2">{post.title}</Text>

      <Text className="text-slate-300 text-sm leading-relaxed">
        {displayContent}
      </Text>
      {shouldTruncate && (
        <TouchableOpacity onPress={() => setExpanded(!expanded)} className="mt-1">
          <Text className="text-[#5eb3f8] font-medium text-sm">
            {expanded ? "Show less" : "Show more"}
          </Text>
        </TouchableOpacity>
      )}

      {otherMedia.length > 0 && (
        <MediaGrid mediaUrls={otherMedia} fileMetaById={fileMetaById} isVisible={isVisible} />
      )}

      {audioFiles.map((fileId) => {
        const state = musicPlaybackState[fileId];
        const fileMeta = fileMetaById[fileId];
        return (
          <MusicPlayerInline
            key={fileId}
            fileId={fileId}
            bucketId={FEED_BUCKET_ID}
            isVisible={isVisible}
            playing={state?.playing || false}
            position={state?.position || 0}
            duration={state?.duration || 0}
            onTapBlock={() => handleTapMusicBlock(fileId)}
            onTapPlayButton={() => handleTapPlayButton(fileId)}
            fileName={fileMeta?.name}
          />
        );
      })}

      <View className="flex-row items-center justify-between mt-4 pt-3 border-t border-white/10">
        <TouchableOpacity
          testID="post-like-button"
          onPress={onToggleLike}
          disabled={likeBusy}
          accessibilityRole="button"
          accessibilityLabel={interaction.likedByMe ? "Unlike post" : "Like post"}
          className="flex-row items-center"
        >
          <Ionicons
            name={interaction.likedByMe ? "heart" : "heart-outline"}
            size={18}
            color={interaction.likedByMe ? LIKED_HEART_COLOR : "#FFFFFF"}
          />
          <Text className="text-white text-xs ml-1.5">
            {formatCompactCount(interaction.likeCount)}
          </Text>
        </TouchableOpacity>

        <TouchableOpacity onPress={onOpenComments} className="flex-row items-center">
          <Feather name="message-circle" size={18} color="#FFFFFF" />
          <Text className="text-white text-xs ml-1.5">
            {formatCompactCount(interaction.commentCount)}
          </Text>
        </TouchableOpacity>

        <TouchableOpacity onPress={onOpenShare} className="flex-row items-center">
          <Feather name="share-2" size={18} color="#FFFFFF" />
          <Text className="text-white text-xs ml-1.5">
            {formatCompactCount(interaction.shareCount)}
          </Text>
        </TouchableOpacity>
      </View>

      <Modal
        visible={showMusicPlayer}
        transparent={true}
        animationType="fade"
        onRequestClose={handleClosePlayer}
        statusBarTranslucent={true}
      >
        <View className="flex-1 bg-black/85 justify-end">
          <Pressable
            className="flex-1"
            onPress={handleClosePlayer}
          />
          <View className="pb-8">
            <MusicPlayer
              fileId={activeMusicFileId || ""}
              bucketId={FEED_BUCKET_ID}
              isVisible={showMusicPlayer}
              onClose={handleClosePlayer}
              autoPlay={autoPlayOnOpen}
              initialPosition={activeMusicFileId ? getInitialPosition(activeMusicFileId) : 0}
              onPlaybackUpdate={handlePlaybackUpdate}
              fileName={activeMusicFileId ? fileMetaById[activeMusicFileId]?.name : null}
            />
          </View>
        </View>
      </Modal>
    </View>
  );
}

interface FeedScreenProps {
  onViewAdminProfile?: (userId: string) => void;
  onEditProfile?: () => void;
  onSettings?: () => void;
  onSignOut?: () => void;
  focusPostId?: string | null;
  onFocusHandled?: () => void;
}

/**
 * Render the community feed with posts, polls, comments, and sharing flows.
 */
export default function FeedScreen({
  onViewAdminProfile,
  onEditProfile,
  onSettings,
  onSignOut,
  focusPostId,
  onFocusHandled,
}: FeedScreenProps) {
  const { membership, logout, user, profile } = useAuth();
  const insets = useSafeAreaInsets();
  const [community, setCommunity] = useState<Community | null>(null);
  const [posts, setPosts] = useState<Post[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [fileMetaById, setFileMetaById] = useState<FileMetaById>({});
  const [hasMore, setHasMore] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [viewableItems, setViewableItems] = useState<string[]>([]);

  const [postInteractions, setPostInteractions] = useState<Record<string, PostInteractionState>>({});
  const [likeDocByPostId, setLikeDocByPostId] = useState<Record<string, string>>({});
  const [likingPostIds, setLikingPostIds] = useState<Record<string, boolean>>({});
  const [pollsByPostId, setPollsByPostId] = useState<Record<string, PollData>>({});
  const [userPollVotesByPostId, setUserPollVotesByPostId] = useState<Record<string, number | null>>({});
  const [votingPollPostIds, setVotingPollPostIds] = useState<Record<string, boolean>>({});

  const [commentsByPostId, setCommentsByPostId] = useState<Record<string, PostComment[]>>({});
  const [commentsLoadingPostId, setCommentsLoadingPostId] = useState<string | null>(null);
  const [commentsModalPost, setCommentsModalPost] = useState<Post | null>(null);
  const [commentInput, setCommentInput] = useState("");
  const [replyTarget, setReplyTarget] = useState<ReplyTarget | null>(null);
  const [postingComment, setPostingComment] = useState(false);
  const [isCommentComposerOpen, setIsCommentComposerOpen] = useState(false);
  const [deletingCommentIds, setDeletingCommentIds] = useState<Record<string, boolean>>({});

  const [shareModalPost, setShareModalPost] = useState<Post | null>(null);
  const [shareTargets, setShareTargets] = useState<ShareTarget[]>([]);
  const [shareTargetsLoading, setShareTargetsLoading] = useState(false);
  const [sharingConversationId, setSharingConversationId] = useState<string | null>(null);
  const [creatingExternalLink, setCreatingExternalLink] = useState(false);
  const [externalShareLink, setExternalShareLink] = useState<string | null>(null);

  const [highlightedPostId, setHighlightedPostId] = useState<string | null>(null);
  const [isFeedListReady, setIsFeedListReady] = useState(false);

  const listRef = useRef<FlatList<Post>>(null);
  const commentInputRef = useRef<TextInput>(null);
  const pendingScrollIndexRef = useRef<number | null>(null);
  const scrollRetryCountRef = useRef(0);
  const pendingScrollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pollStateContextRef = useRef<{ userId: string | null; communityId: string | null }>({
    userId: user?.$id ?? null,
    communityId: membership?.communityId ?? null,
  });

  const onViewableItemsChanged = useCallback(
    ({ viewableItems: items }: { viewableItems: Array<{ item: Post }> }) => {
      const visibleIds = items.map((entry) => entry.item.$id);
      setViewableItems(visibleIds);
    },
    []
  );

  const viewabilityConfig = useMemo(
    () => ({ itemVisiblePercentThreshold: 50 }),
    []
  );

  const clearPendingScrollTimer = useCallback(() => {
    if (!pendingScrollTimerRef.current) return;
    clearTimeout(pendingScrollTimerRef.current);
    pendingScrollTimerRef.current = null;
  }, []);

  const runPendingScroll = useCallback((delayMs = 0) => {
    if (!isFeedListReady) return;
    const targetIndex = pendingScrollIndexRef.current;
    if (targetIndex === null) return;

    clearPendingScrollTimer();
    pendingScrollTimerRef.current = setTimeout(() => {
      pendingScrollTimerRef.current = null;
      InteractionManager.runAfterInteractions(() => {
        const list = listRef.current;
        const latestTarget = pendingScrollIndexRef.current;
        if (!list || latestTarget === null) return;
        list.scrollToIndex({ index: latestTarget, animated: true, viewPosition: 0 });
      });
    }, delayMs);
  }, [clearPendingScrollTimer, isFeedListReady]);

  const scrollToPostIndex = useCallback((index: number) => {
    pendingScrollIndexRef.current = index;
    scrollRetryCountRef.current = 0;
    runPendingScroll();
  }, [runPendingScroll]);

  useEffect(() => {
    runPendingScroll(40);
  }, [posts.length, runPendingScroll]);

  useEffect(() => {
    return () => {
      clearPendingScrollTimer();
    };
  }, [clearPendingScrollTimer]);

  useEffect(() => {
    if (!isCommentComposerOpen) return;
    const timer = setTimeout(() => {
      commentInputRef.current?.focus();
    }, 60);
    return () => clearTimeout(timer);
  }, [isCommentComposerOpen, commentsModalPost]);

  useEffect(() => {
    pollStateContextRef.current = {
      userId: user?.$id ?? null,
      communityId: membership?.communityId ?? null,
    };
  }, [membership?.communityId, user?.$id]);

  useEffect(() => {
    setUserPollVotesByPostId({});
    setVotingPollPostIds({});
  }, [user?.$id]);

  const upsertInteractionsFromPosts = useCallback((nextPosts: Post[]) => {
    if (!nextPosts.length) return;

    setPostInteractions((prev) => {
      const next = { ...prev };
      for (const post of nextPosts) {
        const existing = next[post.$id];
        const derived = deriveInteractionFromPost(post, existing?.likedByMe || false);
        next[post.$id] = derived;
      }
      return next;
    });
  }, []);

  const syncLikedStateForPosts = useCallback(async (targetPosts: Post[]) => {
    if (!user || !targetPosts.length) return;

    const postIds = targetPosts.map((p) => p.$id);
    try {
      const response = await databases.listDocuments(
        DATABASE_ID,
        POST_LIKES_COLLECTION_ID,
        [
          Query.equal("userId", user.$id),
          Query.equal("postId", postIds),
          Query.limit(100),
        ]
      );

      const likedByPost = new Set<string>();
      const likeDocMap: Record<string, string> = {};

      for (const doc of response.documents as any[]) {
        likedByPost.add(doc.postId);
        likeDocMap[doc.postId] = doc.$id;
      }

      setLikeDocByPostId((prev) => ({ ...prev, ...likeDocMap }));
      setPostInteractions((prev) => {
        const next = { ...prev };
        for (const post of targetPosts) {
          const existing = next[post.$id] || deriveInteractionFromPost(post, false);
          next[post.$id] = {
            ...existing,
            likedByMe: likedByPost.has(post.$id),
          };
        }
        return next;
      });
    } catch (error) {
      console.warn("Failed to fetch like state:", error);
    }
  }, [user]);

  const enrichPollStateForPosts = useCallback(async (targetPosts: Post[], replace = false) => {
    const requestUserId = user?.$id ?? null;
    const requestCommunityId = membership?.communityId ?? null;
    const hasContextChanged = () => {
      const current = pollStateContextRef.current;
      return current.userId !== requestUserId || current.communityId !== requestCommunityId;
    };

    const pollPostIds = Array.from(
      new Set(
        targetPosts
          .filter((post) => String(post.type || "").toLowerCase() === "poll")
          .map((post) => post.$id)
      )
    );

    if (pollPostIds.length === 0) {
      if (replace && !hasContextChanged()) {
        setPollsByPostId({});
        setUserPollVotesByPostId({});
      }
      return;
    }

    try {
      const pollDocs: PollDoc[] = [];
      for (const batch of chunk(pollPostIds, 100)) {
        const response = await databases.listDocuments(
          DATABASE_ID,
          POLLS_COLLECTION_ID,
          [
            Query.equal("$id", batch),
            Query.limit(batch.length),
          ]
        );
        pollDocs.push(...(response.documents as unknown as PollDoc[]));
      }

      if (hasContextChanged()) return;

      const voteDocs: PollVoteDoc[] = [];
      if (user?.$id) {
        for (const batch of chunk(pollPostIds, 100)) {
          const response = await databases.listDocuments(
            DATABASE_ID,
            POLL_VOTES_COLLECTION_ID,
            [
              Query.equal("postId", batch),
              Query.equal("userId", user.$id),
              Query.limit(batch.length),
            ]
          );
          voteDocs.push(...(response.documents as unknown as PollVoteDoc[]));
        }
      }

      if (hasContextChanged()) return;

      const pollState = buildPollFeedState({
        posts: targetPosts,
        pollDocs,
        voteDocs,
      });

      setPollsByPostId((prev) => {
        const next = replace ? {} : { ...prev };
        for (const postId of pollPostIds) {
          delete next[postId];
        }
        return {
          ...next,
          ...pollState.pollsByPostId,
        };
      });

      setUserPollVotesByPostId((prev) => {
        const next = replace ? {} : { ...prev };
        for (const postId of pollPostIds) {
          if (Object.prototype.hasOwnProperty.call(pollState.userVotesByPostId, postId)) {
            next[postId] = pollState.userVotesByPostId[postId] ?? null;
          } else {
            next[postId] = null;
          }
        }
        return next;
      });
    } catch (error) {
      console.warn("Failed to fetch poll state:", error);
      if (replace && !hasContextChanged()) {
        setPollsByPostId({});
        setUserPollVotesByPostId({});
      }
    }
  }, [membership?.communityId, user?.$id]);

  const fetchShareTargets = useCallback(async () => {
    if (!user || !membership) return;

    setShareTargetsLoading(true);
    try {
      const targets: ShareTarget[] = [];

      const [groupRes, asARes, asBRes] = await Promise.all([
        databases.listDocuments(
          DATABASE_ID,
          SHUFFLE_GROUPS_COLLECTION_ID,
          [
            Query.equal("communityId", membership.communityId),
            Query.equal("active", true),
            Query.contains("members", user.$id),
            Query.limit(1),
          ]
        ),
        databases.listDocuments(
          DATABASE_ID,
          FRIENDSHIPS_COLLECTION_ID,
          [
            Query.equal("userA", user.$id),
            Query.equal("status", "accepted"),
            Query.limit(100),
          ]
        ),
        databases.listDocuments(
          DATABASE_ID,
          FRIENDSHIPS_COLLECTION_ID,
          [
            Query.equal("userB", user.$id),
            Query.equal("status", "accepted"),
            Query.limit(100),
          ]
        ),
      ]);

      const activeGroup = groupRes.documents[0] as any;
      if (activeGroup?.$id) {
        targets.push({
          conversationId: activeGroup.$id,
          label: `Share to Shuffle Group #${activeGroup.roundNumber || ""}`.trim(),
          subtitle: "Group chat",
          type: "group",
        });
      }

      const friendshipDocs = [...asARes.documents, ...asBRes.documents] as any[];
      const friendIds = Array.from(new Set(friendshipDocs.map((doc) => (doc.userA === user.$id ? doc.userB : doc.userA))));

      if (friendIds.length > 0) {
        const profileById: Record<string, { displayName?: string }> = {};

        const batches = chunk(friendIds, 100);
        for (const batch of batches) {
          const profileRes = await databases.listDocuments(
            DATABASE_ID,
            PROFILES_COLLECTION_ID,
            [
              Query.equal("$id", batch),
              Query.limit(batch.length),
            ]
          );
          for (const doc of profileRes.documents as any[]) {
            profileById[doc.$id] = { displayName: doc.displayName };
          }
        }

        const dmTargets = friendIds
          .map((friendId) => {
            const displayName = profileById[friendId]?.displayName || "Friend";
            const conversationId = `dm_${[user.$id, friendId].sort().join("_")}`;
            return {
              conversationId,
              label: `Share to ${displayName}`,
              subtitle: "Direct message",
              type: "dm" as const,
            };
          })
          .sort((a, b) => a.label.localeCompare(b.label));

        targets.push(...dmTargets);
      }

      setShareTargets(targets);
    } catch (error) {
      console.warn("Failed to load share targets:", error);
      setShareTargets([]);
    } finally {
      setShareTargetsLoading(false);
    }
  }, [membership, user]);

  const fetchCommunityAndPosts = useCallback(async () => {
    if (!membership) return;

    try {
      const communityDoc = await databases.getDocument(
        DATABASE_ID,
        COMMUNITIES_COLLECTION_ID,
        membership.communityId
      );
      setCommunity(communityDoc as unknown as Community);

      const response = await databases.listDocuments(
        DATABASE_ID,
        POSTS_COLLECTION_ID,
        [
          Query.equal("communityId", membership.communityId),
          Query.orderDesc("$createdAt"),
          Query.limit(POSTS_PER_PAGE),
        ]
      );
      const nextPosts = response.documents as unknown as Post[];
      setPosts(nextPosts);
      upsertInteractionsFromPosts(nextPosts);
      void syncLikedStateForPosts(nextPosts);
      void enrichPollStateForPosts(nextPosts, true);

      setHasMore(nextPosts.length === POSTS_PER_PAGE);

      const allMedia = nextPosts.flatMap((p) => p.mediaUrls ?? []);
      const storageIds = allMedia.filter((x) => !x.includes("http"));

      if (storageIds.length) {
        const meta = await fetchFileMetaByIds(storageIds);
        setFileMetaById((prev) => ({ ...prev, ...meta }));
      }
    } catch (error) {
      console.error("Error fetching data:", error);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [membership, syncLikedStateForPosts, upsertInteractionsFromPosts, enrichPollStateForPosts]);

  useEffect(() => {
    fetchCommunityAndPosts();
  }, [fetchCommunityAndPosts]);

  useEffect(() => {
    void fetchShareTargets();
  }, [fetchShareTargets]);

  useEffect(() => {
    if (!focusPostId || !membership || loading) return;

    let cancelled = false;

    const focusPost = async () => {
      const index = posts.findIndex((post) => post.$id === focusPostId);
      if (index >= 0) {
        scrollToPostIndex(index);
        setHighlightedPostId(focusPostId);
        onFocusHandled?.();
        return;
      }

      try {
        const doc = await databases.getDocument(
          DATABASE_ID,
          POSTS_COLLECTION_ID,
          focusPostId
        );

        const postDoc = doc as unknown as Post;
        if (cancelled) return;

        if (postDoc.communityId !== membership.communityId) {
          Alert.alert("Post unavailable", "This shared post is not in your community feed.");
          return;
        }

        setPosts((prev) => {
          const next = [postDoc, ...prev.filter((p) => p.$id !== postDoc.$id)];
          return next;
        });
        upsertInteractionsFromPosts([postDoc]);
        void syncLikedStateForPosts([postDoc]);
        void enrichPollStateForPosts([postDoc], false);

        const allMedia = postDoc.mediaUrls ?? [];
        const storageIds = allMedia.filter((x) => !x.includes("http"));
        if (storageIds.length) {
          const meta = await fetchFileMetaByIds(storageIds);
          setFileMetaById((prev) => ({ ...prev, ...meta }));
        }

        scrollToPostIndex(0);
        setHighlightedPostId(postDoc.$id);
      } catch {
        if (!cancelled) {
          Alert.alert("Post unavailable", "We couldn't find this shared post.");
        }
      } finally {
        if (!cancelled) {
          onFocusHandled?.();
        }
      }
    };

    void focusPost();

    return () => {
      cancelled = true;
    };
  }, [focusPostId, loading, membership, onFocusHandled, posts, scrollToPostIndex, syncLikedStateForPosts, upsertInteractionsFromPosts, enrichPollStateForPosts]);

  useEffect(() => {
    if (!highlightedPostId) return;
    const timer = setTimeout(() => setHighlightedPostId(null), 3500);
    return () => clearTimeout(timer);
  }, [highlightedPostId]);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    fetchCommunityAndPosts();
    void fetchShareTargets();
  }, [fetchCommunityAndPosts, fetchShareTargets]);

  const loadMorePosts = useCallback(async () => {
    if (loadingMore || !hasMore || posts.length === 0 || !membership) return;

    setLoadingMore(true);
    try {
      const lastPostId = posts[posts.length - 1].$id;

      const response = await databases.listDocuments(
        DATABASE_ID,
        POSTS_COLLECTION_ID,
        [
          Query.equal("communityId", membership.communityId),
          Query.orderDesc("$createdAt"),
          Query.limit(POSTS_PER_PAGE),
          Query.cursorAfter(lastPostId),
        ]
      );

      const newPosts = response.documents as unknown as Post[];

      if (newPosts.length < POSTS_PER_PAGE) {
        setHasMore(false);
      }

      if (newPosts.length > 0) {
        setPosts((prev) => [...prev, ...newPosts]);
        upsertInteractionsFromPosts(newPosts);
        void syncLikedStateForPosts(newPosts);
        void enrichPollStateForPosts(newPosts, false);

        const allMedia = newPosts.flatMap((p) => p.mediaUrls ?? []);
        const storageIds = allMedia.filter((x) => !x.includes("http"));

        if (storageIds.length) {
          const meta = await fetchFileMetaByIds(storageIds);
          setFileMetaById((prev) => ({ ...prev, ...meta }));
        }
      }
    } catch (error) {
      console.error("Error loading more posts:", error);
    } finally {
      setLoadingMore(false);
    }
  }, [loadingMore, hasMore, posts, membership, syncLikedStateForPosts, upsertInteractionsFromPosts, enrichPollStateForPosts]);

  const patchPostCounters = useCallback((postId: string, patch: Partial<Pick<Post, "likeCount" | "commentCount" | "shareCount">>) => {
    setPosts((prev) => prev.map((post) => (post.$id === postId ? { ...post, ...patch } : post)));
  }, []);

  const handleToggleLike = useCallback(async (post: Post) => {
    if (!user || !membership) return;
    if (likingPostIds[post.$id]) return;

    const previous = postInteractions[post.$id] || deriveInteractionFromPost(post, false);
    const nextLikedByMe = !previous.likedByMe;
    const optimistic = applyLikeToggle(previous, nextLikedByMe);
    let likeMutationSucceeded = false;

    setLikingPostIds((prev) => ({ ...prev, [post.$id]: true }));
    setPostInteractions((prev) => ({ ...prev, [post.$id]: optimistic }));
    patchPostCounters(post.$id, { likeCount: optimistic.likeCount });

    try {
      if (nextLikedByMe) {
        try {
          const likeDoc = await databases.createDocument(
            DATABASE_ID,
            POST_LIKES_COLLECTION_ID,
            ID.unique(),
            {
              communityId: membership.communityId,
              postId: post.$id,
              userId: user.$id,
            },
            [
              Permission.read(Role.users()),
              Permission.update(Role.user(user.$id)),
              Permission.delete(Role.user(user.$id)),
            ]
          );
          setLikeDocByPostId((prev) => ({ ...prev, [post.$id]: likeDoc.$id }));
          likeMutationSucceeded = true;
        } catch (err) {
          if (!isAlreadyExistsError(err)) throw err;

          const existing = await databases.listDocuments(
            DATABASE_ID,
            POST_LIKES_COLLECTION_ID,
            [
              Query.equal("postId", post.$id),
              Query.equal("userId", user.$id),
              Query.limit(1),
            ]
          );

          const existingDocId = existing.documents[0]?.$id;
          if (!existingDocId) throw err;

          setLikeDocByPostId((prev) => ({ ...prev, [post.$id]: existingDocId }));
          likeMutationSucceeded = true;
        }
      } else {
        let likeDocId = likeDocByPostId[post.$id];
        if (!likeDocId) {
          const existing = await databases.listDocuments(
            DATABASE_ID,
            POST_LIKES_COLLECTION_ID,
            [
              Query.equal("postId", post.$id),
              Query.equal("userId", user.$id),
              Query.limit(1),
            ]
          );
          likeDocId = existing.documents[0]?.$id;
        }

        if (likeDocId) {
          await databases.deleteDocument(DATABASE_ID, POST_LIKES_COLLECTION_ID, likeDocId);
          setLikeDocByPostId((prev) => {
            const next = { ...prev };
            delete next[post.$id];
            return next;
          });
        }
        likeMutationSucceeded = true;
      }

      try {
        const counterResult = await syncPostLikeCount(post.$id);
        if (typeof counterResult.likeCount === "number") {
          const serverLikeCount = Math.max(0, Math.floor(counterResult.likeCount));
          setPostInteractions((prev) => {
            const current = prev[post.$id] || optimistic;
            return {
              ...prev,
              [post.$id]: {
                ...current,
                likedByMe: nextLikedByMe,
                likeCount: serverLikeCount,
              },
            };
          });
          patchPostCounters(post.$id, { likeCount: serverLikeCount });
        }
      } catch (counterErr) {
        console.warn("Like counter sync failed:", counterErr);
      }
    } catch (error) {
      console.error("Failed to update like:", error);
      if (!likeMutationSucceeded) {
        setPostInteractions((prev) => ({ ...prev, [post.$id]: previous }));
        patchPostCounters(post.$id, { likeCount: previous.likeCount });
        Alert.alert("Like could not be processed", "Please try again.");
      }
    } finally {
      setLikingPostIds((prev) => {
        const next = { ...prev };
        delete next[post.$id];
        return next;
      });
    }
  }, [user, membership, likingPostIds, postInteractions, patchPostCounters, likeDocByPostId]);

  const handleVotePoll = useCallback(async (post: Post, tappedIndex: number) => {
    if (!user) return;
    if (votingPollPostIds[post.$id]) return;

    const poll = pollsByPostId[post.$id];
    if (!poll) return;

    if (tappedIndex < 0 || tappedIndex >= poll.options.length) return;
    if (isPollClosed(poll)) {
      Alert.alert("Poll closed", "Voting for this poll has ended.");
      return;
    }

    const currentSelection = userPollVotesByPostId[post.$id] ?? null;
    if (!poll.allowUnvote && currentSelection !== null) {
      Alert.alert("Vote locked", "You can't change your vote on this poll.");
      return;
    }

    const optimistic = computeOptimisticPollVote({
      poll,
      currentSelection,
      tappedIndex,
    });

    const previousPoll = poll;
    const previousSelection = currentSelection;

    setVotingPollPostIds((prev) => ({ ...prev, [post.$id]: true }));
    setPollsByPostId((prev) => ({
      ...prev,
      [post.$id]: optimistic.nextPoll,
    }));
    setUserPollVotesByPostId((prev) => ({
      ...prev,
      [post.$id]: optimistic.nextSelection,
    }));

    try {
      const snapshot = await submitPollVote(post.$id, optimistic.submitOptionIndex);
      setPollsByPostId((prev) => {
        const currentPoll = prev[post.$id] || optimistic.nextPoll;
        const next = applyPollVoteSnapshot({
          poll: currentPoll,
          selectedOptionIndex: snapshot.selectedOptionIndex,
          voteCounts: snapshot.voteCounts,
          totalVotes: snapshot.totalVotes,
        });

        return {
          ...prev,
          [post.$id]: next.poll,
        };
      });
      setUserPollVotesByPostId((prev) => ({
        ...prev,
        [post.$id]: snapshot.selectedOptionIndex,
      }));
    } catch (error) {
      console.error("Failed to submit poll vote:", error);
      setPollsByPostId((prev) => ({
        ...prev,
        [post.$id]: previousPoll,
      }));
      setUserPollVotesByPostId((prev) => ({
        ...prev,
        [post.$id]: previousSelection,
      }));
      const message = String((error as { message?: string })?.message || "");
      if (message.toLowerCase().includes("poll is closed")) {
        Alert.alert("Poll closed", "Voting for this poll has ended.");
      } else {
        Alert.alert("Vote failed", "Please try again.");
      }
    } finally {
      setVotingPollPostIds((prev) => {
        const next = { ...prev };
        delete next[post.$id];
        return next;
      });
    }
  }, [pollsByPostId, user, userPollVotesByPostId, votingPollPostIds]);

  const fetchPostComments = useCallback(async (postId: string) => {
    setCommentsLoadingPostId(postId);
    try {
      const response = await databases.listDocuments(
        DATABASE_ID,
        POST_COMMENTS_COLLECTION_ID,
        [
          Query.equal("postId", postId),
          Query.orderAsc("$createdAt"),
          Query.limit(COMMENTS_PER_POST),
        ]
      );
      setCommentsByPostId((prev) => ({
        ...prev,
        [postId]: response.documents as unknown as PostComment[],
      }));
    } catch (error) {
      console.error("Failed to fetch comments:", error);
      Alert.alert("Comments unavailable", "Unable to load comments right now.");
    } finally {
      setCommentsLoadingPostId(null);
    }
  }, []);

  const openComments = useCallback((post: Post) => {
    setCommentsModalPost(post);
    setReplyTarget(null);
    setCommentInput("");
    setIsCommentComposerOpen(false);
    setDeletingCommentIds({});
    if (!commentsByPostId[post.$id]) {
      void fetchPostComments(post.$id);
    }
  }, [commentsByPostId, fetchPostComments]);

  const submitComment = useCallback(async () => {
    if (!commentsModalPost || !membership || !user) return;

    const content = commentInput.trim();
    if (!content) return;

    setPostingComment(true);
    try {
      const created = await databases.createDocument(
        DATABASE_ID,
        POST_COMMENTS_COLLECTION_ID,
        ID.unique(),
        {
          communityId: membership.communityId,
          postId: commentsModalPost.$id,
          userId: user.$id,
          authorName: profile?.displayName || "Member",
          content,
          parentCommentId: replyTarget?.$id || null,
          rootCommentId: replyTarget?.rootCommentId || replyTarget?.$id || null,
        },
        [
          Permission.read(Role.users()),
          Permission.update(Role.user(user.$id)),
          Permission.delete(Role.user(user.$id)),
        ]
      );

      const createdComment = created as unknown as PostComment;
      setCommentsByPostId((prev) => ({
        ...prev,
        [commentsModalPost.$id]: [...(prev[commentsModalPost.$id] || []), createdComment],
      }));

      const previous = postInteractions[commentsModalPost.$id] || deriveInteractionFromPost(commentsModalPost, false);
      const next = applyCommentIncrement(previous);
      setPostInteractions((prev) => ({ ...prev, [commentsModalPost.$id]: next }));
      patchPostCounters(commentsModalPost.$id, { commentCount: next.commentCount });

      try {
        const counterResult = await syncPostCommentCount(commentsModalPost.$id);
        if (typeof counterResult.commentCount === "number") {
          const serverCommentCount = Math.max(0, Math.floor(counterResult.commentCount));
          setPostInteractions((prev) => {
            const current = prev[commentsModalPost.$id] || next;
            return {
              ...prev,
              [commentsModalPost.$id]: {
                ...current,
                commentCount: serverCommentCount,
              },
            };
          });
          patchPostCounters(commentsModalPost.$id, { commentCount: serverCommentCount });
        }
      } catch (counterErr) {
        console.warn("Comment counter sync failed:", counterErr);
      }

      setCommentInput("");
      setReplyTarget(null);
      setIsCommentComposerOpen(false);
    } catch (error) {
      console.error("Failed to comment:", error);
      Alert.alert("Comment failed", "Please try again.");
    } finally {
      setPostingComment(false);
    }
  }, [commentsModalPost, membership, user, commentInput, replyTarget, profile?.displayName, postInteractions, patchPostCounters]);

  const deleteCommentCascade = useCallback(async (comment: FeedCommentNode) => {
    if (!commentsModalPost || !user) return;
    if (comment.userId !== user.$id) return;
    if (deletingCommentIds[comment.$id]) return;

    const postId = commentsModalPost.$id;
    const localComments = commentsByPostId[postId] || [];
    const localCascadeIds = collectCascadeCommentIds(localComments, comment.$id);
    const fallbackDeletedCount = localCascadeIds.length > 0 ? localCascadeIds.length : 1;

    setDeletingCommentIds((prev) => ({ ...prev, [comment.$id]: true }));
    try {
      const result = await deletePostCommentCascade(postId, comment.$id);
      const serverDeletedIds = Array.isArray(result.deletedCommentIds)
        ? result.deletedCommentIds.filter((value): value is string => typeof value === "string" && value.length > 0)
        : [];
      const deletedSet = new Set(serverDeletedIds.length > 0 ? serverDeletedIds : localCascadeIds);
      deletedSet.add(comment.$id);

      setCommentsByPostId((prev) => {
        const next = { ...prev };
        const existing = next[postId] || [];
        next[postId] = existing.filter((entry) => !deletedSet.has(entry.$id));
        return next;
      });

      setReplyTarget((prev) => (prev && deletedSet.has(prev.$id) ? null : prev));
      setCommentInput((prev) => {
        if (!replyTarget || !deletedSet.has(replyTarget.$id)) return prev;
        return "";
      });
      setIsCommentComposerOpen((prev) => {
        if (!replyTarget || !deletedSet.has(replyTarget.$id)) return prev;
        return false;
      });

      const previousInteraction =
        postInteractions[postId] || deriveInteractionFromPost(commentsModalPost, false);
      const optimisticCount = applyCommentDecrement(previousInteraction, deletedSet.size || fallbackDeletedCount);
      const serverCommentCount =
        typeof result.commentCount === "number"
          ? Math.max(0, Math.floor(result.commentCount))
          : optimisticCount.commentCount;

      setPostInteractions((prev) => {
        const current = prev[postId] || previousInteraction;
        return {
          ...prev,
          [postId]: {
            ...current,
            commentCount: serverCommentCount,
          },
        };
      });
      patchPostCounters(postId, { commentCount: serverCommentCount });
    } catch (error) {
      console.error("Failed to delete comment:", error);
      Alert.alert("Delete failed", "Unable to delete this comment right now.");
    } finally {
      setDeletingCommentIds((prev) => {
        const next = { ...prev };
        delete next[comment.$id];
        return next;
      });
    }
  }, [commentsModalPost, user, deletingCommentIds, commentsByPostId, replyTarget, postInteractions, patchPostCounters]);

  const confirmDeleteComment = useCallback((comment: FeedCommentNode) => {
    if (!user || comment.userId !== user.$id) return;
    if (!commentsModalPost) return;

    const postId = commentsModalPost.$id;
    const localComments = commentsByPostId[postId] || [];
    const cascadeIds = collectCascadeCommentIds(localComments, comment.$id);
    const deletingThread = cascadeIds.length > 1;

    Alert.alert(
      deletingThread ? "Delete comment thread?" : "Delete comment?",
      deletingThread
        ? "This will delete your comment and all replies under it."
        : "This comment will be deleted.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: () => {
            void deleteCommentCascade(comment);
          },
        },
      ]
    );
  }, [commentsByPostId, commentsModalPost, deleteCommentCascade, user]);

  const incrementShareCounter = useCallback(async (post: Post) => {
    const previous = postInteractions[post.$id] || deriveInteractionFromPost(post, false);
    const next = applyShareIncrement(previous);

    setPostInteractions((prev) => ({ ...prev, [post.$id]: next }));
    patchPostCounters(post.$id, { shareCount: next.shareCount });

    try {
      const counterResult = await bumpPostShareCount(post.$id, 1);
      if (typeof counterResult.shareCount === "number") {
        const serverShareCount = Math.max(0, Math.floor(counterResult.shareCount));
        setPostInteractions((prev) => {
          const current = prev[post.$id] || next;
          return {
            ...prev,
            [post.$id]: {
              ...current,
              shareCount: serverShareCount,
            },
          };
        });
        patchPostCounters(post.$id, { shareCount: serverShareCount });
      }
    } catch (error) {
      console.warn("Share counter sync failed:", error);
    }
  }, [patchPostCounters, postInteractions]);

  const handleInternalShare = useCallback(async (post: Post, target: ShareTarget) => {
    if (!user || !membership) return;

    setSharingConversationId(target.conversationId);
    try {
      const payload = buildPostSharePayload({
        postId: post.$id,
        title: post.title,
        content: post.content,
        communityId: post.communityId,
      });

      try {
        await databases.createDocument(
          DATABASE_ID,
          MESSAGES_COLLECTION_ID,
          ID.unique(),
          {
            conversationId: target.conversationId,
            communityId: membership.communityId,
            senderId: user.$id,
            body: serializePostSharePayload(payload),
            type: "post_share",
          }
        );
      } catch (err: any) {
        if (isUnknownAttributeError(err, "type")) {
          await databases.createDocument(
            DATABASE_ID,
            MESSAGES_COLLECTION_ID,
            ID.unique(),
            {
              conversationId: target.conversationId,
              communityId: membership.communityId,
              senderId: user.$id,
              body: `${post.title}\n${post.content || ""}`,
            }
          );
        } else {
          throw err;
        }
      }

      await incrementShareCounter(post);
      setShareModalPost(null);
      Alert.alert("Shared", "Post shared in chat.");
    } catch (error) {
      console.error("Failed to share internally:", error);
      Alert.alert("Share failed", "Unable to share post right now.");
    } finally {
      setSharingConversationId(null);
    }
  }, [incrementShareCounter, membership, user]);

  const handleExternalShare = useCallback(async (post: Post) => {
    if (!user) return;

    setCreatingExternalLink(true);
    try {
      const shareDoc = await databases.createDocument(
        DATABASE_ID,
        POST_EXTERNAL_SHARES_COLLECTION_ID,
        ID.unique(),
        {
          postId: post.$id,
          communityId: post.communityId,
          sharedBy: user.$id,
          postTitle: post.title,
          postContent: post.content || "",
          postType: post.type,
          postMediaUrls: post.mediaUrls || [],
          topComments: [],
        },
        [
          Permission.read(Role.users()),
          Permission.update(Role.user(user.$id)),
          Permission.delete(Role.user(user.$id)),
        ]
      );

      const baseUrl = PUBLIC_WEB_BASE_URL?.trim().replace(/\/$/, "");
      if (!baseUrl) {
        Alert.alert(
          "Share unavailable",
          "External share URL is not configured. Please set EXPO_PUBLIC_MOBILE_WEB_BASE_URL."
        );
        return;
      }
      const link = `${baseUrl}/shared/post/${shareDoc.$id}`;

      setExternalShareLink(link);
      await incrementShareCounter(post);
      setShareModalPost(null);
    } catch (error) {
      console.error("Failed to create external share:", error);
      Alert.alert("Share failed", "Unable to generate external link right now.");
    } finally {
      setCreatingExternalLink(false);
    }
  }, [incrementShareCounter, user]);

  const handleSignOut = () => {
    if (onSignOut) {
      onSignOut();
    } else {
      logout();
    }
  };

  const activeComments = commentsModalPost ? commentsByPostId[commentsModalPost.$id] || [] : [];
  const commentTree = useMemo<FeedCommentNode[]>(() => buildCommentTree(activeComments), [activeComments]);

  const renderCommentNode = useCallback((comment: FeedCommentNode, depth = 0): React.ReactNode => {
    const indent = Math.min(depth, 4) * 12;
    const mine = comment.userId === user?.$id;
    const deleting = Boolean(deletingCommentIds[comment.$id]);

    return (
      <View key={comment.$id} style={{ marginLeft: indent }} className="mb-3">
        <View className="bg-[#0a1628] border border-white/10 rounded-xl p-3">
          <View className="flex-row items-center justify-between mb-1.5">
            <Text className="text-[#7ec4fa] text-xs font-semibold">
              {comment.authorName || "Member"}
            </Text>
            <Text className="text-slate-500 text-[11px]">
              {new Date(comment.$createdAt).toLocaleString("en-US", {
                month: "short",
                day: "numeric",
                hour: "2-digit",
                minute: "2-digit",
                hour12: false,
              })}
            </Text>
          </View>
          <Text className="text-slate-200 text-sm leading-5">{comment.content}</Text>
          <View className="mt-2 flex-row items-center justify-between">
            <TouchableOpacity
              onPress={() => {
                setReplyTarget({
                  $id: comment.$id,
                  authorName: comment.authorName,
                  rootCommentId: comment.rootCommentId || null,
                });
                setIsCommentComposerOpen(true);
              }}
              className="self-start"
            >
              <Text className="text-[#5eb3f8] text-xs font-medium">Reply</Text>
            </TouchableOpacity>

            {mine ? (
              <TouchableOpacity
                onPress={() => confirmDeleteComment(comment)}
                disabled={deleting}
                className="self-start"
              >
                <Text className="text-rose-300 text-xs font-medium">
                  {deleting ? "Deleting..." : "Delete"}
                </Text>
              </TouchableOpacity>
            ) : null}
          </View>
        </View>
        {comment.replies.length > 0 ? comment.replies.map((child) => renderCommentNode(child, depth + 1)) : null}
      </View>
    );
  }, [confirmDeleteComment, deletingCommentIds, user?.$id]);

  if (loading) {
    return (
      <View className="flex-1 bg-[#000814] items-center justify-center">
        <ActivityIndicator size="large" color="#5eb3f8" />
      </View>
    );
  }

  return (
    <View testID="feed-screen" className="flex-1 bg-[#000814]">
      <View className="bg-[#050C19] border-b border-white/10 px-4 pt-12 pb-4">
        <View className="flex-row items-start justify-between">
          <View className="flex-1">
            <Text className="text-white font-bold text-xl">
              {community?.name || "Community"}
            </Text>
            <Text className="text-slate-400 text-xs mt-1">
              Code: {community?.inviteCode}
            </Text>
          </View>

          {community?.adminUserId && onViewAdminProfile && (
            <TouchableOpacity
              onPress={() => onViewAdminProfile(community.adminUserId)}
              className="mr-3 self-center bg-[#01294D]/50 border border-[#5eb3f8]/30 px-3 py-1.5 rounded-full flex-row items-center"
            >
              <Text className="text-[#5eb3f8] text-xs">Community Administrator</Text>
            </TouchableOpacity>
          )}

          <ProfileHeader
            onEditProfile={onEditProfile || (() => { })}
            onSettings={onSettings || (() => { })}
            onSignOut={handleSignOut}
          />
        </View>
      </View>

      <FlatList
        testID="feed-list"
        ref={listRef}
        onLayout={() => {
          if (!isFeedListReady) {
            setIsFeedListReady(true);
          }
          runPendingScroll();
        }}
        data={posts}
        keyExtractor={(item) => item.$id}
        onViewableItemsChanged={onViewableItemsChanged}
        viewabilityConfig={viewabilityConfig}
        renderItem={({ item }) => {
          if (String(item.type || "").toLowerCase() === "poll") {
            const poll = pollsByPostId[item.$id];
            const selectedOptionIndex = userPollVotesByPostId[item.$id] ?? null;

            if (poll) {
              const pollClosed = isPollClosed(poll);
              return (
                <PollCard
                  post={item}
                  poll={poll}
                  selectedOptionIndex={selectedOptionIndex}
                  showResults={shouldShowPollResults(poll, selectedOptionIndex)}
                  pollClosed={pollClosed}
                  voting={Boolean(votingPollPostIds[item.$id])}
                  onVote={(optionIndex) => handleVotePoll(item, optionIndex)}
                  interaction={postInteractions[item.$id] || deriveInteractionFromPost(item, false)}
                  likeBusy={Boolean(likingPostIds[item.$id])}
                  isFocused={highlightedPostId === item.$id}
                  onToggleLike={() => handleToggleLike(item)}
                  onOpenComments={() => openComments(item)}
                  onOpenShare={() => setShareModalPost(item)}
                />
              );
            }
          }

          return (
            <PostCard
              post={item}
              fileMetaById={fileMetaById}
              isVisible={viewableItems.includes(item.$id)}
              interaction={postInteractions[item.$id] || deriveInteractionFromPost(item, false)}
              likeBusy={Boolean(likingPostIds[item.$id])}
              isFocused={highlightedPostId === item.$id}
              onToggleLike={() => handleToggleLike(item)}
              onOpenComments={() => openComments(item)}
              onOpenShare={() => setShareModalPost(item)}
            />
          );
        }}
        contentContainerStyle={{ padding: 16 }}
        onEndReached={loadMorePosts}
        onEndReachedThreshold={0.5}
        onScrollToIndexFailed={({ index, averageItemLength, highestMeasuredFrameIndex }) => {
          if (posts.length === 0) return;

          const targetIndex = pendingScrollIndexRef.current ?? index;
          const clampedIndex = Math.min(Math.max(targetIndex, 0), posts.length - 1);
          pendingScrollIndexRef.current = clampedIndex;

          const fallbackItemLength = averageItemLength > 0 ? averageItemLength : 240;
          const estimatedOffset = Math.max(
            0,
            fallbackItemLength * Math.max(clampedIndex, highestMeasuredFrameIndex)
          );
          listRef.current?.scrollToOffset({ offset: estimatedOffset, animated: false });

          if (scrollRetryCountRef.current >= 3) {
            pendingScrollIndexRef.current = null;
            return;
          }

          scrollRetryCountRef.current += 1;
          runPendingScroll(220);
        }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor="#5eb3f8"
          />
        }
        ListFooterComponent={
          loadingMore ? (
            <View className="py-4">
              <ActivityIndicator size="small" color="#5eb3f8" />
            </View>
          ) : null
        }
        ListEmptyComponent={
          <View className="items-center justify-center py-20">
            <Text className="text-slate-400 text-center">
              No posts yet.{"\n"}Check back later!
            </Text>
          </View>
        }
      />

      <Modal
        visible={Boolean(commentsModalPost)}
        animationType="slide"
        transparent
        onRequestClose={() => {
          setCommentsModalPost(null);
          setIsCommentComposerOpen(false);
          setDeletingCommentIds({});
        }}
      >
        <View className="flex-1 bg-black/70 justify-end">
          <KeyboardAvoidingView
            className="flex-1 justify-end"
            behavior={Platform.OS === "ios" ? "padding" : undefined}
          >
            <View
              className="bg-[#050C19] border-t border-white/10 rounded-t-2xl px-4 pt-4 pb-0"
              style={{
                height: "82%",
                paddingBottom: Math.max(12, insets.bottom + 8),
              }}
            >
              <View className="flex-row items-center justify-between mb-3">
                <Text className="text-white text-base font-semibold flex-1 pr-2" numberOfLines={1}>
                  {commentsModalPost?.title || "Comments"}
                </Text>
                <TouchableOpacity
                  onPress={() => {
                    setCommentsModalPost(null);
                    setIsCommentComposerOpen(false);
                    setDeletingCommentIds({});
                  }}
                >
                  <Text className="text-[#5eb3f8] font-medium">Close</Text>
                </TouchableOpacity>
              </View>

              <View className="flex-1">
                {commentsLoadingPostId === commentsModalPost?.$id ? (
                  <View className="py-8 items-center">
                    <ActivityIndicator size="small" color="#5eb3f8" />
                  </View>
                ) : (
                  <ScrollView
                    showsVerticalScrollIndicator={false}
                    contentContainerStyle={{ paddingBottom: 12 }}
                  >
                    {commentTree.length === 0 ? (
                      <View className="py-8 items-center">
                        <Text className="text-slate-400 text-sm">No comments yet. Start the conversation.</Text>
                      </View>
                    ) : (
                      <View className="pb-3">
                        {commentTree.map((comment) => renderCommentNode(comment))}
                      </View>
                    )}
                  </ScrollView>
                )}
              </View>

              <View className="border-t border-white/10 pt-3">
                {!isCommentComposerOpen && !replyTarget ? (
                  <TouchableOpacity
                    onPress={() => setIsCommentComposerOpen(true)}
                    className="bg-[#7ec4fa] rounded-xl py-3 items-center"
                  >
                    <Text className="text-[#01294D] font-semibold">Add a comment</Text>
                  </TouchableOpacity>
                ) : (
                  <>
                    <Text className="text-slate-400 text-xs mb-2">
                      {replyTarget ? "Write a reply" : "Add a comment"}
                    </Text>

                    {replyTarget ? (
                      <View className="bg-[#0a1628] border border-[#5eb3f8]/30 rounded-lg px-3 py-2 mb-2 flex-row items-center justify-between">
                        <Text className="text-[#7ec4fa] text-xs flex-1 pr-2" numberOfLines={1}>
                          Replying to {replyTarget.authorName || "Member"}
                        </Text>
                        <TouchableOpacity
                          onPress={() => {
                            setReplyTarget(null);
                            if (!commentInput.trim()) setIsCommentComposerOpen(false);
                          }}
                        >
                          <Text className="text-slate-300 text-xs">Cancel</Text>
                        </TouchableOpacity>
                      </View>
                    ) : null}

                    <View className="flex-row items-end">
                      <TextInput
                        ref={commentInputRef}
                        value={commentInput}
                        onChangeText={setCommentInput}
                        placeholder={replyTarget ? "Write a reply..." : "Write a comment..."}
                        placeholderTextColor="#64748b"
                        multiline
                        maxLength={1000}
                        className="flex-1 bg-[#0a1628] border border-white/10 rounded-xl px-3 py-2 text-white max-h-24"
                        style={{ minHeight: 42 }}
                      />
                      <TouchableOpacity
                        onPress={submitComment}
                        disabled={postingComment || !commentInput.trim()}
                        className={`ml-2 px-4 py-2 rounded-xl ${commentInput.trim() ? "bg-[#01294D]" : "bg-[#0a1628]"}`}
                      >
                        {postingComment ? (
                          <ActivityIndicator size="small" color="#5eb3f8" />
                        ) : (
                          <Text className="text-[#5eb3f8] font-medium">Send</Text>
                        )}
                      </TouchableOpacity>
                    </View>
                  </>
                )}
              </View>
            </View>
          </KeyboardAvoidingView>
        </View>
      </Modal>

      <Modal
        visible={Boolean(shareModalPost)}
        transparent
        animationType="fade"
        onRequestClose={() => setShareModalPost(null)}
      >
        <View className="flex-1 bg-black/70 items-center justify-center px-4">
          <View className="w-full max-w-[460px] bg-[#050C19] border border-white/10 rounded-2xl p-4">
            <View className="flex-row items-center justify-between mb-3">
              <Text className="text-white text-base font-semibold">Share Post</Text>
              <TouchableOpacity onPress={() => setShareModalPost(null)}>
                <Text className="text-[#5eb3f8] font-medium">Close</Text>
              </TouchableOpacity>
            </View>

            <TouchableOpacity
              onPress={() => shareModalPost && handleExternalShare(shareModalPost)}
              disabled={creatingExternalLink || !shareModalPost}
              className="bg-[#01294D] border border-[#5eb3f8]/25 rounded-xl px-3 py-3 mb-3"
            >
              {creatingExternalLink ? (
                <ActivityIndicator size="small" color="#5eb3f8" />
              ) : (
                <Text className="text-[#7ec4fa] font-medium">Create external link</Text>
              )}
            </TouchableOpacity>

            <Text className="text-slate-300 text-sm font-semibold mb-2">Share internally</Text>
            {shareTargetsLoading ? (
              <View className="py-3 items-center">
                <ActivityIndicator size="small" color="#5eb3f8" />
              </View>
            ) : shareTargets.length === 0 ? (
              <Text className="text-slate-500 text-xs">No group/DM targets available yet.</Text>
            ) : (
              <ScrollView className="max-h-72" showsVerticalScrollIndicator={false}>
                <View className="gap-2">
                  {shareTargets.map((target) => (
                    <TouchableOpacity
                      key={target.conversationId}
                      onPress={() => shareModalPost && handleInternalShare(shareModalPost, target)}
                      disabled={sharingConversationId === target.conversationId}
                      className="bg-[#0a1628] border border-white/10 rounded-xl px-3 py-3"
                    >
                      {sharingConversationId === target.conversationId ? (
                        <ActivityIndicator size="small" color="#5eb3f8" />
                      ) : (
                        <View>
                          <Text className="text-white text-sm font-medium">{target.label}</Text>
                          {target.subtitle ? (
                            <Text className="text-slate-500 text-xs mt-0.5">{target.subtitle}</Text>
                          ) : null}
                        </View>
                      )}
                    </TouchableOpacity>
                  ))}
                </View>
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>

      <Modal
        visible={Boolean(externalShareLink)}
        transparent
        animationType="fade"
        onRequestClose={() => setExternalShareLink(null)}
      >
        <View className="flex-1 bg-black/70 items-center justify-center px-4">
          <View className="w-full max-w-[460px] bg-[#050C19] border border-white/10 rounded-2xl p-4">
            <Text className="text-white text-base font-semibold mb-2">External Link Ready</Text>
            <Text className="text-slate-400 text-xs mb-3">
              Copy this link and share it anywhere. The web page shows the post and top 10 comments.
            </Text>

            <View className="bg-[#0a1628] border border-white/10 rounded-xl px-3 py-2 mb-3">
              <Text selectable className="text-[#7ec4fa] text-sm">
                {externalShareLink}
              </Text>
            </View>

            <View className="flex-row justify-between">
              <TouchableOpacity
                onPress={() => setExternalShareLink(null)}
                className="px-4 py-2 rounded-xl bg-white/10"
              >
                <Text className="text-white">Close</Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => {
                  if (externalShareLink) {
                    void Linking.openURL(externalShareLink).catch(() => {
                      Alert.alert("Unable to open", "Please paste the link in your browser.");
                    });
                  }
                }}
                className="px-4 py-2 rounded-xl bg-[#01294D]"
              >
                <Text className="text-[#7ec4fa] font-medium">Open link</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

import React, { useMemo, useState, useEffect, useRef, useCallback } from "react";
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  Pressable,
  FlatList,
  ActivityIndicator,
  Switch,
  Image,
  NativeSyntheticEvent,
  NativeScrollEvent,
  ViewToken,
  Alert,
  BackHandler,
  Modal,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  InteractionManager,
  Dimensions,
  StatusBar,
} from "react-native";
import { useLocalChat, type LocalMessage } from "../../hooks/useLocalChat";
import { noteSeenMessage, syncMessages } from "../../services/sync";
import { cacheUploadedMediaFromLocal } from "../../services/media";
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import * as FileSystem from 'expo-file-system/legacy';
import Animated, {
  useAnimatedKeyboard,
  useAnimatedStyle,
} from "react-native-reanimated";
import { useAuth } from "../lib/AuthContext";
import {
  client,
  databases,
  functions,
  storage,
  DATABASE_ID,
  MESSAGES_COLLECTION_ID,
  CHAT_POLL_VOTES_COLLECTION_ID,
  FRIENDSHIPS_COLLECTION_ID,
  PROFILES_COLLECTION_ID,
  FEED_BUCKET_ID,
  CHAT_BUCKET_ID,
  SUBMIT_REPORT_FUNCTION_ID,
} from "../lib/appwrite";
import { ID, Permission, Query, Role } from "react-native-appwrite";
import { useFocusEffect } from '@react-navigation/native';

import BotMessageBubble from "../components/BotMessageBubble";
import ImageMessageBubble from "../components/ImageMessageBubble";
import VideoMessageBubble from "../components/VideoMessageBubble";
import FileMessageBubble from "../components/FileMessageBubble";
import AudioMessageBubble from "../components/AudioMessageBubble";
import ChatPollMessageBubble from "../components/ChatPollMessageBubble";
import ChatPollCloseDateTimePickerModal from "../components/ChatPollCloseDateTimePickerModal";
import ProfileAvatar from "../components/ProfileAvatar";
import { formatChatTime, getChatDateMarker } from "./utils/chatTimestamp";
import { parsePostSharePayload } from "./utils/postSharePayload";
import { createChatPoll, getChatPollState, submitChatPollVote } from "../services/chatPollVotes";

const BOT_ID = "icebreaker-bot";
const BOT_DISPLAY_NAME = "AlumniConnect AI";
const BOT_NAME_FONT_STYLE = { fontFamily: "TiemposText-Medium", fontSize: 10, lineHeight: 10 } as const;
const BOT_MESSAGE_FONT_STYLE = { fontFamily: "TiemposText-Regular", fontSize: 12, lineHeight: 14 } as const;
const BOT_MENTION = "@icebreaker";
const BRIGHT_BLUE = "#5eb3f8";

type ChatPollResultsVisibility = "after_vote" | "always" | "after_close";
type ChatPollResultSnapshot = {
  voteCounts: number[];
  totalVotes: number;
  resultsVisible: boolean;
};

/**
 * Interpret stringly-typed flags that should behave like false.
 */
const isExplicitFalse = (value: unknown): boolean => {
  if (value === false || value === 0 || value === "0") return true;
  return typeof value === "string" && value.trim().toLowerCase() === "false";
};

/**
 * Format a poll close date for the compact chat bubble label.
 */
const formatPollCloseDate = (date: Date): string =>
  `${String(date.getDate()).padStart(2, "0")} ${date.toLocaleString("en-US", { month: "short" })} ${date.getFullYear()}`;

/**
 * Normalize the stored poll results-visibility mode.
 */
const normalizePollResultsVisibility = (value: unknown): ChatPollResultsVisibility => {
  const normalized = String(value || "after_vote").trim().toLowerCase();
  return normalized === "always" || normalized === "after_close" || normalized === "after_vote"
    ? normalized
    : "after_vote";
};

/**
 * Parse a poll close timestamp into milliseconds.
 */
const toPollCloseTimeMs = (value?: string | null): number | null => {
  if (!value) return null;
  const timestamp = new Date(value).getTime();
  return Number.isFinite(timestamp) ? timestamp : null;
};

/**
 * Parse the slash-command poll composer format from freeform text.
 */
const parseChatPollCommand = (raw: string): { question: string; options: string[] } | null => {
  const text = String(raw || "").trim();
  if (!/^\/poll\b/i.test(text)) return null;

  const remainder = text.replace(/^\/poll\b/i, "").trim();
  const parts = remainder
    .split("|")
    .map((part) => part.trim())
    .filter(Boolean);

  const question = String(parts[0] || "").trim();
  const options = parts.slice(1).map((opt) => String(opt).trim()).filter(Boolean);

  if (!question) {
    throw new Error("Poll question is required. Usage: /poll Question | Option 1 | Option 2");
  }
  if (question.length > 280) {
    throw new Error("Poll question must be 280 characters or fewer.");
  }
  if (options.length < 2) {
    throw new Error("Poll must have at least 2 options. Usage: /poll Question | Option 1 | Option 2");
  }
  if (options.some((opt) => opt.length > 240)) {
    throw new Error("Each poll option must be 240 characters or fewer.");
  }

  return {
    question,
    options: options.slice(0, 6),
  };
};

const FILE_SIZE_LIMITS = {
  image: 20 * 1024 * 1024,
  video: 200 * 1024 * 1024,
  audio: 200 * 1024 * 1024,
  file: 100 * 1024 * 1024,
};
const APPWRITE_CHUNK_SIZE_BYTES = 5 * 1024 * 1024;

/**
 * Format attachment sizes for chat composer validation messages.
 */
const formatFileSize = (bytes: number): string => {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

type SubmitReportFunctionResponse = {
  ok?: boolean;
  error?: string;
  reportId?: string | null;
};

/**
 * Parse the submit-report function response without throwing on bad JSON.
 */
const parseSubmitReportResponse = (raw: unknown): SubmitReportFunctionResponse | null => {
  if (typeof raw !== "string") return null;
  try {
    return JSON.parse(raw) as SubmitReportFunctionResponse;
  } catch {
    return null;
  }
};

/**
 * Detect unknown-attribute errors for optional schema fields.
 */
const isUnknownAttributeError = (err: any, attr: string) => {
  const msg = String(err?.message || err || '');
  return msg.includes(`Unknown attribute: "${attr}"`) || msg.includes(`Unknown attribute: '${attr}'`);
};

interface Profile {
  $id: string;
  displayName: string;
  avatarUrl?: string | null;
  status?: string | null;
}

interface ChatScreenProps {
  conversationId: string;
  communityId?: string;
  isGroupChat?: boolean;
  profiles?: Record<string, Profile>;
  friendshipId?: string;
  onUserAvatarPress?: (userId: string) => void;
  onOpenPost?: (postId: string) => void;
  onReconnected?: (conversationId: string) => void;
}

/**
 * Render a local-first chat screen with realtime sync, media, and polls.
 */
export default function ChatScreen({
  conversationId,
  communityId,
  isGroupChat = false,
  profiles: externalProfiles,
  friendshipId,
  onUserAvatarPress,
  onOpenPost,
  onReconnected,
}: ChatScreenProps) {
  const { user, profile } = useAuth();
  const [newMessage, setNewMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [chatPollVotesByMessageId, setChatPollVotesByMessageId] = useState<
    Record<string, number | null>
  >({});
  const [chatPollVotesLoaded, setChatPollVotesLoaded] = useState(false);
  const [chatPollSnapshotsByMessageId, setChatPollSnapshotsByMessageId] = useState<
    Record<string, ChatPollResultSnapshot>
  >({});
  const [chatPollVotingMessageId, setChatPollVotingMessageId] = useState<string | null>(null);
  const [showAttachPanel, setShowAttachPanel] = useState(false);
  const [pendingMessages, setPendingMessages] = useState<(LocalMessage & { status?: 'uploading' | 'failed' })[]>([]);
  const [senderProfiles, setSenderProfiles] = useState<Record<string, Profile>>({});
  const { messages, loading, syncError, refresh, applyRealtimePollMessageUpdate } = useLocalChat(conversationId);
  const pollMessageIds = useMemo(() => {
    const ids = messages.filter((msg) => msg.type === "poll").map((msg) => msg.$id);
    return Array.from(new Set(ids));
  }, [messages]);
  const pollMessages = useMemo(
    () => messages.filter((message) => message.type === "poll"),
    [messages]
  );
  const pollMessagesSignature = useMemo(
    () =>
      pollMessages
        .map((message) => {
          const voteCounts = Array.isArray(message.pollVoteCounts) ? message.pollVoteCounts.join(",") : "";
          const totalVotes =
            typeof message.pollTotalVotes === "number" && Number.isFinite(message.pollTotalVotes)
              ? Math.max(0, Math.floor(message.pollTotalVotes))
              : 0;
          return [
            message.$id,
            normalizePollResultsVisibility(message.pollResultsVisibility),
            message.pollClosesAt ?? "",
            totalVotes,
            voteCounts,
          ].join(":");
        })
        .join("|"),
    [pollMessages]
  );
  const isChatVisible = true;
  // Track if we're waiting for a bot response (shows liquid loading animation)
  const [botResponsePending, setBotResponsePending] = useState(false);
  const botResponseTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const seenSyncTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flatListRef = useRef<FlatList>(null);
  const [visibleMessageIds, setVisibleMessageIds] = useState<Set<string>>(new Set());
  const oldestSeenCreatedAtMsRef = useRef<number | null>(null);

  // Report modal state
  const [reportModalVisible, setReportModalVisible] = useState(false);
  const [reportReason, setReportReason] = useState("");
  const [messageToReport, setMessageToReport] = useState<LocalMessage | null>(null);
  const [reportSubmitting, setReportSubmitting] = useState(false);

  // Poll composer state
  const [pollModalVisible, setPollModalVisible] = useState(false);
  const [pollDraftQuestion, setPollDraftQuestion] = useState("");
  const [pollDraftOptions, setPollDraftOptions] = useState<string[]>(["", ""]);
  const [pollDraftAllowUnvote, setPollDraftAllowUnvote] = useState(true);
  const [pollDraftResultsVisibility, setPollDraftResultsVisibility] =
    useState<ChatPollResultsVisibility>("after_vote");
  const [pollDraftClosesAt, setPollDraftClosesAt] = useState<string | null>(null);
  const [pollSettingsExpanded, setPollSettingsExpanded] = useState(false);
  const [pollResultsVisibilityDropdownOpen, setPollResultsVisibilityDropdownOpen] = useState(false);
  const [pollClosePickerModalVisible, setPollClosePickerModalVisible] = useState(false);
  const suppressClosePollPickerOpenUntilRef = useRef<number>(0);
  const [pollCreating, setPollCreating] = useState(false);
  const chatPollVotesByMessageIdRef = useRef<Record<string, number | null>>({});
  const pollViewerStateKeyByMessageIdRef = useRef<Record<string, string>>({});
  const afterCloseRefreshKeyByMessageIdRef = useRef<Record<string, string>>({});
  const pollMessagesRef = useRef<LocalMessage[]>([]);

  // Image viewer state
  const [imageViewerVisible, setImageViewerVisible] = useState(false);
  const [imageViewerIndex, setImageViewerIndex] = useState(0);
  const imageViewerRef = useRef<FlatList>(null);
  const composerInputRef = useRef<TextInput>(null);

  const loadChatPollVotes = useCallback(async () => {
    setChatPollVotesLoaded(false);

    if (!user?.$id) {
      setChatPollVotesByMessageId({});
      setChatPollVotesLoaded(true);
      return;
    }

    if (pollMessageIds.length === 0) {
      setChatPollVotesByMessageId({});
      setChatPollVotesLoaded(true);
      return;
    }

    const next: Record<string, number | null> = {};

    try {
      for (let i = 0; i < pollMessageIds.length; i += 100) {
        const batch = pollMessageIds.slice(i, i + 100);
        const response = await databases.listDocuments(
          DATABASE_ID,
          CHAT_POLL_VOTES_COLLECTION_ID,
          [
            Query.equal("messageId", batch),
            Query.equal("userId", user.$id),
            Query.limit(batch.length),
          ]
        );

        const docs = (response?.documents as any[]) || [];
        for (const doc of docs) {
          const messageId = String(doc?.messageId || "").trim();
          const optionIndex =
            typeof doc?.optionIndex === "number" && Number.isFinite(doc.optionIndex)
              ? Math.max(0, Math.floor(doc.optionIndex))
              : null;
          if (messageId) {
            next[messageId] = optionIndex;
          }
        }
      }
    } catch {
      // non-fatal
    } finally {
      setChatPollVotesLoaded(true);
    }

    setChatPollVotesByMessageId(next);
  }, [pollMessageIds, user?.$id]);

  useEffect(() => {
    chatPollVotesByMessageIdRef.current = chatPollVotesByMessageId;
  }, [chatPollVotesByMessageId]);

  useEffect(() => {
    pollMessagesRef.current = pollMessages;
  }, [pollMessages]);

  useEffect(() => {
    void loadChatPollVotes();
  }, [loadChatPollVotes]);

  useEffect(() => {
    setChatPollSnapshotsByMessageId((prev) => {
      const next = { ...prev };
      let changed = false;
      const activePollIds = new Set<string>();

      for (const message of pollMessagesRef.current) {
        activePollIds.add(message.$id);
        const snapshot = prev[message.$id];
        if (!snapshot) continue;

        const messageVoteCounts = Array.isArray(message.pollVoteCounts)
          ? message.pollVoteCounts.map((count) =>
              typeof count === "number" && Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0
            )
          : [];
        const messageTotalVotes =
          typeof message.pollTotalVotes === "number" && Number.isFinite(message.pollTotalVotes)
            ? Math.max(0, Math.floor(message.pollTotalVotes))
            : messageVoteCounts.reduce((sum, count) => sum + count, 0);

        const isSameSnapshot =
          messageTotalVotes === snapshot.totalVotes &&
          messageVoteCounts.length === snapshot.voteCounts.length &&
          messageVoteCounts.every((count, idx) => count === snapshot.voteCounts[idx]);

        if (isSameSnapshot) {
          delete next[message.$id];
          changed = true;
        }
      }

      Object.keys(prev).forEach((messageId) => {
        if (!activePollIds.has(messageId)) {
          delete next[messageId];
          changed = true;
        }
      });

      return changed ? next : prev;
    });
  }, [pollMessagesSignature]);

  const fetchMyChatPollVote = useCallback(
    async (messageId: string): Promise<number | null> => {
      if (!user?.$id) return null;
      const normalizedMessageId = String(messageId || "").trim();
      if (!normalizedMessageId) return null;

      try {
        const response = await databases.listDocuments(
          DATABASE_ID,
          CHAT_POLL_VOTES_COLLECTION_ID,
          [Query.equal("messageId", normalizedMessageId), Query.equal("userId", user.$id), Query.limit(1)]
        );
        const docs = (response?.documents as any[]) || [];
        const doc = docs[0];
        const optionIndex =
          typeof doc?.optionIndex === "number" && Number.isFinite(doc.optionIndex)
            ? Math.max(0, Math.floor(doc.optionIndex))
            : null;
        return optionIndex;
      } catch {
        return null;
      }
    },
    [user?.$id]
  );

  const shouldUseViewerScopedResults = useCallback(
    (message: LocalMessage, selectedOptionIndex: number | null): boolean => {
      const resultsVisibility = normalizePollResultsVisibility(message.pollResultsVisibility);
      if (resultsVisibility === "always") return false;
      if (resultsVisibility === "after_close") return false;
      return selectedOptionIndex !== null;
    },
    []
  );

  const refreshChatPollViewerState = useCallback(
    async (message: LocalMessage) => {
      if (!user?.$id || message.type !== "poll") return;

      const currentVotes = chatPollVotesByMessageIdRef.current;
      const hasLocalSelection = Object.prototype.hasOwnProperty.call(currentVotes, message.$id);
      const selectedOptionIndex = hasLocalSelection ? currentVotes[message.$id] ?? null : null;

      if (!shouldUseViewerScopedResults(message, selectedOptionIndex)) {
        setChatPollSnapshotsByMessageId((prev) => {
          if (!Object.prototype.hasOwnProperty.call(prev, message.$id)) return prev;
          const next = { ...prev };
          delete next[message.$id];
          return next;
        });
        return;
      }

      try {
        const snapshot = await getChatPollState(message.$id);

        setChatPollVotesByMessageId((prev) => {
          const currentValue = Object.prototype.hasOwnProperty.call(prev, message.$id) ? prev[message.$id] ?? null : null;
          if (currentValue === snapshot.selectedOptionIndex) return prev;
          return {
            ...prev,
            [message.$id]: snapshot.selectedOptionIndex,
          };
        });

        setChatPollSnapshotsByMessageId((prev) => {
          if (!snapshot.resultsVisible) {
            if (!Object.prototype.hasOwnProperty.call(prev, message.$id)) return prev;
            const next = { ...prev };
            delete next[message.$id];
            return next;
          }

          const nextSnapshot: ChatPollResultSnapshot = {
            voteCounts: Array.isArray(snapshot.voteCounts)
              ? snapshot.voteCounts.map((count) =>
                  typeof count === "number" && Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0
                )
              : [],
            totalVotes:
              typeof snapshot.totalVotes === "number" && Number.isFinite(snapshot.totalVotes)
                ? Math.max(0, Math.floor(snapshot.totalVotes))
                : 0,
            resultsVisible: true,
          };
          const currentSnapshot = prev[message.$id];
          const snapshotUnchanged =
            currentSnapshot !== undefined &&
            currentSnapshot.resultsVisible === true &&
            currentSnapshot.totalVotes === nextSnapshot.totalVotes &&
            currentSnapshot.voteCounts.length === nextSnapshot.voteCounts.length &&
            currentSnapshot.voteCounts.every((count, idx) => count === nextSnapshot.voteCounts[idx]);

          if (snapshotUnchanged) return prev;
          return {
            ...prev,
            [message.$id]: nextSnapshot,
          };
        });
      } catch {
        // non-fatal: next refresh or realtime update can recover
      }
    },
    [shouldUseViewerScopedResults, user?.$id]
  );

  useEffect(() => {
    if (!chatPollVotesLoaded) return;

    const activePollIds = new Set<string>();

    for (const message of pollMessagesRef.current) {
      activePollIds.add(message.$id);

      const currentVotes = chatPollVotesByMessageIdRef.current;
      const hasLocalSelection = Object.prototype.hasOwnProperty.call(currentVotes, message.$id);
      const selectedOptionIndex = hasLocalSelection ? currentVotes[message.$id] ?? null : null;

      if (!shouldUseViewerScopedResults(message, selectedOptionIndex)) {
        delete pollViewerStateKeyByMessageIdRef.current[message.$id];
        setChatPollSnapshotsByMessageId((prev) => {
          if (!Object.prototype.hasOwnProperty.call(prev, message.$id)) return prev;
          const next = { ...prev };
          delete next[message.$id];
          return next;
        });
        continue;
      }

      const nextViewerStateKey = [
        normalizePollResultsVisibility(message.pollResultsVisibility),
        message.pollClosesAt ?? "",
        selectedOptionIndex ?? "none",
      ].join(":");

      if (pollViewerStateKeyByMessageIdRef.current[message.$id] === nextViewerStateKey) {
        continue;
      }

      pollViewerStateKeyByMessageIdRef.current[message.$id] = nextViewerStateKey;
      void refreshChatPollViewerState(message);
    }

    Object.keys(pollViewerStateKeyByMessageIdRef.current).forEach((messageId) => {
      if (!activePollIds.has(messageId)) {
        delete pollViewerStateKeyByMessageIdRef.current[messageId];
      }
    });
  }, [
    chatPollVotesLoaded,
    pollMessagesSignature,
    refreshChatPollViewerState,
    shouldUseViewerScopedResults,
  ]);

  useEffect(() => {
    const timers: ReturnType<typeof setTimeout>[] = [];
    const activeAfterClosePollIds = new Set<string>();

    for (const message of pollMessagesRef.current) {
      if (normalizePollResultsVisibility(message.pollResultsVisibility) !== "after_close") continue;

      const closeTimeMs = toPollCloseTimeMs(message.pollClosesAt ?? null);
      if (closeTimeMs === null) continue;
      activeAfterClosePollIds.add(message.$id);
      const afterCloseRefreshKey = `${message.$id}:${message.pollClosesAt ?? ""}`;

      const triggerPublicResultRefresh = () => {
        if (afterCloseRefreshKeyByMessageIdRef.current[message.$id] === afterCloseRefreshKey) {
          return;
        }
        afterCloseRefreshKeyByMessageIdRef.current[message.$id] = afterCloseRefreshKey;

        void getChatPollState(message.$id)
          .then((snapshot) => {
            if (!snapshot.resultsVisible) return;

            setChatPollSnapshotsByMessageId((prev) => ({
              ...prev,
              [message.$id]: {
                voteCounts: Array.isArray(snapshot.voteCounts)
                  ? snapshot.voteCounts.map((count) =>
                      typeof count === "number" && Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0
                    )
                  : [],
                totalVotes:
                  typeof snapshot.totalVotes === "number" && Number.isFinite(snapshot.totalVotes)
                    ? Math.max(0, Math.floor(snapshot.totalVotes))
                    : 0,
                resultsVisible: true,
              },
            }));
          })
          .catch(() => {
            // non-fatal: realtime or next refresh can still reconcile
          });
      };

      if (closeTimeMs <= Date.now()) {
        triggerPublicResultRefresh();
        continue;
      }

      timers.push(
        setTimeout(triggerPublicResultRefresh, closeTimeMs - Date.now() + 100)
      );
    }

    Object.keys(afterCloseRefreshKeyByMessageIdRef.current).forEach((messageId) => {
      if (!activeAfterClosePollIds.has(messageId)) {
        delete afterCloseRefreshKeyByMessageIdRef.current[messageId];
      }
    });

    return () => {
      timers.forEach((timerId) => clearTimeout(timerId));
    };
  }, [pollMessagesSignature]);

  // Collect all images from messages for the viewer
  const allImages = useMemo(() => {
    const imgs: Array<{ uri: string; messageId: string; localPath?: string | null }> = [];
    for (const msg of messages) {
      if (msg.type === 'image' && msg.attachment) {
        const att = msg.attachment;
        // Prefer local file, fall back to remote URL
        let uri = '';
        if (att.localPath && att.downloadStatus === 'completed') {
          uri = att.localPath.startsWith('file://') 
            ? att.localPath 
            : `${FileSystem.documentDirectory || ''}${att.localPath}`;
        } else if (att.fileId) {
          uri = storage.getFileViewURL(att.bucketId || CHAT_BUCKET_ID, att.fileId).toString();
        }
        if (uri) {
          imgs.push({ uri, messageId: msg.$id, localPath: att.localPath });
        }
      }
    }
    return imgs;
  }, [messages]);

  // Open image viewer at specific image
  const openImageViewer = useCallback((messageId: string) => {
    const index = allImages.findIndex((img) => img.messageId === messageId);
    if (index >= 0) {
      setImageViewerIndex(index);
      setImageViewerVisible(true);
    }
  }, [allImages]);

  // Use animated keyboard for precise keyboard height tracking
  // This gets the exact keyboard height from native, avoiding gaps/occlusion
  const keyboard = useAnimatedKeyboard();

  // Animated style for the container that translates up when keyboard appears
  // Subtracting tab bar height (approximately 50px) to account for bottom navigation
  const TAB_BAR_HEIGHT = 50;
  const animatedContainerStyle = useAnimatedStyle(() => {
    'worklet';
    // Only apply transform when keyboard is visible
    const offset = keyboard.height.value > 0
      ? Math.max(0, keyboard.height.value - TAB_BAR_HEIGHT)
      : 0;
    return {
      transform: [{ translateY: -offset }],
    };
  });

  // Track if user is near bottom of chat for smart scrolling (for new messages)
  const isNearBottomRef = useRef(true);
  const shouldScrollOnNextUpdate = useRef(false);

  const touchFriendshipInteraction = useCallback((iso: string) => {
    if (!friendshipId) return;
    databases
      .updateDocument(DATABASE_ID, FRIENDSHIPS_COLLECTION_ID, friendshipId, { lastInteractionAt: iso })
      .catch((err) => console.log("Failed to update friendship interaction:", err));
  }, [friendshipId]);

  const runSync = useCallback(() => {
    return syncMessages(conversationId);
  }, [conversationId]);

  const queueSeenAnchorSync = useCallback(() => {
    if (seenSyncTimeoutRef.current) {
      clearTimeout(seenSyncTimeoutRef.current);
    }
    seenSyncTimeoutRef.current = setTimeout(() => {
      runSync()
        .then(() => refresh())
        .catch((err) => console.warn("Failed to sync from seen anchor:", err));
    }, 250);
  }, [refresh, runSync]);

  const noteOldestSeenMessage = useCallback((message: LocalMessage) => {
    if (!message?.$id || message.$id.startsWith('temp-')) return;

    const parsedMs = Number.isFinite(message.createdAtMs)
      ? message.createdAtMs
      : Date.parse(message.$createdAt);
    if (!Number.isFinite(parsedMs)) return;

    if (oldestSeenCreatedAtMsRef.current !== null && parsedMs >= oldestSeenCreatedAtMsRef.current) {
      return;
    }
    oldestSeenCreatedAtMsRef.current = parsedMs;

    noteSeenMessage(conversationId, message.$createdAt)
      .then((changed) => {
        if (changed) {
          queueSeenAnchorSync();
        }
      })
      .catch((err) => console.warn("Failed to persist seen message anchor:", err));
  }, [conversationId, queueSeenAnchorSync]);

  // Fetch profiles for message senders in group chat
  const fetchSenderProfiles = useCallback(async (senderIds: string[]) => {
    if (!isGroupChat) return;

    const uniqueIds = [...new Set(senderIds)].filter(
      (id) => id !== user?.$id && !senderProfiles[id] && !externalProfiles?.[id]
    );

    if (uniqueIds.length === 0) return;

    const newProfiles: Record<string, Profile> = {};

    for (const senderId of uniqueIds) {
      try {
        const profileDoc = await databases.getDocument(
          DATABASE_ID,
          PROFILES_COLLECTION_ID,
          senderId
        );
        newProfiles[senderId] = profileDoc as unknown as Profile;
      } catch (err) {
        newProfiles[senderId] = { $id: senderId, displayName: "Unknown" };
      }
    }

    setSenderProfiles((prev) => ({ ...prev, ...newProfiles }));
  }, [isGroupChat, user?.$id, senderProfiles, externalProfiles]);

  // Get profile for a sender
  const getProfile = (senderId: string): Profile | undefined => {
    if (senderId === user?.$id && profile) {
      return {
        $id: profile.$id,
        displayName: profile.displayName,
        avatarUrl: profile.avatarUrl,
        status: profile.status,
      };
    }
    return externalProfiles?.[senderId] || senderProfiles[senderId];
  };

  // Get avatar URL
  const getAvatarUrl = (avatarUrl?: string | null): string | null => {
    if (!avatarUrl) return null;
    // Check if it's already a full URL
    if (avatarUrl.startsWith("http")) return avatarUrl;
    // Otherwise, it's a file ID - construct the URL (avatars use feed bucket)
    try {
      return storage.getFileViewURL(FEED_BUCKET_ID, avatarUrl).toString();
    } catch {
      return null;
    }
  };

  useEffect(() => {
    if (isGroupChat && messages.length > 0) {
      const senderIds = messages.map((m) => m.senderId);
      fetchSenderProfiles(senderIds);
    }
  }, [messages, isGroupChat, fetchSenderProfiles]);

  // Cleanup the bot response timeout on unmount
  useEffect(() => {
    return () => {
      if (botResponseTimeoutRef.current) {
        clearTimeout(botResponseTimeoutRef.current);
      }
      if (seenSyncTimeoutRef.current) {
        clearTimeout(seenSyncTimeoutRef.current);
      }
    };
  }, []);

  const displayMessages = useMemo(() => {
    // `messages` is chronological ASC; pending messages are newer, so append.
    const combined = [...messages, ...pendingMessages];
    return combined.reverse();
  }, [messages, pendingMessages]);

  const onViewableItemsChanged = useCallback(
    ({ viewableItems }: { viewableItems: ViewToken[] }) => {
      const nextVisibleIds = new Set<string>();
      let oldestVisibleMessage: LocalMessage | null = null;

      for (const token of viewableItems) {
        const message = token.item as LocalMessage | undefined;
        if (message?.$id) {
          nextVisibleIds.add(message.$id);
          if (!message.$id.startsWith('temp-')) {
            const messageMs = Number.isFinite(message.createdAtMs)
              ? message.createdAtMs
              : Date.parse(message.$createdAt);
            if (Number.isFinite(messageMs)) {
              if (!oldestVisibleMessage || messageMs < oldestVisibleMessage.createdAtMs) {
                oldestVisibleMessage = {
                  ...message,
                  createdAtMs: messageMs,
                };
              }
            }
          }
        }
      }

      setVisibleMessageIds((prev) => {
        if (prev.size === nextVisibleIds.size) {
          let identical = true;
          for (const id of prev) {
            if (!nextVisibleIds.has(id)) {
              identical = false;
              break;
            }
          }
          if (identical) return prev;
        }
        return nextVisibleIds;
      });

      if (oldestVisibleMessage) {
        noteOldestSeenMessage(oldestVisibleMessage);
      }
    },
    [noteOldestSeenMessage]
  );

  const viewabilityConfig = useMemo(
    () => ({
      itemVisiblePercentThreshold: 35,
      minimumViewTime: 80,
    }),
    []
  );



  // Realtime subscription for instant messages on all platforms
  // Realtime subscription for live updates, with polling fallback
  const [usePollingFallback, setUsePollingFallback] = useState(false);

  useEffect(() => {
    const channel = `databases.${DATABASE_ID}.collections.${MESSAGES_COLLECTION_ID}.documents`;
    let unsubscribe: (() => void) | undefined;
    let isSubscribed = true; // Track if subscription is still active

    try {
      unsubscribe = client.subscribe(channel, (response) => {
        // Guard against callbacks after unmount
        if (!isSubscribed) return;
        
        try {
          const payload = response.payload as any;

          // Check if the message belongs to this conversation
          if (payload.conversationId === conversationId) {
            const isCreateEvent = response.events.includes("databases.*.collections.*.documents.*.create");
            const isUpdateEvent = response.events.includes("databases.*.collections.*.documents.*.update");

            if (isCreateEvent) {
              // For DMs, treat any incoming message as an interaction.
              if (payload.senderId && payload.senderId !== user?.$id) {
                touchFriendshipInteraction(new Date().toISOString());
              }

              // Check if this is a bot message - clear pending state
              if (payload.senderId === BOT_ID) {
                setBotResponsePending(false);
                if (botResponseTimeoutRef.current) {
                  clearTimeout(botResponseTimeoutRef.current);
                  botResponseTimeoutRef.current = null;
                }
              }

              // Only scroll if user is near bottom OR it's their own message OR it's a bot message
              if (isNearBottomRef.current || payload.senderId === user?.$id || payload.senderId === BOT_ID) {
                shouldScrollOnNextUpdate.current = true;
              }

              runSync()
                .then(() => refresh())
                .catch((err) => console.warn("Failed to sync after realtime message:", err));
            } else if (isUpdateEvent) {
              const payloadType = String(payload?.type || "").trim().toLowerCase();

              if (payloadType === "poll") {
                void (async () => {
                  const updatedPollMessage = await applyRealtimePollMessageUpdate(payload);
                  if (!updatedPollMessage) {
                    await runSync();
                    await refresh();
                    return;
                  }

                  const currentVotes = chatPollVotesByMessageIdRef.current;
                  const hasLocalSelection = Object.prototype.hasOwnProperty.call(currentVotes, updatedPollMessage.$id);
                  const selectedOptionIndex = hasLocalSelection ? currentVotes[updatedPollMessage.$id] ?? null : null;

                  if (shouldUseViewerScopedResults(updatedPollMessage, selectedOptionIndex)) {
                    await refreshChatPollViewerState(updatedPollMessage);
                    return;
                  }

                  delete pollViewerStateKeyByMessageIdRef.current[updatedPollMessage.$id];
                  setChatPollSnapshotsByMessageId((prev) => {
                    if (!Object.prototype.hasOwnProperty.call(prev, updatedPollMessage.$id)) return prev;
                    const next = { ...prev };
                    delete next[updatedPollMessage.$id];
                    return next;
                  });
                })().catch((err) => console.warn("Failed to apply realtime poll update:", err));
              } else {
                runSync()
                  .then(() => refresh())
                  .catch((err) => console.warn("Failed to sync after realtime update:", err));
              }
            } else if (response.events.includes("databases.*.collections.*.documents.*.delete")) {
              // Note: We don't remove from cache when server deletes - user keeps local history
            }
          }
        } catch (callbackErr) {
          // Silently handle callback errors to prevent crash
          console.warn("Realtime callback error:", callbackErr);
        }
      });
    } catch (err) {
      console.warn("Realtime subscribe unavailable; falling back to polling.", err);
      setUsePollingFallback(true);
    }

    return () => {
      isSubscribed = false; // Mark as unsubscribed before cleanup
      try {
        if (unsubscribe) unsubscribe();
      } catch (cleanupErr) {
        // Ignore cleanup errors (e.g., INVALID_STATE_ERR when connection already closed)
        console.warn("Realtime cleanup warning (safe to ignore):", cleanupErr);
      }
    };
  }, [
    applyRealtimePollMessageUpdate,
    conversationId,
    refresh,
    refreshChatPollViewerState,
    runSync,
    shouldUseViewerScopedResults,
    touchFriendshipInteraction,
    user?.$id,
  ]);

  // Polling fallback - only runs if realtime subscription failed
  useEffect(() => {
    if (!usePollingFallback) return;

    const interval = setInterval(() => {
      runSync()
        .then(() => refresh())
        .catch((err) => console.warn("Failed to sync messages:", err));
    }, 15000);

    return () => clearInterval(interval);
  }, [conversationId, refresh, runSync, usePollingFallback]);

  // Handle scroll position to determine if user is near bottom
  // In an inverted FlatList, "bottom" (newest messages) is at contentOffset.y = 0
  const handleScroll = useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset } = event.nativeEvent;
    const paddingToBottom = 100; // threshold in pixels
    // In inverted list, near bottom means contentOffset.y is close to 0
    const isNearBottom = contentOffset.y <= paddingToBottom;
    isNearBottomRef.current = isNearBottom;
  }, []);

  // Scroll to bottom (newest messages) when explicitly requested
  // In inverted FlatList, scrollToOffset({offset: 0}) scrolls to the bottom (newest)
  useEffect(() => {
    if (messages.length > 0 && shouldScrollOnNextUpdate.current) {
      shouldScrollOnNextUpdate.current = false;
      setTimeout(() => {
        flatListRef.current?.scrollToOffset({ offset: 0, animated: true });
      }, 100);
    }
  }, [messages]);

  const handleSend = async () => {
    const body = newMessage.trim();
    if (!body || !user) return;

    let pollSpec: { question: string; options: string[] } | null = null;
    try {
      pollSpec = parseChatPollCommand(body);
    } catch (err: any) {
      Alert.alert("Invalid poll", String(err?.message || "Invalid poll format."));
      return;
    }

    const nowIso = new Date().toISOString();
    setSending(true);
    setNewMessage("");

    // Set flag to scroll to bottom when our message appears
    shouldScrollOnNextUpdate.current = true;

    // Check if message might trigger a bot response (mentions @icebreaker, @alumniconnect, or @bot)
    const lowerBody = body.toLowerCase();
    const mightTriggerBot =
      !pollSpec &&
      (lowerBody.includes("@icebreaker") ||
        lowerBody.includes("@alumniconnect") ||
        lowerBody.includes("@bot"));

    // Check if there's an active bot session (bot responded within last 5 minutes)
    const SESSION_TIMEOUT_MINUTES = 5;
    const lastBotMessage = [...messages].reverse().find(m => m.senderId === BOT_ID);
    const hasActiveSession = lastBotMessage && lastBotMessage.$createdAt
      ? (Date.now() - new Date(lastBotMessage.$createdAt).getTime()) < SESSION_TIMEOUT_MINUTES * 60000
      : false;

    // Will trigger if explicit mention OR active session (same logic as backend)
    const willTriggerBot = !pollSpec && (mightTriggerBot || hasActiveSession);

    let serverCreated = false;
    try {
      const messageId = ID.unique();
      try {
        if (pollSpec) {
          await createChatPoll({
            conversationId,
            communityId: communityId || null,
            question: pollSpec.question,
            options: pollSpec.options,
            resultsVisibility: "after_vote",
            allowUnvote: true,
            closesAt: null,
          });
        } else {
          await databases.createDocument(
            DATABASE_ID,
            MESSAGES_COLLECTION_ID,
            messageId,
            {
              conversationId: conversationId,
              communityId: communityId || null,
              senderId: user.$id,
              body: body,
              type: 'text',
            }
          );
        }
      } catch (err: any) {
        // Backward-compat: older Appwrite schema doesn't have `type`.
        if (!pollSpec && isUnknownAttributeError(err, 'type')) {
          await databases.createDocument(
            DATABASE_ID,
            MESSAGES_COLLECTION_ID,
            messageId,
            {
              conversationId: conversationId,
              communityId: communityId || null,
              senderId: user.$id,
              body: body,
            }
          );
        } else {
          throw err;
        }
      }
      serverCreated = true;
      touchFriendshipInteraction(nowIso);

      if (onReconnected) {
        onReconnected(conversationId);
      }

      // Sync failures are non-fatal: message may already be visible via realtime
      // and we don't want to treat this as a failed send.
      try {
        await runSync();
        await refresh();
      } catch (syncErr) {
        console.warn('Post-send sync failed (non-fatal):', syncErr);
      }

      // If the message might trigger a bot, show the loading animation
      if (willTriggerBot && isGroupChat) {
        setBotResponsePending(true);
        // Set a timeout to hide the loading after 30 seconds if no response comes
        if (botResponseTimeoutRef.current) {
          clearTimeout(botResponseTimeoutRef.current);
        }
        botResponseTimeoutRef.current = setTimeout(() => {
          setBotResponsePending(false);
          botResponseTimeoutRef.current = null;
        }, 30000);
      }

      // Update lastActivityAt without blocking the UI
      databases.updateDocument(
        DATABASE_ID,
        PROFILES_COLLECTION_ID,
        user.$id,
        { lastActivityAt: nowIso }
      ).catch(err => console.log('Failed to update activity:', err));
    } catch (error) {
      console.error("Error sending message:", error);
      if (!serverCreated) {
        setNewMessage(body); // Only restore if the send itself failed
        if (pollSpec) {
          const message = String(
            (error as { message?: string })?.message || "Failed to create poll."
          );
          Alert.alert("Poll failed", message);
        }
      }
    } finally {
      setSending(false);
    }
  };

  const handleVoteChatPoll = useCallback(
    async (message: LocalMessage, optionIndex: number) => {
      if (!user?.$id) return;
      if (message.type !== "poll") return;
      if (!message.pollOptions || message.pollOptions.length < 2) return;
      const allowUnvote = !isExplicitFalse(message.pollAllowUnvote);

      const closeTime = message.pollClosesAt ? new Date(message.pollClosesAt).getTime() : null;
      if (closeTime !== null && Number.isFinite(closeTime) && closeTime <= Date.now()) {
        Alert.alert("Poll closed", "Voting for this poll has ended.");
        return;
      }

      const hasLocalSelection = Object.prototype.hasOwnProperty.call(chatPollVotesByMessageId, message.$id);
      let selected = hasLocalSelection ? chatPollVotesByMessageId[message.$id] ?? null : null;

      if (!allowUnvote && !hasLocalSelection) {
        const fetched = await fetchMyChatPollVote(message.$id);
        selected = fetched;
        setChatPollVotesByMessageId((prev) => ({
          ...prev,
          [message.$id]: fetched,
        }));
      }
      if (!allowUnvote && selected !== null) {
        Alert.alert("Vote locked", "You can't change your vote on this poll.");
        return;
      }

      setChatPollVotingMessageId(message.$id);
      try {
        const snapshot = await submitChatPollVote(message.$id, optionIndex);

        setChatPollVotesByMessageId((prev) => ({
          ...prev,
          [message.$id]: snapshot.selectedOptionIndex,
        }));
        setChatPollSnapshotsByMessageId((prev) => {
          if (!snapshot.resultsVisible) {
            if (!Object.prototype.hasOwnProperty.call(prev, message.$id)) return prev;
            const next = { ...prev };
            delete next[message.$id];
            return next;
          }

          const nextSnapshot: ChatPollResultSnapshot = {
            voteCounts: Array.isArray(snapshot.voteCounts)
              ? snapshot.voteCounts.map((count) =>
                  typeof count === "number" && Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0
                )
              : [],
            totalVotes:
              typeof snapshot.totalVotes === "number" && Number.isFinite(snapshot.totalVotes)
                ? Math.max(0, Math.floor(snapshot.totalVotes))
                : 0,
            resultsVisible: true,
          };

          return {
            ...prev,
            [message.$id]: nextSnapshot,
          };
        });
      } catch (err: any) {
        const msg = String(err?.message || err || "Failed to vote.");
        if (msg.toLowerCase().includes("poll is closed")) {
          Alert.alert("Poll closed", "Voting for this poll has ended.");
        } else if (msg.toLowerCase().includes("vote changes are disabled") || msg.toLowerCase().includes("unvoting is disabled")) {
          Alert.alert("Vote locked", "You can't change your vote on this poll.");
        } else if (msg.toLowerCase().includes("not allowed")) {
          Alert.alert("Not allowed", "You can't vote in this conversation.");
        } else {
          Alert.alert("Vote failed", msg);
        }
      } finally {
        setChatPollVotingMessageId(null);
      }
    },
    [chatPollVotesByMessageId, fetchMyChatPollVote, user?.$id]
  );

  const getTrailingToken = useCallback((text: string): { token: string; start: number } | null => {
    const match = text.match(/(?:^|\s)(@\S*)$/);
    if (!match || !match[1]) return null;
    return {
      token: match[1],
      start: text.length - match[1].length,
    };
  }, []);

  const showIcebreakerAutocomplete = useMemo(() => {
    const trailing = getTrailingToken(newMessage);
    if (!trailing) return false;
    const lower = trailing.token.toLowerCase();
    return (
      lower.startsWith("@") &&
      BOT_MENTION.startsWith(lower) &&
      lower !== BOT_MENTION
    );
  }, [getTrailingToken, newMessage]);

  const leadingIcebreakerMention = useMemo(() => {
    const match = newMessage.match(/^\s*@icebreaker\b\s*/i);
    if (!match) {
      return { hasMention: false, remainder: newMessage };
    }
    return {
      hasMention: true,
      remainder: newMessage.slice(match[0].length),
    };
  }, [newMessage]);

  const hasLeadingIcebreakerMention = leadingIcebreakerMention.hasMention;
  const composerBodyValue = leadingIcebreakerMention.remainder;

  const applyIcebreakerAutocomplete = useCallback(() => {
    setNewMessage((prev) => {
      const trailing = getTrailingToken(prev);
      if (!trailing) return prev;
      const prefix = prev.slice(0, trailing.start);
      return `${prefix}${BOT_MENTION} `;
    });
    requestAnimationFrame(() => composerInputRef.current?.focus());
  }, [getTrailingToken]);

  const appendIcebreakerMention = useCallback(() => {
    setNewMessage((prev) => {
      if (/(^|\s)@icebreaker(\s|$|[.,!?;:])/i.test(prev)) {
        return prev;
      }
      const trimmed = prev.trimStart();
      if (!trimmed) return `${BOT_MENTION} `;
      return `${BOT_MENTION} ${trimmed}`;
    });
    requestAnimationFrame(() => composerInputRef.current?.focus());
  }, []);

  const handleComposerChange = useCallback((next: string) => {
    if (!hasLeadingIcebreakerMention) {
      setNewMessage(next);
      return;
    }
    const normalized = next.replace(/^\s+/, "");
    setNewMessage(normalized ? `${BOT_MENTION} ${normalized}` : `${BOT_MENTION} `);
  }, [hasLeadingIcebreakerMention]);

  const removeLeadingIcebreakerMention = useCallback(() => {
    setNewMessage((prev) => {
      const match = prev.match(/^\s*@icebreaker\b\s*/i);
      if (!match) return prev;
      return prev.slice(match[0].length).replace(/^\s+/, "");
    });
    requestAnimationFrame(() => composerInputRef.current?.focus());
  }, []);

  const inferTypeFromMime = (mimeType?: string | null): 'image' | 'video' | 'audio' | 'file' => {
    const m = (mimeType || '').toLowerCase();
    if (m.startsWith('image/')) return 'image';
    if (m.startsWith('video/')) return 'video';
    if (m.startsWith('audio/')) return 'audio';
    return 'file';
  };

  const prepareUploadUri = useCallback(async (asset: {
    uri: string;
    name?: string | null;
    size?: number | null;
  }): Promise<{ uploadUri: string; cleanupUri: string | null }> => {
    const sourceUri = asset.uri;
    if (!sourceUri.startsWith('content://')) {
      return { uploadUri: sourceUri, cleanupUri: null };
    }

    const size = typeof asset.size === 'number' ? asset.size : null;
    const needsFileSchemeCopy = size === null || size > APPWRITE_CHUNK_SIZE_BYTES;
    if (!needsFileSchemeCopy) {
      return { uploadUri: sourceUri, cleanupUri: null };
    }

    const writableDir = FileSystem.cacheDirectory || FileSystem.documentDirectory;
    if (!writableDir) {
      throw new Error('No writable cache directory is available for attachment upload.');
    }

    // react-native-appwrite chunk upload reads from file:// via expo-file-system.
    const safeName = (asset.name || `upload_${Date.now()}`).replace(/[^a-zA-Z0-9._-]/g, '_');
    const tempUri = `${writableDir}chat_upload_${Date.now()}_${Math.random().toString(36).slice(2)}_${safeName}`;
    await FileSystem.copyAsync({ from: sourceUri, to: tempUri });
    return { uploadUri: tempUri, cleanupUri: tempUri };
  }, []);

  // Shared pipeline: validate sizes, create optimistic messages, upload & send.
  const processAttachments = useCallback(async (
    assets: { uri: string; mimeType?: string | null; name?: string | null; size?: number | null }[],
  ) => {
    if (!user || !assets.length) return;

    // Defer heavy processing to after UI interactions complete (prevents ANR)
    InteractionManager.runAfterInteractions(async () => {
      const images = assets.filter((a) => (a.mimeType || '').toLowerCase().startsWith('image/'));
      const nonImages = assets.filter((a) => !(a.mimeType || '').toLowerCase().startsWith('image/'));
      const trimmedImages = images.slice(0, 9);
      const trimmed = [...trimmedImages, ...nonImages];
      if (images.length > 9) {
        Alert.alert('Limit reached', 'You can send up to 9 images at once.');
      }

      // Validate file sizes
      const oversizedFiles: string[] = [];
      const validFiles = trimmed.filter((asset) => {
        const mimeType = (asset.mimeType || '').toLowerCase();
        const size = asset.size || 0;
        const type = inferTypeFromMime(mimeType);

        let limit: number;
        let limitLabel: string;
        if (type === 'image') {
          limit = FILE_SIZE_LIMITS.image;
          limitLabel = '20MB';
        } else if (type === 'video') {
          limit = FILE_SIZE_LIMITS.video;
          limitLabel = '200MB';
        } else if (type === 'audio') {
          limit = FILE_SIZE_LIMITS.audio;
          limitLabel = '200MB';
        } else {
          limit = FILE_SIZE_LIMITS.file;
          limitLabel = '100MB';
        }

        if (size > limit) {
          oversizedFiles.push(`${asset.name || 'File'} (${formatFileSize(size)}) exceeds ${limitLabel} limit`);
          return false;
        }
        return true;
      });

      if (oversizedFiles.length > 0) {
        Alert.alert(
          'File too large',
          oversizedFiles.join('\n'),
          [{ text: 'OK' }]
        );
      }

      if (validFiles.length === 0) {
        return; // All files were too large
      }

      const now = Date.now();
      const tempMessages = validFiles.map((asset, index) => {
        const tempId = `temp-${now}-${index}`;
        const mimeType = asset.mimeType || 'application/octet-stream';
        const type = inferTypeFromMime(mimeType);
        return {
          $id: tempId,
          $createdAt: new Date().toISOString(),
          conversationId,
          senderId: user.$id,
          type,
          body: '',
          createdAtMs: Date.now() + index,
          hasAttachments: true,
          status: 'uploading' as const,
          attachment: {
            id: tempId,
            messageId: tempId,
            bucketId: '',
            fileId: '',
            fileType: null,
            mimeType,
            fileName: asset.name || `upload_${now}_${index}`,
            fileSize: asset.size ?? null,
            // For pending uploads, keep the picker URI for immediate local preview.
            localPath: asset.uri,
            downloadStatus: 'uploading',
          },
          bucketId: undefined,
          fileId: undefined,
          mimeType,
          fileName: asset.name || `upload_${now}_${index}`,
          fileSize: asset.size ?? null,
          localPath: asset.uri,
          downloadStatus: 'uploading',
        } as LocalMessage & { status: 'uploading' };
      });

      setPendingMessages((prev) => [...prev, ...tempMessages]);
      shouldScrollOnNextUpdate.current = true;
      const interactionIso = new Date().toISOString();

      try {
        for (let index = 0; index < validFiles.length; index += 1) {
          const asset = validFiles[index];
          const tempId = `temp-${now}-${index}`;
          const uri = asset.uri;
          const mimeType = asset.mimeType || 'application/octet-stream';
          const fileName = asset.name || `upload_${Date.now()}`;

          // Use size from picker metadata; skip heavy blob fetch (causes ANR)
          // The server will determine actual size; we use metadata estimate for UI
          const size = asset.size || 0;
          let uploadUri = uri;
          let cleanupUri: string | null = null;

          try {
            const prepared = await prepareUploadUri(asset);
            uploadUri = prepared.uploadUri;
            cleanupUri = prepared.cleanupUri;

            const rnFile = { uri: uploadUri, type: mimeType, name: fileName, size };
            const uploadedFile = await storage.createFile(
              CHAT_BUCKET_ID,
              ID.unique(),
              rnFile,
              [Permission.read(Role.any())]
            );

            const type = inferTypeFromMime(mimeType);
            const messageId = ID.unique();
            try {
              await databases.createDocument(
                DATABASE_ID,
                MESSAGES_COLLECTION_ID,
                messageId,
                {
                  conversationId,
                  communityId: communityId || null,
                  senderId: user.$id,
                  body: '',
                  type,
                  bucketId: CHAT_BUCKET_ID,
                  fileId: uploadedFile.$id,
                  mimeType,
                  fileName,
                  fileSize: uploadedFile.sizeOriginal || size || null,
                }
              );
            } catch (err: any) {
              // Backward-compat: fall back to legacy `attachments` array + empty body.
              if (
                isUnknownAttributeError(err, 'type') ||
                isUnknownAttributeError(err, 'bucketId') ||
                isUnknownAttributeError(err, 'fileId') ||
                isUnknownAttributeError(err, 'mimeType') ||
                isUnknownAttributeError(err, 'fileName') ||
                isUnknownAttributeError(err, 'fileSize')
              ) {
                await databases.createDocument(
                  DATABASE_ID,
                  MESSAGES_COLLECTION_ID,
                  messageId,
                  {
                    conversationId,
                    communityId: communityId || null,
                    senderId: user.$id,
                    body: '',
                    attachments: [uploadedFile.$id],
                  }
                );
              } else {
                throw err;
              }
            }
            touchFriendshipInteraction(interactionIso);

            // Remove just this optimistic message.
            setPendingMessages((prev) => prev.filter((m) => m.$id !== tempId));

            // Pull in the real message quickly (realtime may already do this).
            try {
              await runSync();
              await cacheUploadedMediaFromLocal({
                attachmentId: messageId,
                fileId: uploadedFile.$id,
                fileName,
                fileSize: uploadedFile.sizeOriginal || size || null,
                sourceUri: uploadUri,
              });
              await refresh();
            } catch (syncErr) {
              console.warn('Sync after upload failed (non-fatal):', syncErr);
            }
          } finally {
            if (cleanupUri) {
              FileSystem.deleteAsync(cleanupUri, { idempotent: true }).catch(() => {
                // Non-fatal; OS cache cleanup can handle leftover temp files.
              });
            }
          }
        }
      } catch (error: any) {
        console.error('Error sending attachments:', error);
        Alert.alert('Error', error?.message || 'Failed to send attachments. Please try again.');

        // Best-effort: clear any remaining stuck pending uploads.
        setPendingMessages((prev) => prev.filter((m) => m.status !== 'uploading'));
      }
    }); // End of InteractionManager.runAfterInteractions
  }, [user, conversationId, communityId, prepareUploadUri]);

  // Pick photos via the Android Photo Picker (ACTION_PICK_IMAGES) / iOS PHPicker.
  // No runtime permissions required — the system grants temporary access to selected files.
  const handlePickPhotos = useCallback(async () => {
    if (!user || sending) return;

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsMultipleSelection: true,
      selectionLimit: 9,
      quality: 0.8,
    });

    if (result.canceled) return;
    const pickerAssets = result.assets ?? [];
    if (!pickerAssets.length) return;

    // Normalize expo-image-picker assets to the shape processAttachments expects.
    const normalized = pickerAssets.map((a) => ({
      uri: a.uri,
      mimeType: a.mimeType || 'image/jpeg',
      name: a.fileName || `photo_${Date.now()}.jpg`,
      size: a.fileSize ?? null,
    }));
    await processAttachments(normalized);
  }, [user, sending, processAttachments]);

  // Pick files via the document picker (SAF / ACTION_OPEN_DOCUMENT).
  const handlePickFiles = useCallback(async () => {
    if (!user || sending) return;

    const result = await DocumentPicker.getDocumentAsync({
      multiple: true,
      // IMPORTANT: false prevents synchronous file copy that blocks UI thread
      copyToCacheDirectory: false,
      type: '*/*',
    });

    if (result.canceled) return;
    const assets = result.assets ?? [];
    if (!assets.length) return;

    await processAttachments(assets);
  }, [user, sending, processAttachments]);

  const handleAttach = useCallback(() => {
    if (!user || sending) return;

    if (!showAttachPanel) Keyboard.dismiss();
    setShowAttachPanel((prev) => !prev);
  }, [user, sending, showAttachPanel]);

  const openPollComposer = useCallback(() => {
    if (!user || sending) return;
    setShowAttachPanel(false);
    setPollDraftQuestion("");
    setPollDraftOptions(["", ""]);
    setPollDraftAllowUnvote(true);
    setPollDraftResultsVisibility("after_vote");
    setPollDraftClosesAt(null);
    setPollSettingsExpanded(false);
    setPollResultsVisibilityDropdownOpen(false);
    setPollClosePickerModalVisible(false);
    setPollModalVisible(true);
  }, [sending, user]);

  const closePollComposer = useCallback(() => {
    if (pollCreating) return;
    setPollModalVisible(false);
    setPollDraftQuestion("");
    setPollDraftOptions(["", ""]);
    setPollDraftAllowUnvote(true);
    setPollDraftResultsVisibility("after_vote");
    setPollDraftClosesAt(null);
    setPollSettingsExpanded(false);
    setPollResultsVisibilityDropdownOpen(false);
    setPollClosePickerModalVisible(false);
  }, [pollCreating]);

  const pollDraftHasQuestion = pollDraftQuestion.trim().length > 0;
  const pollDraftOptionCount = pollDraftOptions
    .map((opt) => opt.trim())
    .filter(Boolean)
    .slice(0, 6)
    .length;
  const pollCloseTimeRequired = pollDraftResultsVisibility === "after_close" && !pollDraftClosesAt;
  const pollCreateDisabled =
    pollCreating || !pollDraftHasQuestion || pollDraftOptionCount < 2 || pollCloseTimeRequired;

	  const submitPoll = useCallback(async () => {
	    if (!user?.$id || sending || pollCreating) return;

	    const question = pollDraftQuestion.trim();
	    const options = pollDraftOptions.map((opt) => opt.trim()).filter(Boolean).slice(0, 6);
	    const closesAtMs = pollDraftClosesAt ? new Date(pollDraftClosesAt).getTime() : null;

	    if (!question) {
	      Alert.alert("Required", "Poll question is required.");
	      return;
	    }
	    if (question.length > 280) {
	      Alert.alert("Too long", "Poll question must be 280 characters or fewer.");
	      return;
	    }
	    if (options.length < 2) {
	      Alert.alert("Required", "Poll must have at least 2 options.");
	      return;
	    }
	    if (options.some((opt) => opt.length > 240)) {
	      Alert.alert("Too long", "Each poll option must be 240 characters or fewer.");
	      return;
	    }

	    if (pollDraftResultsVisibility === "after_close" && !pollDraftClosesAt) {
	      Alert.alert("Required", "Set a close time when results visibility is 'After close'.");
	      return;
	    }

	    if (pollDraftClosesAt) {
	      if (!Number.isFinite(closesAtMs) || closesAtMs === null || closesAtMs <= Date.now()) {
	        Alert.alert("Invalid", "Close time has already passed. Please pick a future time.");
	        return;
	      }
	    }

	    setPollCreating(true);
	    let serverCreated = false;
	    try {
	      if (pollDraftClosesAt && closesAtMs !== null && closesAtMs <= Date.now()) {
	        Alert.alert("Invalid", "Close time has already passed. Please pick a future time.");
	        return;
	      }
	      await createChatPoll({
          conversationId,
          communityId: communityId || null,
          question,
          options,
          resultsVisibility: pollDraftResultsVisibility,
          allowUnvote: pollDraftAllowUnvote,
          closesAt: pollDraftClosesAt,
        });

      serverCreated = true;
      touchFriendshipInteraction(new Date().toISOString());

      try {
        await runSync();
        await refresh();
      } catch {
        // non-fatal
      }

      await loadChatPollVotes();
      setPollModalVisible(false);
      setPollDraftQuestion("");
      setPollDraftOptions(["", ""]);
      setPollDraftAllowUnvote(true);
      setPollDraftResultsVisibility("after_vote");
      setPollDraftClosesAt(null);
      setPollSettingsExpanded(false);
      setPollResultsVisibilityDropdownOpen(false);
      setPollClosePickerModalVisible(false);
    } catch (err: any) {
      const msg = String(err?.message || err || "Failed to create poll.");
      if (
        isUnknownAttributeError(err, "pollOptions") ||
        isUnknownAttributeError(err, "pollVoteCounts") ||
        isUnknownAttributeError(err, "pollTotalVotes") ||
        isUnknownAttributeError(err, "pollResultsVisibility") ||
        isUnknownAttributeError(err, "pollAllowUnvote") ||
        isUnknownAttributeError(err, "pollClosesAt")
      ) {
        Alert.alert("Setup required", "Chat poll schema is missing in Appwrite (messages.poll* fields).");
      } else if (!serverCreated) {
        Alert.alert("Poll failed", msg);
      }
    } finally {
      setPollCreating(false);
    }
  }, [
    communityId,
    conversationId,
    loadChatPollVotes,
    pollCreating,
    pollDraftAllowUnvote,
    pollDraftClosesAt,
    pollDraftOptions,
    pollDraftQuestion,
    pollDraftResultsVisibility,
    refresh,
    runSync,
    sending,
    touchFriendshipInteraction,
    user?.$id,
  ]);

  // Close attachment panel on Android hardware back instead of navigating away.
  useEffect(() => {
    if (!showAttachPanel) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      setShowAttachPanel(false);
      return true; // consume the event
    });
    return () => sub.remove();
  }, [showAttachPanel]);

  // Close attachment panel when navigating out of My Group.
  useFocusEffect(
    React.useCallback(() => {
      return () => {
        setShowAttachPanel(false);
      };
    }, [])
  );

  // Handle reporting any message (opens modal)
  const handleReportMessage = (message: LocalMessage) => {
    setMessageToReport(message);
    setReportReason(""); // Reset input
    setReportModalVisible(true);
  };

  // Submit the report
  const submitReport = async () => {
    if (!messageToReport) return;
    if (!reportReason.trim()) {
      Alert.alert("Required", "Please enter a reason for reporting.");
      return;
    }
    const reporterId = String(user?.$id || "").trim();
    if (!reporterId) {
      Alert.alert("Error", "You must be logged in to report messages.");
      return;
    }
    if (!SUBMIT_REPORT_FUNCTION_ID) {
      Alert.alert("Error", "Missing EXPO_PUBLIC_SUBMIT_REPORT_FUNCTION_ID");
      return;
    }

    setReportSubmitting(true);
    try {
      const execution = await functions.createExecution({
        functionId: SUBMIT_REPORT_FUNCTION_ID,
        body: JSON.stringify({
          messageId: messageToReport.$id,
          conversationId: conversationId,
          communityId: communityId || null,
          reason: reportReason.trim(),
        }),
        async: false,
      });

      const parsed = parseSubmitReportResponse(execution?.responseBody);
      if (parsed?.ok === false) {
        throw new Error(parsed.error || "Failed to send report. Please try again.");
      }

      if (parsed?.ok !== true) {
        throw new Error("Failed to send report. Please try again.");
      }

      setReportModalVisible(false);
      Alert.alert(
        "Report Sent",
        "Thank you for helping keep our community safe. An admin will review your report."
      );
    } catch (error) {
      console.error("Error submitting report:", error);
      const rawMessage = String((error as { message?: string })?.message || "Failed to send report. Please try again.");
      const normalized = rawMessage.toLowerCase();
      const message = normalized.includes("function with the requested id could not be found")
        ? `Report submit function not found (or execute permission missing).\nFunctionId: ${SUBMIT_REPORT_FUNCTION_ID}`
        : rawMessage;
      Alert.alert("Error", message);
    } finally {
      setReportSubmitting(false);
    }
  };

  const renderMessage = ({ item, index }: { item: LocalMessage; index: number }) => {
    const isOwn = item.senderId === user?.$id;
    const isBot = item.senderId === BOT_ID;
    const senderProfile = getProfile(item.senderId);
    const avatarUrl = getAvatarUrl(senderProfile?.avatarUrl);
    const currentMarker = getChatDateMarker(item.$createdAt);
    const olderMessage = displayMessages[index + 1];
    const olderMarker = olderMessage ? getChatDateMarker(olderMessage.$createdAt) : null;
    const showDateMarker = Boolean(currentMarker && currentMarker.key !== olderMarker?.key);
    const isMessageVisible = visibleMessageIds.size === 0 || visibleMessageIds.has(item.$id);

    // IMPORTANT: FlatList receives reversed data, so we need to calculate
    // the original index to get the chronologically previous message
    const originalIndex = messages.length - 1 - index;
    const prevMessage = originalIndex > 0 ? messages[originalIndex - 1] : null;

    // Check if we should show sender info (first message or different sender from previous)
    const showSenderInfo = isGroupChat && !isOwn &&
      (!prevMessage || prevMessage.senderId !== item.senderId);

    // Render bot message with special BotMessageBubble component
    if (isBot) {
      const botProfile = getProfile(item.senderId);
      const botAvatarUrl = getAvatarUrl(botProfile?.avatarUrl);
      const botDisplayName = isGroupChat ? BOT_DISPLAY_NAME : botProfile?.displayName || "Icebreaker AI";

      // Check if this is the first message from the bot in a sequence
      const isFirstBotInSequence = !prevMessage || prevMessage.senderId !== BOT_ID;

      return (
        <View className="mb-1 w-full">
          {showDateMarker && currentMarker ? (
            <View className="items-center mb-2">
              <View className="px-3 py-1 rounded-full bg-white/10 border border-white/15">
                <Text className="text-slate-300 text-[11px] font-semibold">{currentMarker.label}</Text>
              </View>
            </View>
          ) : null}

          <View className="items-start">
            {/* Bot name - show only for first message in a bot sequence */}
            {isFirstBotInSequence && (
              <Text
                className="text-purple-400 text-[11px] mb-1 ml-10 font-medium"
                style={isGroupChat ? BOT_NAME_FONT_STYLE : undefined}
              >
                {botDisplayName}
              </Text>
            )}

            <View className="flex-row items-start">
              {/* Bot Avatar - always show for bot messages (or spacer for consecutive) */}
              <View className="mr-1.5">
                {isFirstBotInSequence ? (
                  <TouchableOpacity
                    activeOpacity={0.8}
                    onLongPress={appendIcebreakerMention}
                    delayLongPress={250}
                  >
                    {botAvatarUrl ? (
                      <Image
                        source={{ uri: botAvatarUrl }}
                        className="w-8 h-8 rounded-full"
                        resizeMode="cover"
                      />
                    ) : (
                      <View className="w-8 h-8 rounded-full items-center justify-center"
                        style={{ backgroundColor: '#8B5CF6' }}>
                        <Text className="text-[#fff] text-xs font-bold">
                          {botDisplayName.charAt(0)?.toUpperCase() || "🤖"}
                        </Text>
                      </View>
                    )}
                  </TouchableOpacity>
                ) : (
                  <View className="w-8" />
                )}
              </View>

              {/* Bot Message Bubble - with long press to report */}
              <BotMessageBubble
                isLoading={false}
                text={item.body}
                timestamp={formatChatTime(item.$createdAt)}
                onLongPress={() => handleReportMessage(item)}
                textStyle={isGroupChat ? BOT_MESSAGE_FONT_STYLE : undefined}
              />
            </View>
          </View>
        </View>
      );
    }

    return (
      <View className="mb-1 w-full">
        {showDateMarker && currentMarker ? (
          <View className="items-center mb-2">
            <View className="px-3 py-1 rounded-full bg-white/10 border border-white/15">
              <Text className="text-slate-300 text-[11px] font-semibold">{currentMarker.label}</Text>
            </View>
          </View>
        ) : null}

        {/* Sender name (Only for group chat others) */}
        {showSenderInfo && (
          <Text className="text-slate-400 text-[11px] mb-1 ml-10">
            {senderProfile?.displayName || "Unknown"}
          </Text>
        )}

        {/* Main fix: avoid flex-row-reverse; align with justify-end */}
        <View className={`w-full flex-row ${isOwn ? "justify-end" : "justify-start"} items-start`}>
          {/* Avatar for other users in group chat */}
          {isGroupChat && !isOwn && (
            <View className="mr-1.5">
              {showSenderInfo || !prevMessage || prevMessage.senderId !== item.senderId ? (
	                <TouchableOpacity
	                  onPress={() => onUserAvatarPress?.(item.senderId)}
	                  disabled={!onUserAvatarPress}
	                  activeOpacity={0.7}
	                >
	                  <ProfileAvatar
	                    avatarUrl={avatarUrl}
	                    displayName={senderProfile?.displayName}
	                    status={senderProfile?.status}
	                    size={32}
	                  />
	                </TouchableOpacity>
              ) : (
                <View className="w-8" />
              )}
            </View>
          )}

          {/* Message bubble wrapper - only bot messages can be reported */}
          <Pressable
            onLongPress={undefined}
            className={`${isOwn ? "items-end" : "items-start"} ${item.type === 'text' || item.type === 'post_share' || !item.attachment ? 'max-w-[85%]' : ''}`}
            style={item.type === "poll" ? { width: "85%", maxWidth: 340 } : undefined}
          >
            {item.type === 'poll' ? (
              (() => {
                const voteSnapshot = chatPollSnapshotsByMessageId[item.$id];
                const resultsVisibility = normalizePollResultsVisibility(item.pollResultsVisibility);
                const closeTimeMs = toPollCloseTimeMs(item.pollClosesAt ?? null);
                const pollClosed = closeTimeMs !== null && closeTimeMs <= Date.now();
                const resultsArePublic =
                  resultsVisibility === "always" || (resultsVisibility === "after_close" && pollClosed);
                const shouldUseSnapshotResults = resultsVisibility !== "always";
                const voteCounts =
                  shouldUseSnapshotResults && voteSnapshot?.resultsVisible
                    ? voteSnapshot.voteCounts
                    : item.pollVoteCounts || [];
                const totalVotes =
                  shouldUseSnapshotResults &&
                  voteSnapshot?.resultsVisible &&
                  typeof voteSnapshot.totalVotes === "number" &&
                  Number.isFinite(voteSnapshot.totalVotes)
                    ? Math.max(0, Math.floor(voteSnapshot.totalVotes))
                    : typeof item.pollTotalVotes === "number" && Number.isFinite(item.pollTotalVotes)
                      ? Math.max(0, Math.floor(item.pollTotalVotes))
                      : voteCounts.reduce((sum, count) => sum + (Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0), 0);
                const resultsVisibleOverride = resultsArePublic ? null : voteSnapshot?.resultsVisible === true;

                return (
              <ChatPollMessageBubble
                question={String(item.body || "").trim() || "Poll"}
                options={item.pollOptions || []}
                voteCounts={voteCounts}
                totalVotes={totalVotes}
                selectedOptionIndex={
                  Object.prototype.hasOwnProperty.call(chatPollVotesByMessageId, item.$id)
                    ? chatPollVotesByMessageId[item.$id] ?? null
                    : null
                }
                resultsVisibility={
                  resultsVisibility
                }
                resultsVisibleOverride={resultsVisibleOverride}
                allowUnvote={!isExplicitFalse(item.pollAllowUnvote)}
                closesAt={item.pollClosesAt ?? null}
                voting={chatPollVotingMessageId === item.$id}
                isOwn={isOwn}
                timestamp={formatChatTime(item.$createdAt)}
                onVote={(optionIndex) => handleVoteChatPoll(item, optionIndex)}
              />
                );
              })()
            ) : item.type === 'post_share' ? (
              (() => {
                const payload = parsePostSharePayload(item.body);
                if (!payload) {
                  return (
                    <View
                      className={`pl-3 pr-1.5 py-2 rounded-2xl ${isOwn
                        ? "bg-[#01294D] rounded-tr-none"
                        : "bg-[#0a1628] rounded-tl-none"
                        }`}
                    >
                      <Text className="text-white text-sm leading-5">{item.body || "Shared post"}</Text>
                      <Text className="text-slate-500 text-[11px] mt-0.5 text-right">
                        {formatChatTime(item.$createdAt)}
                      </Text>
                    </View>
                  );
                }

                return (
                  <TouchableOpacity
                    disabled={!onOpenPost}
                    onPress={() => onOpenPost?.(payload.postId)}
                    activeOpacity={0.85}
                    className={`px-3 py-2 rounded-2xl border ${isOwn
                      ? "bg-[#01294D] border-[#5eb3f8]/30 rounded-tr-none"
                      : "bg-[#0a1628] border-white/10 rounded-tl-none"
                      }`}
                  >
                    <Text className="text-[#5eb3f8] text-[11px] font-semibold uppercase tracking-wide">
                      Shared post
                    </Text>
                    <Text className="text-white text-sm font-semibold mt-1" numberOfLines={2}>
                      {payload.title}
                    </Text>
                    {payload.preview ? (
                      <Text className="text-slate-300 text-xs mt-1" numberOfLines={3}>
                        {payload.preview}
                      </Text>
                    ) : null}
                    {onOpenPost ? (
                      <Text className="text-[#7ec4fa] text-xs mt-2 font-medium">Tap to open in feed</Text>
                    ) : null}
                    <Text className="text-slate-500 text-[11px] mt-1.5 text-right">
                      {formatChatTime(item.$createdAt)}
                    </Text>
                  </TouchableOpacity>
                );
              })()
            ) : item.type === 'text' ? (
              <View
                className={`pl-3 pr-1.5 py-2 rounded-2xl ${isOwn
                  ? "bg-[#01294D] rounded-tr-none"
                  : "bg-[#0a1628] rounded-tl-none"
                  }`}
              >
                <Text className="text-white text-sm leading-5">{item.body || "Shared post"}</Text>
                <Text className="text-slate-500 text-[11px] mt-0.5 mr-1 text-right">
                  {formatChatTime(item.$createdAt)}
                </Text>
              </View>
            ) : !item.attachment ? (
              <View
                className={`pl-3 pr-1.5 py-2 rounded-2xl ${isOwn
                  ? "bg-[#01294D] rounded-tr-none"
                  : "bg-[#0a1628] rounded-tl-none"
                  }`}
              >
                <Text className="text-white text-sm leading-5">Attachment unavailable</Text>
                <Text className="text-slate-500 text-[11px] mt-0.5 text-right">
                  {formatChatTime(item.$createdAt)}
                </Text>
              </View>
            ) : item.type === 'image' ? (
              <Pressable onPress={() => openImageViewer(item.$id)}>
                <ImageMessageBubble
                  key={item.attachment.id}
                  isOwn={isOwn}
                  timestamp={formatChatTime(item.$createdAt)}
                  attachment={item.attachment}
                  isVisible={isChatVisible && isMessageVisible}
                  onDownloaded={() => refresh()}
                  isUploading={(item as any).status === 'uploading'}
                />
              </Pressable>
            ) : item.type === 'video' ? (
              <VideoMessageBubble
                key={item.attachment.id}
                isOwn={isOwn}
                timestamp={formatChatTime(item.$createdAt)}
                attachment={item.attachment}
                isVisible={isChatVisible && isMessageVisible}
                onDownloaded={() => refresh()}
                isUploading={(item as any).status === 'uploading'}
              />
            ) : item.type === 'audio' ? (
              <AudioMessageBubble
                key={item.attachment.id}
                isOwn={isOwn}
                timestamp={formatChatTime(item.$createdAt)}
                attachment={item.attachment}
                isVisible={isChatVisible && isMessageVisible}
                onDownloaded={() => refresh()}
                isUploading={(item as any).status === 'uploading'}
              />
            ) : (
              <FileMessageBubble
                key={item.attachment.id}
                isOwn={isOwn}
                timestamp={formatChatTime(item.$createdAt)}
                attachment={item.attachment}
                label="File"
                isVisible={isChatVisible && isMessageVisible}
                onDownloaded={() => refresh()}
                isUploading={(item as any).status === 'uploading'}
              />
            )}
          </Pressable>
        </View>
      </View>
    );
  };

  if (loading) {
    return (
      <View className="flex-1 bg-[#000814] items-center justify-center">
        <ActivityIndicator size="large" color="#5eb3f8" />
      </View>
    );
  }

  return (
    <Animated.View
      style={[
        {
          flex: 1,
          backgroundColor: '#000814',
        },
        animatedContainerStyle,
      ]}
    >
      {syncError ? (
        <View className="mx-3 mt-2 px-3 py-2 rounded-xl border border-amber-400/30 bg-amber-500/10">
          <Text className="text-amber-200 text-xs">{syncError}</Text>
        </View>
      ) : null}

      {/* Messages List - Inverted FlatList for chat (newest at bottom) */}
      <FlatList
        ref={flatListRef}
        data={displayMessages} // Newest message at index 0 (works with inverted FlatList)
        extraData={visibleMessageIds}
        inverted={true} // Renders from bottom - industry standard for chat apps
        keyExtractor={(item) => item.$id}
        renderItem={renderMessage}
        onViewableItemsChanged={onViewableItemsChanged}
        viewabilityConfig={viewabilityConfig}
        contentContainerStyle={{ paddingHorizontal: 12, paddingVertical: 10, flexGrow: 1 }}
        ListEmptyComponent={
          syncError ? null : (
            <View className="flex-1 items-center justify-center py-20">
              <Text className="text-slate-400 text-center">
                No messages yet.{"\n"}Start the conversation!
              </Text>
            </View>
          )
        }
        ListHeaderComponent={
          botResponsePending ? (() => {
            const botProfile = getProfile(BOT_ID);
            const botAvatarUrl = getAvatarUrl(botProfile?.avatarUrl);
            const botDisplayName = isGroupChat ? BOT_DISPLAY_NAME : botProfile?.displayName || "Icebreaker AI";
            return (
              <View className="mb-1 items-start">
                <Text
                  className="text-purple-400 text-[11px] mb-1 ml-10 font-medium"
                  style={isGroupChat ? BOT_NAME_FONT_STYLE : undefined}
                >
                  {botDisplayName} is thinking...
                </Text>
                <View className="flex-row items-start">
                  {/* Bot Avatar */}
                  <View className="mr-1.5">
                    {botAvatarUrl ? (
                      <Image
                        source={{ uri: botAvatarUrl }}
                        className="w-8 h-8 rounded-full"
                        resizeMode="cover"
                      />
                    ) : (
                      <View className="w-8 h-8 rounded-full items-center justify-center"
                        style={{ backgroundColor: '#8B5CF6' }}>
                        <Text className="text-[#fff] text-xs font-bold">
                          {botDisplayName.charAt(0)?.toUpperCase() || "🤖"}
                        </Text>
                      </View>
                    )}
                  </View>
                  {/* Loading Orb */}
                  <BotMessageBubble
                    isLoading={true}
                    text=""
                    timestamp=""
                    textStyle={isGroupChat ? BOT_MESSAGE_FONT_STYLE : undefined}
                  />
                </View>
              </View>
            );
          })() : null
        }
        onScroll={handleScroll}
        scrollEventThrottle={100}
        keyboardShouldPersistTaps="handled"
      />

      {/* Input Area */}
      <View className="border-t border-white/10 bg-[#050C19] px-3 py-2">
        {showIcebreakerAutocomplete ? (
          <TouchableOpacity
            activeOpacity={0.85}
            onPress={applyIcebreakerAutocomplete}
            className="mb-2 self-start bg-[#0a1628] border border-[#5eb3f8]/35 rounded-full px-3 py-1.5"
          >
            <Text className="text-[12px] font-semibold text-[#5eb3f8]">Mention {BOT_MENTION}</Text>
          </TouchableOpacity>
        ) : null}
        <View className="flex-row items-center">
          <TouchableOpacity
            onPress={handleAttach}
            disabled={sending}
            className={`mr-2 w-11 h-11 rounded-full items-center justify-center ${showAttachPanel ? "bg-[#01294D]" : "bg-[#0a1628]"}`}
          >
            <Text className={`text-lg ${showAttachPanel ? "text-white" : "text-[#5eb3f8]"}`}>{showAttachPanel ? "✕" : "＋"}</Text>
          </TouchableOpacity>
          <View className={`flex-1 bg-[#0a1628] rounded-2xl px-3 py-2 border ${hasLeadingIcebreakerMention ? "border-[#5eb3f8]/50" : "border-white/10"}`}>
            {hasLeadingIcebreakerMention ? (
              <TouchableOpacity
                activeOpacity={0.8}
                onPress={removeLeadingIcebreakerMention}
                className="self-start mb-1 bg-[#01294D] border border-[#5eb3f8]/45 rounded-full px-2.5 py-0.5"
              >
                <Text className="text-[12px] font-semibold text-[#5eb3f8]">{BOT_MENTION}</Text>
              </TouchableOpacity>
            ) : null}
            <TextInput
              ref={composerInputRef}
              value={hasLeadingIcebreakerMention ? composerBodyValue : newMessage}
              onChangeText={handleComposerChange}
              onFocus={() => setShowAttachPanel(false)}
              placeholder="Type a message..."
              placeholderTextColor="#64748b"
              multiline
              maxLength={1000}
              selectionColor={BRIGHT_BLUE}
              className="text-white max-h-20 px-1 py-0"
            />
          </View>
          <TouchableOpacity
            onPress={handleSend}
            disabled={sending || !newMessage.trim()}
            className={`ml-2 w-11 h-11 rounded-full items-center justify-center ${newMessage.trim() ? "bg-[#01294D]" : "bg-[#0a1628]"
              }`}
          >
            {sending ? (
              <ActivityIndicator size="small" color="#5eb3f8" />
            ) : (
              <Text className="text-[#5eb3f8] text-lg">➤</Text>
            )}
          </TouchableOpacity>
        </View>
      </View>

      {/* Attachment Panel */}
      {showAttachPanel ? (
        <View className="bg-[#050C19] border-t border-white/10 px-6 pt-5 pb-8">
          <View className="flex-row justify-around">
            <TouchableOpacity
              className="items-center"
              activeOpacity={0.7}
              onPress={() => {
                setShowAttachPanel(false);
                handlePickPhotos();
              }}
            >
              <View className="w-14 h-14 rounded-2xl bg-[#0a1628] border border-[#5eb3f8]/30 items-center justify-center mb-2">
                <Text className="text-2xl">🖼</Text>
              </View>
              <Text className="text-slate-300 text-xs">Photos</Text>
            </TouchableOpacity>
            <TouchableOpacity
              className="items-center"
              activeOpacity={0.7}
              onPress={() => {
                setShowAttachPanel(false);
                handlePickFiles();
              }}
            >
              <View className="w-14 h-14 rounded-2xl bg-[#0a1628] border border-[#5eb3f8]/30 items-center justify-center mb-2">
                <Text className="text-2xl">📄</Text>
              </View>
              <Text className="text-slate-300 text-xs">Files</Text>
            </TouchableOpacity>
            <TouchableOpacity
              className="items-center"
              activeOpacity={0.7}
              onPress={() => {
                setShowAttachPanel(false);
                openPollComposer();
              }}
            >
              <View className="w-14 h-14 rounded-2xl bg-[#0a1628] border border-[#5eb3f8]/30 items-center justify-center mb-2">
                <Text className="text-2xl">📊</Text>
              </View>
              <Text className="text-slate-300 text-xs">Poll</Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : null}

      {/* Poll Modal */}
      <Modal
        visible={pollModalVisible}
        transparent={true}
        animationType="fade"
        onRequestClose={closePollComposer}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          className="flex-1"
        >
          <TouchableOpacity
            activeOpacity={1}
            onPress={closePollComposer}
            className="flex-1 bg-black/70 justify-center items-center px-6"
          >
            <TouchableOpacity
              activeOpacity={1}
              onPress={() => { }}
              className="w-full bg-[#050C19] border border-white/10 rounded-2xl p-5"
            >
              <Text className="text-white text-lg font-bold mb-2">Create Poll</Text>
              <Text className="text-slate-400 text-sm mb-4">
                Ask a question and add at least two options.
              </Text>

              <Text className="text-slate-300 text-xs font-semibold mb-2">Question</Text>
              <TextInput
                value={pollDraftQuestion}
                onChangeText={setPollDraftQuestion}
                placeholder="e.g., Where should we meet?"
                placeholderTextColor="#64748b"
                maxLength={280}
                className="bg-[#0a1628] border border-white/10 rounded-xl px-4 py-3 text-white mb-4"
              />

              <Text className="text-slate-300 text-xs font-semibold mb-2">Options</Text>
              <View className="gap-2 mb-3">
                {pollDraftOptions.map((value, idx) => (
                  <View key={`poll_option_${idx}`} className="flex-row items-center gap-2">
                    <TextInput
                      value={value}
                      onChangeText={(nextValue) => {
                        setPollDraftOptions((prev) => {
                          const next = [...prev];
                          next[idx] = nextValue;
                          return next;
                        });
                      }}
	                      placeholder={`Option ${idx + 1}`}
	                      placeholderTextColor="#64748b"
	                      maxLength={240}
	                      className="flex-1 bg-[#0a1628] border border-white/10 rounded-xl px-4 py-3 text-white"
	                    />
	                    {pollDraftOptions.length > 2 ? (
	                      <TouchableOpacity
	                        onPress={() => {
	                          setPollDraftOptions((prev) => prev.filter((_, i) => i !== idx));
	                        }}
	                        disabled={pollCreating}
	                        accessibilityRole="button"
	                        accessibilityLabel="Remove option"
	                        className="px-3 py-3 bg-red-500/10 border border-red-500/20 rounded-xl"
	                      >
	                        <Text className="text-red-200 text-base font-semibold">×</Text>
	                      </TouchableOpacity>
	                    ) : null}
                  </View>
                ))}
              </View>

              <TouchableOpacity
                onPress={() =>
                  setPollDraftOptions((prev) => (prev.length >= 6 ? prev : [...prev, ""]))
                }
                disabled={pollCreating || pollDraftOptions.length >= 6}
                className={`self-start px-3 py-2 rounded-xl border ${
                  pollDraftOptions.length >= 6 ? "border-white/5 bg-white/5" : "border-white/10 bg-white/10"
                }`}
              >
                <Text className="text-slate-200 text-xs font-semibold">Add option</Text>
              </TouchableOpacity>

	              <TouchableOpacity
	                activeOpacity={0.85}
	                disabled={pollCreating}
	                onPress={() => setPollSettingsExpanded((prev) => !prev)}
	                className="mt-5 flex-row items-center justify-between bg-white/5 border border-white/10 rounded-xl px-4 py-3"
	              >
	                <Text className="text-slate-200 text-sm font-semibold">Settings</Text>
	                <Text className="text-[#5eb3f8] text-sm font-semibold">{pollSettingsExpanded ? "Hide" : "Show"}</Text>
	              </TouchableOpacity>

              {pollSettingsExpanded ? (
                <View className="mt-3 gap-3">
                  <View className="bg-[#0a1628] border border-white/10 rounded-xl px-4 py-3">
                    <View className="flex-row items-center justify-between">
                      <Text className="text-slate-200 text-sm font-medium">Allow unvote</Text>
		                      <Switch
		                        value={pollDraftAllowUnvote}
		                        onValueChange={setPollDraftAllowUnvote}
		                        disabled={pollCreating}
		                      />
                    </View>
                  </View>

                  <View className="bg-[#0a1628] border border-white/10 rounded-xl px-4 py-3">
                    <View className="flex-row items-center justify-between">
                      <Text className="text-slate-200 text-sm font-medium">Results visibility</Text>
                      <TouchableOpacity
                        activeOpacity={0.85}
                        disabled={pollCreating}
                        onPress={() => setPollResultsVisibilityDropdownOpen((prev) => !prev)}
                        className="flex-row items-center justify-between bg-black/10 border border-white/10 rounded-xl px-3 py-2"
                        style={{ minWidth: 150 }}
                      >
                        <Text className="text-slate-200 text-sm">
                          {pollDraftResultsVisibility === "always"
                            ? "Always"
                            : pollDraftResultsVisibility === "after_close"
                              ? "After close"
                              : "After vote"}
                        </Text>
                        <Text className="text-slate-400 text-sm">{pollResultsVisibilityDropdownOpen ? "▴" : "▾"}</Text>
                      </TouchableOpacity>
                    </View>

                    {pollResultsVisibilityDropdownOpen ? (
                      <View className="mt-2 bg-black/10 border border-white/10 rounded-xl overflow-hidden">
                        {([
                          { key: "after_vote", label: "After vote" },
                          { key: "always", label: "Always" },
                          { key: "after_close", label: "After close" },
                        ] as { key: ChatPollResultsVisibility; label: string }[]).map((entry, idx) => {
                          const active = pollDraftResultsVisibility === entry.key;
                          return (
                            <TouchableOpacity
                              key={`poll_visibility_inline_${entry.key}`}
                              activeOpacity={0.85}
                              disabled={pollCreating}
		                              onPress={() => {
		                                suppressClosePollPickerOpenUntilRef.current = Date.now() + 600;
		                                setPollDraftResultsVisibility(entry.key);
		                                setPollResultsVisibilityDropdownOpen(false);
		                              }}
		                              className={`px-3 py-3 ${idx === 0 ? "" : "border-t border-white/10"} ${
		                                active ? "bg-[#01294D]/60" : ""
		                              }`}
                            >
                              <Text className={`${active ? "text-[#5eb3f8]" : "text-slate-200"} text-sm font-semibold`}>
                                {entry.label}
                              </Text>
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                    ) : null}
                  </View>

	                  <View className="bg-[#0a1628] border border-white/10 rounded-xl px-4 py-3">
	                    <View className="flex-row items-center justify-between">
	                      <View className="flex-row items-center">
	                        <Text className="text-slate-200 text-sm font-medium">Close poll</Text>
	                        {pollCloseTimeRequired ? (
	                          <Text className="text-red-300 text-sm font-medium ml-1">*</Text>
	                        ) : null}
	                      </View>
	                      <View className="flex-row items-center gap-2">
	                        {!pollDraftClosesAt ? (
	                          <Text className="text-slate-400 text-xs">No close time set</Text>
	                        ) : null}
		                        <TouchableOpacity
		                          activeOpacity={0.85}
		                          disabled={pollCreating || pollResultsVisibilityDropdownOpen}
		                          onPress={() => {
		                            const suppressUntil = suppressClosePollPickerOpenUntilRef.current;
		                            if (suppressUntil && suppressUntil > Date.now()) return;

		                            setPollResultsVisibilityDropdownOpen(false);
		                            setPollClosePickerModalVisible(true);
		                          }}
		                          className="bg-black/10 border border-white/10 rounded-xl px-3 py-2"
		                        >
                          <Text className="text-slate-200 text-sm font-semibold">
                            {pollDraftClosesAt ? "Change" : "Set"}
                          </Text>
                        </TouchableOpacity>

                        {pollDraftClosesAt ? (
                          <TouchableOpacity
                            activeOpacity={0.85}
                            disabled={pollCreating}
                            onPress={() => {
                              setPollDraftClosesAt(null);
                              if (pollDraftResultsVisibility === "after_close") {
                                setPollDraftResultsVisibility("after_vote");
                              }
                            }}
                            className="px-3 py-2 bg-red-500/10 border border-red-500/20 rounded-xl"
                          >
                            <Text className="text-red-200 text-xs font-semibold">Clear</Text>
                          </TouchableOpacity>
                        ) : null}
	                      </View>
	                    </View>

		                    {pollDraftClosesAt ? (
		                      <Text className="text-slate-400 text-xs mt-2" numberOfLines={1}>
		                        {(() => {
		                          const closes = new Date(pollDraftClosesAt);
		                          const date = formatPollCloseDate(closes);
		                          const time = closes.toLocaleTimeString([], {
		                            hour: "2-digit",
		                            minute: "2-digit",
		                            hour12: false,
		                          });
		                          return `Closes on ${date} at ${time}`;
		                        })()}
		                      </Text>
		                    ) : null}
	                  </View>
                </View>
              ) : null}

              <View className="flex-row gap-3 mt-5">
                <TouchableOpacity
                  onPress={closePollComposer}
                  disabled={pollCreating}
                  className="flex-1 py-3 bg-white/10 rounded-xl items-center"
                >
                  <Text className="text-slate-300 font-medium">Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => void submitPoll()}
                  disabled={pollCreateDisabled}
                  className={`flex-1 py-3 rounded-xl items-center ${
                    pollCreateDisabled ? "bg-[#01294D]/60" : "bg-[#01294D]"
                  }`}
                >
                  {pollCreating ? (
                    <ActivityIndicator size="small" color="#5eb3f8" />
                  ) : (
                    <Text className="text-[#5eb3f8] font-semibold">Create</Text>
                  )}
                </TouchableOpacity>
              </View>
            </TouchableOpacity>
          </TouchableOpacity>
        </KeyboardAvoidingView>
      </Modal>

      <ChatPollCloseDateTimePickerModal
        visible={pollClosePickerModalVisible}
        initialValue={pollDraftClosesAt}
        onCancel={() => setPollClosePickerModalVisible(false)}
        onSave={(nextIso) => {
          setPollClosePickerModalVisible(false);
          setPollDraftClosesAt(nextIso);

          if (!nextIso && pollDraftResultsVisibility === "after_close") {
            setPollDraftResultsVisibility("after_vote");
          }
        }}
      />

      {/* Report Modal */}
      <Modal
        visible={reportModalVisible}
        transparent={true}
        animationType="fade"
        onRequestClose={() => setReportModalVisible(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          className="flex-1"
        >
          <TouchableOpacity
            activeOpacity={1}
            onPress={() => setReportModalVisible(false)}
            className="flex-1 bg-black/70 justify-center items-center px-6"
          >
            <TouchableOpacity
              activeOpacity={1}
              onPress={() => { }} // Prevent close when tapping modal content
              className="w-full bg-[#050C19] border border-white/10 rounded-2xl p-5"
            >
              {/* Modal Header */}
              <Text className="text-white text-lg font-bold mb-2">
                Report Message
              </Text>
              <Text className="text-slate-400 text-sm mb-4">
                Please describe why this message is inappropriate or harmful.
              </Text>

              {/* Reason Input */}
              <TextInput
                value={reportReason}
                onChangeText={setReportReason}
                placeholder="e.g., 'Harmful content', 'False information', 'Harassment'..."
                placeholderTextColor="#64748b"
                multiline
                numberOfLines={4}
                maxLength={500}
                textAlignVertical="top"
                className="bg-[#0a1628] border border-white/10 rounded-xl px-4 py-3 text-white min-h-[100px] mb-4"
              />

              {/* Buttons */}
              <View className="flex-row gap-3">
                <TouchableOpacity
                  onPress={() => setReportModalVisible(false)}
                  disabled={reportSubmitting}
                  className="flex-1 py-3 bg-white/10 rounded-xl items-center"
                >
                  <Text className="text-slate-300 font-medium">Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={submitReport}
                  disabled={reportSubmitting || !reportReason.trim()}
                  className={`flex-1 py-3 rounded-xl items-center ${reportReason.trim() && !reportSubmitting
                    ? "bg-red-600"
                    : "bg-red-600/50"
                    }`}
                >
                  {reportSubmitting ? (
                    <ActivityIndicator size="small" color="#fff" />
                  ) : (
                    <Text className="text-white font-medium">Submit Report</Text>
                  )}
                </TouchableOpacity>
              </View>
            </TouchableOpacity>
          </TouchableOpacity>
        </KeyboardAvoidingView>
      </Modal>

      {/* Full-screen Image Viewer Modal */}
      <Modal
        visible={imageViewerVisible}
        transparent={true}
        animationType="fade"
        onRequestClose={() => setImageViewerVisible(false)}
        statusBarTranslucent
      >
        <View className="flex-1 bg-black">
          <StatusBar barStyle="light-content" backgroundColor="black" />
          
          {/* Header with close button and counter */}
          <View className="absolute top-0 left-0 right-0 z-10 flex-row items-center justify-between px-4 pt-12 pb-4">
            <TouchableOpacity
              onPress={() => setImageViewerVisible(false)}
              className="w-10 h-10 rounded-full bg-black/50 items-center justify-center"
            >
              <Text className="text-white text-2xl">×</Text>
            </TouchableOpacity>
            <View className="bg-black/50 px-3 py-1 rounded-full">
              <Text className="text-white text-sm">
                {imageViewerIndex + 1} / {allImages.length}
              </Text>
            </View>
            <View className="w-10" />
          </View>

          {/* Swipeable Image List */}
          <FlatList
            ref={imageViewerRef}
            data={allImages}
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            initialScrollIndex={imageViewerIndex}
            getItemLayout={(_, index) => ({
              length: Dimensions.get('window').width,
              offset: Dimensions.get('window').width * index,
              index,
            })}
            onMomentumScrollEnd={(e) => {
              const newIndex = Math.round(
                e.nativeEvent.contentOffset.x / Dimensions.get('window').width
              );
              setImageViewerIndex(newIndex);
            }}
            keyExtractor={(item, index) => `${item.messageId}-${index}`}
            renderItem={({ item }) => (
              <View
                style={{
                  width: Dimensions.get('window').width,
                  height: Dimensions.get('window').height,
                  justifyContent: 'center',
                  alignItems: 'center',
                }}
              >
                <Image
                  source={{ uri: item.uri }}
                  style={{
                    width: Dimensions.get('window').width,
                    height: Dimensions.get('window').height * 0.8,
                  }}
                  resizeMode="contain"
                />
              </View>
            )}
          />

          {/* Tap anywhere to close (behind images) */}
          <Pressable
            onPress={() => setImageViewerVisible(false)}
            style={{
              position: 'absolute',
              top: 0,
              left: 0,
              right: 0,
              bottom: 0,
              zIndex: -1,
            }}
          />
        </View>
      </Modal>
    </Animated.View>
  );
}

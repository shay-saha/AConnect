"use client";

import { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { account, databases, functions, storage } from "@/lib/appwrite";
import { Query, ID, Permission, Role } from "appwrite";
import MediaGrid from "@/components/MediaGrid";
import { notify, getErrorMessage } from "@/lib/notify";
import { cleanupPostArtifacts } from "@/lib/postCleanup.mjs";
import { cleanupPollArtifacts } from "@/lib/pollCleanup.mjs";
import {
  POLL_OPTION_LENGTH_ERROR_MESSAGE,
  POLL_OPTION_MAX_LENGTH,
  validatePostDraft,
} from "@/lib/pollDraft.mjs";

const DATABASE_ID = process.env.NEXT_PUBLIC_APPWRITE_DATABASE_ID || "alumniconnect_db";
const COMMUNITIES_COLLECTION_ID = process.env.NEXT_PUBLIC_COMMUNITIES_COLLECTION_ID || "communities";
const POSTS_COLLECTION_ID = process.env.NEXT_PUBLIC_POSTS_COLLECTION_ID || "posts";
const POLLS_COLLECTION_ID = process.env.NEXT_PUBLIC_POLLS_COLLECTION_ID || "polls";
const POLL_VOTES_COLLECTION_ID =
  process.env.NEXT_PUBLIC_POLL_VOTES_COLLECTION_ID ||
  process.env.NEXT_PUBLIC_VOTES_COLLECTION_ID ||
  "poll_votes";
const REPORTS_COLLECTION_ID = process.env.NEXT_PUBLIC_REPORTS_COLLECTION_ID || "reports";
const PROFILES_COLLECTION_ID = process.env.NEXT_PUBLIC_PROFILES_COLLECTION_ID || "profiles";
const MEMBERSHIPS_COLLECTION_ID = process.env.NEXT_PUBLIC_MEMBERSHIPS_COLLECTION_ID || "memberships";
const ONBOARDING_FLOWS_COLLECTION_ID = process.env.NEXT_PUBLIC_ONBOARDING_FLOWS_COLLECTION_ID || "onboarding_flows";
const SHUFFLE_GROUPS_COLLECTION_ID = process.env.NEXT_PUBLIC_SHUFFLE_GROUPS_COLLECTION_ID || "shuffle_groups";
const STORAGE_BUCKET_ID = process.env.NEXT_PUBLIC_STORAGE_BUCKET_ID || "media";
const SHUFFLE_FUNCTION_ID = process.env.NEXT_PUBLIC_SHUFFLE_FUNCTION_ID;

const CONTENT_CHAR_LIMIT = 280;

const FILE_SIZE_LIMITS = {
  video: 200,
  image: 100,
  audio: 100,
  file: 100,
};

const FILE_SIZE_LIMITS_BYTES = {
  video: FILE_SIZE_LIMITS.video * 1024 * 1024,
  image: FILE_SIZE_LIMITS.image * 1024 * 1024,
  audio: FILE_SIZE_LIMITS.audio * 1024 * 1024,
  file: FILE_SIZE_LIMITS.file * 1024 * 1024,
};

const IMAGE_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.gif', '.webp', '.svg', '.bmp', '.ico', '.tiff', '.tif', '.heic', '.heif', '.avif'];
const VIDEO_EXTENSIONS = ['.mp4', '.webm', '.mov', '.avi', '.mkv', '.m4v', '.wmv', '.flv', '.3gp'];
const AUDIO_EXTENSIONS = ['.mp3', '.flac', '.ogg', '.wav', '.aac', '.m4a', '.wma', '.aiff', '.opus'];
const POLL_RESULTS_VISIBILITY_OPTIONS = [
  { value: "after_vote", label: "After vote" },
  { value: "always", label: "Always" },
  { value: "after_close", label: "After close" },
];

/**
 * Detect whether a filename should be treated as a video upload.
 */
function isVideoFile(filename) {
  if (!filename) return false;
  const lowerName = filename.toLowerCase();
  return VIDEO_EXTENSIONS.some(ext => lowerName.endsWith(ext));
}

/**
 * Detect whether a filename should be treated as an image upload.
 */
function isImageFile(filename) {
  if (!filename) return false;
  const lowerName = filename.toLowerCase();
  return IMAGE_EXTENSIONS.some(ext => lowerName.endsWith(ext));
}

/**
 * Detect whether a filename should be treated as an audio upload.
 */
function isAudioFile(filename) {
  if (!filename) return false;
  const lowerName = filename.toLowerCase();
  return AUDIO_EXTENSIONS.some(ext => lowerName.endsWith(ext));
}

/**
 * Resolve a filename into the upload category used for file-size limits.
 */
function getFileType(filename) {
  if (isVideoFile(filename)) return 'video';
  if (isImageFile(filename)) return 'image';
  if (isAudioFile(filename)) return 'audio';
  return 'file';
}

/**
 * Format a byte count into a readable size string.
 */
function formatFileSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Validate uploaded files against category-specific size limits.
 */
function validateFileSizes(files) {
  const errors = [];
  for (const file of files) {
    const fileType = getFileType(file.name);
    const limit = FILE_SIZE_LIMITS_BYTES[fileType];
    const limitMB = FILE_SIZE_LIMITS[fileType];
    
    if (file.size > limit) {
      errors.push(`"${file.name}" (${formatFileSize(file.size)}) exceeds ${limitMB}MB limit for ${fileType} files`);
    }
  }
  return errors;
}

/**
 * Generate a short invite code for newly created communities.
 */
function generateInviteCode(length = 6) {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
  let code = "";
  for (let i = 0; i < length; i++) {
    code += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return code;
}

/**
 * Parse the optional poll close date/time into an ISO string.
 */
function parsePollCloseDateTime(value) {
  const normalized = typeof value === "string" ? value.trim() : "";
  if (!normalized) {
    return { value: null, error: null };
  }

  const closeDate = new Date(normalized);
  const closeTime = closeDate.getTime();
  if (!Number.isFinite(closeTime)) {
    return { value: null, error: "Invalid poll close date/time." };
  }

  return { value: closeDate.toISOString(), error: null };
}

/**
 * Render a post preview card with expandable content and media attachments.
 */
function PostCard({ post, onDelete }) {
  const [expanded, setExpanded] = useState(false);
  const [failedImages, setFailedImages] = useState(new Set());

  const shouldTruncate = post.content && post.content.length > CONTENT_CHAR_LIMIT;
  const displayContent = shouldTruncate && !expanded
    ? post.content.slice(0, CONTENT_CHAR_LIMIT) + "..."
    : post.content;

  const handleImageError = (url) => {
    setFailedImages((prev) => new Set([...prev, url]));
  };

  const isImageUrl = (url) => {
    const imageExtensions = ['.jpg', '.jpeg', '.png', '.gif', '.webp', '.svg', '.bmp'];
    const lowerUrl = url.toLowerCase();
    return imageExtensions.some(ext => lowerUrl.includes(ext)) ||
      url.includes('/storage/') ||
      url.includes('getFileView');
  };

  return (
    <div className="bg-[#0a1628] border border-white/5 rounded-xl p-4 hover:border-white/10 transition-colors relative group">
      {onDelete && (
        <button
          onClick={() => onDelete(post)}
          className="absolute top-4 right-4 p-2 bg-red-500/10 hover:bg-red-500/20 text-red-400 rounded-lg opacity-0 group-hover:opacity-100 transition-all z-10"
          title="Delete Post"
        >
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
          </svg>
        </button>
      )}

      <div className="flex items-center gap-2 mb-3">
        <span className="text-xs font-medium px-2.5 py-1 rounded-full bg-[#01294D] text-[#5eb3f8]">
          {post.type}
        </span>
        <span className="text-xs text-slate-500">
          {new Date(post.$createdAt).toLocaleDateString("en-US", {
            month: "short",
            day: "numeric",
            year: "numeric",
            hour: "2-digit",
            minute: "2-digit",
            hour12: false,
          })}
        </span>
      </div>

      <h3 className="text-white font-semibold text-lg mb-2">{post.title}</h3>

      <div className="text-slate-300 text-sm leading-relaxed whitespace-pre-wrap">
        {displayContent}
        {shouldTruncate && (
          <button
            onClick={() => setExpanded(!expanded)}
            className="ml-1 text-[#5eb3f8] hover:text-[#7ec4fa] font-medium transition-colors"
          >
            {expanded ? "Show less" : "Show more"}
          </button>
        )}
      </div>

      {post.mediaUrls && post.mediaUrls.length > 0 && (
        <div className="mt-4">
          <MediaGrid mediaUrls={post.mediaUrls} />
        </div>
      )}
    </div>
  );
}

/**
 * Render the admin dashboard home page and manage community setup,
 * post creation, reporting, and dashboard summary data.
 */
export default function AdminHome() {
  const [currentUser, setCurrentUser] = useState(null);

  const [community, setCommunity] = useState(null);
  const [communityLoading, setCommunityLoading] = useState(true);
  const [showCreateCommunity, setShowCreateCommunity] = useState(false);

  const [communityName, setCommunityName] = useState("");
  const [bannerUrl, setBannerUrl] = useState("");
  const [creatingCommunity, setCreatingCommunity] = useState(false);

  const [postTitle, setPostTitle] = useState("");
  const [postContent, setPostContent] = useState("");
  const [isPollMode, setIsPollMode] = useState(false);
  const [pollOptions, setPollOptions] = useState(["", ""]);
  const [pollAllowUnvote, setPollAllowUnvote] = useState(true);
  const [pollResultsVisibility, setPollResultsVisibility] = useState("after_vote");
  const [pollClosesAt, setPollClosesAt] = useState("");
  const [postMediaFiles, setPostMediaFiles] = useState([]);
  const [creatingPost, setCreatingPost] = useState(false);
  const fileInputRef = useRef(null);

  const [recentPosts, setRecentPosts] = useState([]);
  const [postsLoading, setPostsLoading] = useState(false);
  const [recentReports, setRecentReports] = useState([]);
  const [reportsLoading, setReportsLoading] = useState(false);

  const [seedingFlow, setSeedingFlow] = useState(false);

  useEffect(() => {
    /**
     * Load the current admin, ensure the admin profile exists, and
     * fetch the community managed by this admin.
     */
    async function init() {
      try {
        const user = await account.get();
        setCurrentUser(user);

        try {
          await databases.getDocument(DATABASE_ID, PROFILES_COLLECTION_ID, user.$id);
        } catch (profileError) {
          if (profileError?.code === 404 || profileError?.message?.includes("not found")) {
            console.log("Admin profile not found, creating self-healing profile...");
            await databases.createDocument(
              DATABASE_ID,
              PROFILES_COLLECTION_ID,
              user.$id,
              {
                displayName: user.name || "Administrator",
                bio: "Community Administrator",
                avatarUrl: null,
                status: "online",
              }
            );
          }
        }

        const response = await databases.listDocuments(
          DATABASE_ID,
          COMMUNITIES_COLLECTION_ID,
          [Query.equal("adminUserId", user.$id)]
        );

        if (response.documents.length > 0) {
          setCommunity(response.documents[0]);
          setShowCreateCommunity(false);
        } else {
          setShowCreateCommunity(true);
        }
      } catch (err) {
        console.error("Failed to initialize:", err);
        notify.error("Failed to load dashboard data.");
      } finally {
        setCommunityLoading(false);
      }
    }
    init();
  }, []);

  useEffect(() => {
    /**
     * Load the latest posts for the current community.
     */
    async function fetchPosts() {
      if (!community) return;

      setPostsLoading(true);
      try {
        const response = await databases.listDocuments(
          DATABASE_ID,
          POSTS_COLLECTION_ID,
          [
            Query.equal("communityId", community.$id),
            Query.orderDesc("$createdAt"),
            Query.limit(10)
          ]
        );
        setRecentPosts(response.documents);
      } catch (err) {
        console.error("Failed to fetch posts:", err);
      } finally {
        setPostsLoading(false);
      }
    }
    fetchPosts();
  }, [community]);

  useEffect(() => {
    /**
     * Load the latest pending reports for the current community.
     */
    async function fetchReports() {
      if (!community) return;

      setReportsLoading(true);
      try {
        const response = await databases.listDocuments(
          DATABASE_ID,
          REPORTS_COLLECTION_ID,
          [
            Query.equal("communityId", community.$id),
            Query.equal("status", "pending"),
            Query.orderDesc("$createdAt"),
            Query.limit(10),
          ]
        );
        setRecentReports(response.documents);
      } catch (err) {
        console.error("Failed to fetch reports:", err);
        setRecentReports([]);
      } finally {
        setReportsLoading(false);
      }
    }
    fetchReports();
  }, [community]);

  /**
   * Reset onboarding progress for every member in the current community.
   */
  const resetAllOnboarding = async () => {
    if (!community) {
      notify.warning("No community found", {
        description: "Create a community first.",
      });
      return;
    }

    const confirmed = window.confirm(
      "⚠️ WARNING: This will reset the onboarding status for ALL members.\n\n" +
      "Every user will be required to complete the onboarding questionnaire again when they open the app.\n\n" +
      "This action cannot be undone. Are you sure you want to continue?"
    );

    if (!confirmed) {
      return;
    }

    setSeedingFlow(true);

    try {
      const membershipsResponse = await databases.listDocuments(
        DATABASE_ID,
        MEMBERSHIPS_COLLECTION_ID,
        [Query.equal("communityId", community.$id), Query.limit(1000)]
      );

      const memberships = membershipsResponse.documents;

      if (memberships.length === 0) {
        notify.warning("No members found in this community.");
        return;
      }

      let resetCount = 0;
      let failedCount = 0;

      await Promise.all(
        memberships.map(async (membership) => {
          try {
            await databases.updateDocument(
              DATABASE_ID,
              PROFILES_COLLECTION_ID,
              membership.userId,
              {
                onboardingStatus: "not_answered",
                memberType: null,
                tags: [],
              }
            );
            resetCount++;
          } catch (err) {
            console.error(`Failed to reset onboarding for user ${membership.userId}:`, err);
            failedCount++;
          }
        })
      );

      if (failedCount > 0) {
        notify.warning("Onboarding reset completed with partial failures", {
          description: `Reset ${resetCount} members, ${failedCount} failed (profiles may be missing).`,
        });
      } else {
        notify.success("Onboarding reset complete", {
          description: `Reset onboarding for ${resetCount} members.`,
        });
      }
    } catch (err) {
      console.error("Failed to reset onboarding:", err);
      notify.error("Failed to reset onboarding status", {
        description: getErrorMessage(err),
      });
    } finally {
      setSeedingFlow(false);
    }
  };

  /**
   * Delete a post, its media, and its related artifacts, then update the UI.
   */
  const handleDeletePost = async (post) => {
    if (!confirm("Are you sure you want to delete this post? This action cannot be undone.")) {
      return;
    }

    const deletePromise = (async () => {
      if (post.mediaUrls && post.mediaUrls.length > 0) {
        await Promise.all(post.mediaUrls.map(async (item) => {
          try {
            if (!item.includes('/') && !item.includes('http')) {
              await storage.deleteFile(STORAGE_BUCKET_ID, item);
            } else {
              const match = item.match(/files\/([^\/]+)\//);
              if (match && match[1]) {
                await storage.deleteFile(STORAGE_BUCKET_ID, match[1]);
              }
            }
          } catch (err) {
            console.error("Failed to delete file:", item, err);
          }
        }));
      }

      await cleanupPostArtifacts({
        functions,
        postId: post.$id,
      });

      if (post.type === "Poll") {
        await cleanupPollArtifacts({
          databases,
          databaseId: DATABASE_ID,
          pollsCollectionId: POLLS_COLLECTION_ID,
          pollVotesCollectionId: POLL_VOTES_COLLECTION_ID,
          postId: post.$id,
        });
      }

      await databases.deleteDocument(DATABASE_ID, POSTS_COLLECTION_ID, post.$id);

      setRecentPosts(prev => prev.filter(p => p.$id !== post.$id));
    })();

    notify.promise(deletePromise, {
      loading: "Deleting post...",
      success: "Post deleted successfully.",
      error: "Failed to delete post. Please try again.",
    });

    try {
      await deletePromise;
    } catch (err) {
      console.error("Failed to delete post:", err);
    }
  };

  /**
   * Create a new community owned by the current admin.
   */
  const handleCreateCommunity = async (e) => {
    e.preventDefault();
    if (!communityName.trim()) {
      notify.warning("Community name is required.");
      return;
    }

    setCreatingCommunity(true);
    const createCommunityPromise = (async () => {
      const inviteCode = generateInviteCode();
      const newCommunity = await databases.createDocument(
        DATABASE_ID,
        COMMUNITIES_COLLECTION_ID,
        ID.unique(),
        {
          adminUserId: currentUser.$id,
          name: communityName.trim(),
          bannerUrl: bannerUrl.trim() || null,
          inviteCode: inviteCode,
        }
      );
      setCommunity(newCommunity);
      setShowCreateCommunity(false);
      setCommunityName("");
      setBannerUrl("");
    })();

    notify.promise(createCommunityPromise, {
      loading: "Creating organization...",
      success: "Organization created.",
      error: (err) => `Failed to create community: ${getErrorMessage(err)}`,
    });

    try {
      await createCommunityPromise;
    } catch (err) {
      console.error("Failed to create community:", err);
    } finally {
      setCreatingCommunity(false);
    }
  };

  /**
   * Create either a regular post or a poll, including any media uploads.
   */
  const handleCreatePost = async (e) => {
    e.preventDefault();
    const validation = validatePostDraft({
      isPollMode,
      title: postTitle,
      content: postContent,
      pollOptions,
    });
    if (!validation.ok) {
      if (isPollMode && validation.error === POLL_OPTION_LENGTH_ERROR_MESSAGE) {
        notify.error(`Failed to create poll: ${POLL_OPTION_LENGTH_ERROR_MESSAGE}`);
      } else {
        notify.warning(validation.error);
      }
      return;
    }

    const normalizedTitle = validation.title;
    const normalizedContent = validation.content;
    const normalizedPollOptions = validation.pollOptions;
    const normalizedPollResultsVisibility = POLL_RESULTS_VISIBILITY_OPTIONS.some(
      (option) => option.value === pollResultsVisibility
    )
      ? pollResultsVisibility
      : "after_vote";
    let normalizedPollClosesAt = null;

    if (isPollMode) {
      const parsedPollCloseDateTime = parsePollCloseDateTime(pollClosesAt);
      if (parsedPollCloseDateTime.error) {
        notify.warning(parsedPollCloseDateTime.error);
        return;
      }

      normalizedPollClosesAt = parsedPollCloseDateTime.value;

      if (normalizedPollClosesAt) {
        const closeTime = new Date(normalizedPollClosesAt).getTime();
        if (!Number.isFinite(closeTime) || closeTime <= Date.now()) {
          notify.warning("Poll close date/time must be in the future.");
          return;
        }
      }

      if (normalizedPollResultsVisibility === "after_close" && !normalizedPollClosesAt) {
        notify.warning("Close date/time is required when results visibility is set to 'After close'.");
        return;
      }
    }

    const hasVideo = postMediaFiles.some((file) => isVideoFile(file.name));
    const hasAudio = postMediaFiles.some((file) => isAudioFile(file.name));
    const postType = hasVideo ? "Video" : hasAudio ? "Audio" : "Article";

    if (!isPollMode && postMediaFiles.length > 0) {
      const sizeErrors = validateFileSizes(postMediaFiles);
      if (sizeErrors.length > 0) {
        notify.warning("File size limit exceeded", {
          description: sizeErrors.join(" | "),
        });
        return;
      }
    }

    setCreatingPost(true);
    const createPostPromise = (async () => {
      if (isPollMode) {
        const pollPost = await databases.createDocument(
          DATABASE_ID,
          POSTS_COLLECTION_ID,
          ID.unique(),
          {
            communityId: community.$id,
            authorId: currentUser.$id,
            type: "Poll",
            title: normalizedTitle,
            content: "",
            mediaUrls: [],
            likeCount: 0,
            commentCount: 0,
            shareCount: 0,
          }
        );

        try {
          await databases.createDocument(
            DATABASE_ID,
            POLLS_COLLECTION_ID,
            pollPost.$id,
            {
              communityId: community.$id,
              authorId: currentUser.$id,
              title: normalizedTitle,
              options: normalizedPollOptions,
              voteCounts: normalizedPollOptions.map(() => 0),
              totalVotes: 0,
              resultsVisibility: normalizedPollResultsVisibility,
              allowUnvote: pollAllowUnvote,
              closesAt: normalizedPollClosesAt,
            }
          );
        } catch (pollErr) {
          try {
            await databases.deleteDocument(DATABASE_ID, POSTS_COLLECTION_ID, pollPost.$id);
          } catch (rollbackErr) {
            console.error("Failed to rollback post after poll creation error:", rollbackErr);
          }
          throw pollErr;
        }

        return pollPost;
      }

      let mediaUrls = [];

      if (postMediaFiles.length > 0) {
        const uploadPromises = postMediaFiles.map(async (file) => {
          const permissions = [
            Permission.read(Role.any()),
            Permission.update(Role.user(currentUser.$id)),
            Permission.delete(Role.user(currentUser.$id)),
          ];

          const uploadedFile = await storage.createFile(
            STORAGE_BUCKET_ID,
            ID.unique(),
            file,
            permissions
          );

          return uploadedFile.$id;
        });

        mediaUrls = await Promise.all(uploadPromises);
      }

      return databases.createDocument(
        DATABASE_ID,
        POSTS_COLLECTION_ID,
        ID.unique(),
        {
          communityId: community.$id,
          authorId: currentUser.$id,
          type: postType,
          title: normalizedTitle,
          content: normalizedContent,
          mediaUrls: mediaUrls,
          likeCount: 0,
          commentCount: 0,
          shareCount: 0,
        }
      );
    })();

    notify.promise(createPostPromise, {
      loading: isPollMode ? "Publishing poll..." : "Publishing post...",
      success: isPollMode ? "Poll created successfully!" : "Post created successfully!",
      error: (err) => {
        const errorMessage = getErrorMessage(err, isPollMode ? "Failed to create poll." : "Failed to create post.");
        const lowered = errorMessage.toLowerCase();
        if (lowered.includes("file size") || lowered.includes("size not allowed")) {
          return `Upload failed: ${errorMessage} Appwrite storage bucket may have a file size limit configured.`;
        }
        if (
          isPollMode &&
          lowered.includes("options") &&
          lowered.includes("240") &&
          (lowered.includes("no longer than") || lowered.includes("invalid document structure"))
        ) {
          return `Failed to create poll: ${POLL_OPTION_LENGTH_ERROR_MESSAGE}`;
        }
        return isPollMode ? `Failed to create poll: ${errorMessage}` : `Failed to create post: ${errorMessage}`;
      },
    });

    try {
      const newPost = await createPostPromise;

      setPostTitle("");
      setPostContent("");
      setIsPollMode(false);
      setPollOptions(["", ""]);
      setPollAllowUnvote(true);
      setPollResultsVisibility("after_vote");
      setPollClosesAt("");
      setPostMediaFiles([]);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }

      setRecentPosts((prev) => [newPost, ...prev.slice(0, 9)]);
    } catch (err) {
      console.error("Failed to create post:", err);
    } finally {
      setCreatingPost(false);
    }
  };

  if (communityLoading) {
    return (
      <main className="min-h-screen bg-[#0f172a] text-slate-200 flex items-center justify-center px-6 py-16">
        <div className="text-center space-y-2">
          <p className="text-sm text-slate-400">Loading dashboard...</p>
        </div>
      </main>
    );
  }

  if (showCreateCommunity) {
    return (
      <main className="min-h-screen bg-black text-slate-200 flex items-center justify-center px-6 py-16">
        <div className="w-full max-w-lg bg-[#0f1d32] border border-white/5 rounded-2xl p-8 shadow-2xl">
          <h1 className="text-2xl font-bold text-white mb-2">Create Your Organization</h1>
          <p className="text-slate-400 text-sm mb-6">
            Set up your AlumniConnect community to get started.
          </p>

          <form onSubmit={handleCreateCommunity} className="space-y-4">
            <div>
              <label htmlFor="communityName" className="block text-sm font-medium text-slate-300 mb-1">
                Organization Name *
              </label>
              <input
                type="text"
                id="communityName"
                value={communityName}
                onChange={(e) => setCommunityName(e.target.value)}
                placeholder="e.g., Stanford Alumni 2024"
                className="w-full px-4 py-3 bg-[#1a2942] border border-white/5 rounded-lg text-white placeholder-slate-500 focus:outline-none focus:border-[#5eb3f8] transition-colors"
                required
              />
            </div>

            <div>
              <label htmlFor="bannerUrl" className="block text-sm font-medium text-slate-300 mb-1">
                Banner Image URL (optional)
              </label>
              <input
                type="url"
                id="bannerUrl"
                value={bannerUrl}
                onChange={(e) => setBannerUrl(e.target.value)}
                placeholder="https://example.com/banner.jpg"
                className="w-full px-4 py-3 bg-[#0f1d32] border border-white/5 rounded-lg text-white placeholder-slate-500 focus:outline-none focus:border-[#5eb3f8] transition-colors"
              />
            </div>

            <div className="flex items-center justify-end pt-4">
              <button
                type="submit"
                disabled={creatingCommunity}
                className="bg-[#5eb3f8] hover:bg-[#4da3e8] text-white px-6 py-2.5 rounded-lg text-sm font-semibold transition-all disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {creatingCommunity ? "Creating..." : "Create Organization"}
              </button>
            </div>
          </form>
        </div>
      </main>
    );
  }

  return (
    <div className="min-h-screen bg-[#0f172a]">
      <header className="bg-[#0d2442] border-b border-white/5 h-16 px-8 flex items-center justify-between">
        <h1 className="text-xl font-semibold text-white">Dashboard</h1>
      </header>

      <main className="px-8 py-6">
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mb-6">
          <MatchingAlgorithmCard community={community} />
          <NotificationsCard reports={recentReports} loading={reportsLoading} />
          <MembersStatsCard community={community} />
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2">
            <ComposePostCard
              postTitle={postTitle}
              setPostTitle={setPostTitle}
              postContent={postContent}
              setPostContent={setPostContent}
              isPollMode={isPollMode}
              setIsPollMode={setIsPollMode}
              pollOptions={pollOptions}
              setPollOptions={setPollOptions}
              pollAllowUnvote={pollAllowUnvote}
              setPollAllowUnvote={setPollAllowUnvote}
              pollResultsVisibility={pollResultsVisibility}
              setPollResultsVisibility={setPollResultsVisibility}
              pollClosesAt={pollClosesAt}
              setPollClosesAt={setPollClosesAt}
              postMediaFiles={postMediaFiles}
              setPostMediaFiles={setPostMediaFiles}
              fileInputRef={fileInputRef}
              creatingPost={creatingPost}
              onSubmit={handleCreatePost}
            />
          </div>

          <div className="lg:col-span-1">
            <RecentPostsCard
              posts={recentPosts}
              loading={postsLoading}
              onDelete={handleDeletePost}
            />
          </div>
        </div>
      </main>
    </div>
  );
}

/**
 * Show the current shuffle system status and recent match performance.
 */
function MatchingAlgorithmCard({ community }) {
  const [shuffleInfo, setShuffleInfo] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    /**
     * Load shuffle timing and match-rate data for the current community.
     */
    async function fetchShuffleInfo() {
      if (!community) return;
      try {
        const shuffleEnabled = community.shuffleEnabled || false;

        const groups = await databases.listDocuments(
          DATABASE_ID,
          SHUFFLE_GROUPS_COLLECTION_ID,
          [
            Query.equal("communityId", community.$id),
            Query.orderDesc("$createdAt"),
            Query.limit(1)
          ]
        );

        const lastShuffle = groups.documents[0]?.$createdAt;
        const lastRoundNumber = groups.documents[0]?.roundNumber || 0;
        const intervalDays = community.shuffleIntervalDays || 7;

        let daysUntilNext = intervalDays;
        if (lastShuffle) {
          const lastDate = new Date(lastShuffle);
          const nextDate = new Date(lastDate.getTime() + intervalDays * 24 * 60 * 60 * 1000);
          const now = new Date();
          daysUntilNext = Math.max(0, Math.ceil((nextDate - now) / (24 * 60 * 60 * 1000)));
        }

        let matchRate = 0;
        if (lastRoundNumber > 0) {
          const lastRoundGroups = await databases.listDocuments(
            DATABASE_ID,
            SHUFFLE_GROUPS_COLLECTION_ID,
            [
              Query.equal("communityId", community.$id),
              Query.equal("roundNumber", lastRoundNumber),
              Query.limit(100)
            ]
          );

          const memberships = await databases.listDocuments(
            DATABASE_ID,
            MEMBERSHIPS_COLLECTION_ID,
            [
              Query.equal("communityId", community.$id),
              Query.limit(1)
            ]
          );

          const totalMembers = memberships.total || 0;
          const matchedMembers = lastRoundGroups.documents.reduce(
            (acc, g) => acc + (g.members?.length || 0),
            0
          );

          matchRate = totalMembers > 0
            ? Math.round((matchedMembers / totalMembers) * 100)
            : 0;
        }

        setShuffleInfo({
          daysUntilNext,
          matchRate,
          isActive: shuffleEnabled,
          lastRound: lastRoundNumber
        });
      } catch (err) {
        console.error("Failed to fetch shuffle info:", err);
        setShuffleInfo({ daysUntilNext: 0, matchRate: 0, isActive: false, lastRound: 0 });
      } finally {
        setLoading(false);
      }
    }
    fetchShuffleInfo();
  }, [community]);

  const isActive = shuffleInfo?.isActive;

  return (
    <Link href="/admin/shuffle" className="block h-full">
      <div className="relative group h-full">
        <div
          className="absolute -inset-1 bg-linear-to-r from-[#01294D] via-[#00558F] to-[#01294D] rounded-2xl blur opacity-30 group-hover:opacity-50 transition duration-700"
          aria-hidden
        ></div>
        <div className="relative bg-slate-900 rounded-xl p-5 h-full text-white shadow-lg flex flex-col justify-between overflow-hidden hover:bg-slate-800 transition-colors border border-white/10">
          <div className="absolute top-4 right-4 text-slate-400/30 group-hover:text-slate-400/60 transition-colors text-3xl font-mono select-none pointer-events-none">
            &gt;_
          </div>

          <div>
            <div className="flex items-center gap-2 text-xs font-mono mb-2">
              <span className={`w-2 h-2 rounded-full ${isActive ? 'bg-emerald-400 animate-pulse' : 'bg-slate-500'}`}></span>
              <span className={`uppercase tracking-wider ${isActive ? 'text-emerald-400' : 'text-slate-500'}`}>
                {loading ? "LOADING..." : isActive ? "SYSTEM ACTIVE" : "SYSTEM INACTIVE"}
              </span>
            </div>
            <h3 className="text-lg font-semibold">Matching Algorithm</h3>
            <p className="text-slate-400 text-sm mt-1">
              {loading
                ? "Fetching status..."
                : isActive
                  ? `Next shuffle in ${shuffleInfo?.daysUntilNext || 0} days`
                  : "Auto-shuffle is disabled"
              }
            </p>
          </div>

          <div className="mt-4 pt-4 border-t border-slate-800">
            <div className="flex justify-between text-sm">
              <span className="text-slate-400">Match Rate</span>
              <span className="font-mono text-emerald-400">
                {loading ? "--%" : `${shuffleInfo?.matchRate || 0}%`}
              </span>
            </div>
            <div className="w-full bg-slate-800 h-1 mt-2 rounded-full overflow-hidden">
              <div
                className="bg-emerald-400 h-full rounded-full transition-all duration-500"
                style={{ width: loading ? "0%" : `${shuffleInfo?.matchRate || 0}%` }}
              />
            </div>
          </div>
        </div>
      </div>
    </Link>
  );
}

/**
 * Show the latest pending moderation reports for the admin team.
 */
function NotificationsCard({ reports, loading }) {
  const reportItems = Array.isArray(reports) ? reports : [];

  return (
    <div className="relative group h-full">
      <div className="absolute -inset-1 bg-linear-to-r from-[#01294D] via-[#00558F] to-[#01294D] rounded-2xl blur opacity-30 group-hover:opacity-50 transition duration-700" aria-hidden></div>
      <div className="relative bg-[#0f1d32] rounded-xl p-5 h-full flex flex-col border border-white/10">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-[#01294D] rounded-xl flex items-center justify-center">
              <svg className="w-5 h-5 text-[#5eb3f8]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
              </svg>
            </div>
            <div>
              <h3 className="text-white font-semibold">Messages</h3>
              <p className="text-slate-500 text-xs">Recent notifications</p>
            </div>
          </div>
          {reportItems.length > 0 && (
            <span className="px-2 py-1 bg-[#5eb3f8]/10 text-[#5eb3f8] text-xs font-medium rounded-full">
              {reportItems.length}
            </span>
          )}
        </div>

        <div className="flex-1 min-h-0 max-h-56 overflow-y-auto panel-scrollbar pr-1">
          {loading ? (
            <div className="flex items-center justify-center h-full">
              <p className="text-slate-400 text-sm">Loading reports...</p>
            </div>
          ) : reportItems.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-full text-center py-6">
              <div className="w-12 h-12 bg-slate-800/50 rounded-full flex items-center justify-center mb-3">
                <svg className="w-6 h-6 text-slate-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M20 13V6a2 2 0 00-2-2H6a2 2 0 00-2 2v7m16 0v5a2 2 0 01-2 2H6a2 2 0 01-2-2v-5m16 0h-2.586a1 1 0 00-.707.293l-2.414 2.414a1 1 0 01-.707.293h-3.172a1 1 0 01-.707-.293l-2.414-2.414A1 1 0 006.586 13H4" />
                </svg>
              </div>
              <p className="text-slate-400 text-sm">No pending reports</p>
              <p className="text-slate-500 text-xs mt-1">Resolved and dismissed reports are hidden</p>
            </div>
          ) : (
            <div className="space-y-2">
              {reportItems.map((report) => (
                <Link
                  key={report.$id}
                  href={`/admin/monitor?reportId=${encodeURIComponent(report.$id)}`}
                  className="block p-3 bg-slate-800/30 rounded-lg border border-white/5 transition-colors hover:bg-slate-800/50"
                >
                  <div className="flex items-start gap-2">
                    <span className="mt-0.5 inline-flex items-center rounded-md bg-red-500/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-red-300">
                      Report
                    </span>
                    <p className="text-sm text-white leading-relaxed wrap-break-word">
                      {report.reason || "No reason provided"}
                    </p>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * Show community member totals and a lightweight activity heatmap.
 */
function MembersStatsCard({ community }) {
  const [stats, setStats] = useState({ total: 0, newThisCycle: 0 });
  const [loading, setLoading] = useState(true);
  const [dots, setDots] = useState([]);

  useEffect(() => {
    /**
     * Generate a decorative heatmap-style dot pattern for the card background.
     */
    const generateDots = () => {
      const newDots = [];
      const rows = 8;
      const cols = 12;
      for (let row = 0; row < rows; row++) {
        for (let col = 0; col < cols; col++) {
          newDots.push({
            id: `${row}-${col}`,
            x: col * 14 + 4,
            y: row * 14 + 12,
            opacity: Math.random() * 0.8 + 0.2,
            shade: Math.random() > 0.5 ? '#10b981' : '#059669',
            size: Math.random() * 2 + 3,
          });
        }
      }
      return newDots;
    };
    setDots(generateDots());
  }, []);

  useEffect(() => {
    /**
     * Load total member counts and recent member growth for the community.
     */
    async function fetchStats() {
      if (!community) return;
      try {
        const memberships = await databases.listDocuments(
          DATABASE_ID,
          MEMBERSHIPS_COLLECTION_ID,
          [Query.equal("communityId", community.$id)]
        );

        const oneWeekAgo = new Date();
        oneWeekAgo.setDate(oneWeekAgo.getDate() - 7);

        const newMembers = memberships.documents.filter(m =>
          new Date(m.$createdAt) > oneWeekAgo
        ).length;

        setStats({
          total: memberships.total,
          newThisCycle: newMembers
        });
      } catch (err) {
        console.error("Failed to fetch member stats:", err);
      } finally {
        setLoading(false);
      }
    }
    fetchStats();
  }, [community]);

  return (
    <div className="relative group h-full">
      <div className="absolute -inset-1 bg-linear-to-r from-[#01294D] via-[#00558F] to-[#01294D] rounded-2xl blur opacity-30 group-hover:opacity-50 transition duration-700" aria-hidden></div>
      <div className="relative bg-[#0f1d32] rounded-xl h-full overflow-hidden border border-white/10">
        <div className="absolute inset-0 pointer-events-none px-4 py-4">
          <svg className="absolute right-0 top-0 bottom-0 h-full w-2/3" viewBox="0 0 170 120" preserveAspectRatio="xMaxYMid slice">
            {dots.map((dot) => (
              <circle
                key={dot.id}
                cx={dot.x}
                cy={dot.y}
                r={dot.size}
                fill={dot.shade}
                opacity={dot.opacity}
              />
            ))}
          </svg>
        </div>

        <div
          className="absolute inset-0"
          style={{
            background: 'linear-gradient(to right, #0f1d32 0%, #0f1d32 35%, rgba(15, 29, 50, 0.85) 55%, rgba(15, 29, 50, 0.4) 75%, transparent 100%)',
          }}
        />

        <div className="relative z-10 p-5 h-full flex flex-col justify-between">
          <div>
            <p className="text-slate-400 text-sm font-medium mb-1">Total Active Members</p>
            <p className="text-4xl font-bold text-white tracking-tight">
              {loading ? "--" : stats.total.toLocaleString()}
            </p>
          </div>

          <div className="mt-4">
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-emerald-500/10 border border-emerald-500/20">
              <svg className="w-3.5 h-3.5 text-emerald-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z" />
              </svg>
              <span className="text-sm font-medium text-emerald-400">
                +{loading ? "--" : stats.newThisCycle} this cycle
              </span>
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Render the compose-post form for regular posts and polls.
 */
function ComposePostCard({
  postTitle,
  setPostTitle,
  postContent,
  setPostContent,
  isPollMode,
  setIsPollMode,
  pollOptions,
  setPollOptions,
  pollAllowUnvote,
  setPollAllowUnvote,
  pollResultsVisibility,
  setPollResultsVisibility,
  pollClosesAt,
  setPollClosesAt,
  postMediaFiles,
  setPostMediaFiles,
  fileInputRef,
  creatingPost,
  onSubmit
}) {
  const hasVideo = postMediaFiles.some((file) => isVideoFile(file.name));
  const hasAudio = postMediaFiles.some((file) => isAudioFile(file.name));
  const detectedType = isPollMode ? "Poll" : (hasVideo ? "Video" : hasAudio ? "Audio" : "Article");

  /**
   * Toggle poll mode and reset the fields that no longer apply.
   */
  const togglePollMode = () => {
    const next = !isPollMode;
    setIsPollMode(next);
    if (next) {
      setPostMediaFiles([]);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    } else {
      setPollAllowUnvote(true);
      setPollResultsVisibility("after_vote");
      setPollClosesAt("");
    }
  };

  /**
   * Update one poll option by index.
   */
  const updatePollOption = (index, value) => {
    setPollOptions((prev) => prev.map((entry, idx) => (idx === index ? value : entry)));
  };

  /**
   * Remove a poll option while preserving the two-option minimum.
   */
  const removePollOption = (index) => {
    setPollOptions((prev) => {
      if (prev.length <= 2) return prev;
      return prev.filter((_, idx) => idx !== index);
    });
  };

  /**
   * Add another blank poll option input.
   */
  const addPollOption = () => {
    setPollOptions((prev) => [...prev, ""]);
  };

  return (
    <div className="relative group h-full">
      <div className="absolute -inset-1 bg-linear-to-r from-[#01294D] via-[#00558F] to-[#01294D] rounded-2xl blur opacity-30 group-hover:opacity-50 transition duration-700" aria-hidden></div>
      <div className="relative bg-[#0f1d32] rounded-xl p-6 h-full border border-white/10">
        <div className="flex items-center justify-between mb-5">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 bg-[#1a2942] rounded-lg flex items-center justify-center">
              <svg className="w-4 h-4 text-slate-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
              </svg>
            </div>
            <h3 className="text-lg font-semibold text-white">Compose New Post</h3>
          </div>
          <button
            type="button"
            onClick={togglePollMode}
            className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border transition-colors ${
              isPollMode
                ? "border-red-500/40 bg-[#fa192c] hover:bg-[#d91c2d] text-slate-300"
                : "border-white/10 bg-[#1a2942] text-slate-300 hover:text-white"
            }`}
          >
            <img src="/poll.png" alt="Poll" className="w-4 h-4" />
            <span className="text-xs font-semibold">{isPollMode ? "Poll Mode" : "Create Poll"}</span>
          </button>
        </div>

        <form onSubmit={onSubmit} className="space-y-4">
          <div>
            <label htmlFor="postTitle" className="block text-sm font-medium text-slate-300 mb-1.5">
              {isPollMode ? "Poll Question" : "Post Title"}  <span className="text-red-400">*</span>
            </label>
            <input
              type="text"
              id="postTitle"
              value={postTitle}
              onChange={(e) => setPostTitle(e.target.value)}
              placeholder={isPollMode ? "e.g. Preferred Mentorship Topic?" : "e.g. Upcoming Mentorship Opportunities"}
              maxLength={280}
              className="w-full px-4 py-3 bg-[#1a2942] border border-white/5 rounded-lg text-white placeholder-slate-500 focus:outline-none focus:border-[#5eb3f8] focus:ring-1 focus:ring-[#5eb3f8]/50 transition-all"
              required
            />
            <div className="mt-1.5 text-right">
              <span className="text-xs text-slate-500">{postTitle.length} / 280</span>
            </div>
          </div>

          {!isPollMode && (
            <div>
              <label htmlFor="postContent" className="block text-sm font-medium text-slate-300 mb-1.5">
                Content <span className="text-red-400">*</span>
              </label>
              <textarea
                id="postContent"
                value={postContent}
                onChange={(e) => setPostContent(e.target.value)}
                placeholder="Write your post content here..."
                rows={4}
                maxLength={5000}
                className="w-full px-4 py-3 border border-white/5 rounded-lg text-white placeholder-slate-500 transition-all resize-none bg-[#1a2942] focus:outline-none focus:border-[#5eb3f8] focus:ring-1 focus:ring-[#5eb3f8]/50"
                required
              />
              <div className="flex items-center justify-between mt-1.5">
                <span className="text-xs text-slate-500">Markdown supported</span>
                <span className="text-xs text-slate-500">{postContent.length} / 5000</span>
              </div>
            </div>
          )}

          {isPollMode && (
            <div>
              <label className="block text-sm font-medium text-slate-300 mb-1.5">
                Poll Options <span className="text-red-400">*</span>
              </label>
              <div className="space-y-2">
                {pollOptions.map((option, index) => (
                  <div key={`poll-option-${index}`} className="flex items-center gap-2">
                    <input
                      type="text"
                      value={option}
                      onChange={(e) => updatePollOption(index, e.target.value)}
                      placeholder={`Option ${index + 1}`}
                      maxLength={POLL_OPTION_MAX_LENGTH}
                      className="flex-1 px-4 py-2.5 bg-[#1a2942] border border-white/5 rounded-lg text-white placeholder-slate-500 focus:outline-none focus:border-[#5eb3f8] focus:ring-1 focus:ring-[#5eb3f8]/50 transition-all"
                    />
                    <button
                      type="button"
                      onClick={() => removePollOption(index)}
                      disabled={pollOptions.length <= 2}
                      className="px-3 py-2 text-xs rounded-lg border border-white/10 text-slate-300 hover:border-white/5 hover:text-white hover:bg-red-500/20 transition-colors duration-200 disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      X
                    </button>
                  </div>
                ))}
              </div>
              <div className="flex items-center justify-between mt-2">
                <button
                  type="button"
                  onClick={addPollOption}
                  className="text-sm font-medium text-[#7ec4fa] hover:text-[#5eb3f8]"
                >
                  + Add option
                </button>
                <br/>
                <span className="text-xs text-slate-500">
                  At least 2 options required • Max option length: 240 characters
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mt-3">
                <div>
                  <label className="block text-xs font-medium text-slate-400 mb-1.5">
                    Allow unvote
                  </label>
                  <div className="flex h-10.5 w-full items-center justify-between gap-3 rounded-lg border border-white/5 bg-[#1a2942] px-3 text-white text-sm transition-all">
                    <span className="text-sm text-slate-300">
                      {pollAllowUnvote ? "Allowed" : "Disabled"}
                    </span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={pollAllowUnvote}
                      aria-label="Toggle allow unvote"
                      onClick={() => setPollAllowUnvote((prev) => !prev)}
                      disabled={creatingPost}
                      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                        pollAllowUnvote ? "bg-[#5eb3f8]" : "bg-slate-600"
                      } ${creatingPost ? "cursor-not-allowed opacity-60" : ""}`}
                    >
                      <span
                        className={`inline-block h-5 w-5 transform rounded-full bg-white transition-transform ${
                          pollAllowUnvote ? "translate-x-5" : "translate-x-0.5"
                        }`}
                      />
                    </button>
                  </div>
                </div>

                <div>
                  <label htmlFor="pollResultsVisibility" className="block text-xs font-medium text-slate-400 mb-1.5">
                    Results visibility
                  </label>
                  <select
                    id="pollResultsVisibility"
                    value={pollResultsVisibility}
                    onChange={(e) => setPollResultsVisibility(e.target.value)}
                    className="w-full px-3 py-2.5 bg-[#1a2942] border border-white/5 rounded-lg text-white text-sm focus:outline-none focus:border-[#5eb3f8] focus:ring-1 focus:ring-[#5eb3f8]/50 transition-all"
                  >
                    {POLL_RESULTS_VISIBILITY_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="pollClosesAt" className="block text-xs font-medium text-slate-400 mb-1.5">
                    Close date/time{" "}
                    {pollResultsVisibility === "after_close" ? (
                      <span className="text-red-400">*</span>
                    ) : (
                      "(optional)"
                    )}
                  </label>
                  <input
                    type="datetime-local"
                    id="pollClosesAt"
                    value={pollClosesAt}
                    onChange={(e) => setPollClosesAt(e.target.value)}
                    className="w-full px-3 py-2.5 bg-[#1a2942] border border-white/5 rounded-lg text-white text-sm focus:outline-none focus:border-[#5eb3f8] focus:ring-1 focus:ring-[#5eb3f8]/50 transition-all"
                  />
                  <p className="text-xs text-slate-500 mt-1.5">
                    {pollResultsVisibility === "after_close"
                      ? "Results become visible only after close date/time."
                      : "Leave empty to keep the poll open."}
                  </p>
                </div>
              </div>
            </div>
          )}

          {!isPollMode && (
            <div className="space-y-4">
              <div>
                <label htmlFor="postMedia" className="block text-sm font-medium text-slate-300 mb-1.5">
                  Media (optional)
                </label>
                <input
                  type="file"
                  id="postMedia"
                  ref={fileInputRef}
                  accept="image/*,video/*,audio/*,.mp3,.flac,.ogg,.wav,.aac,.m4a,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.zip,.rar"
                  multiple
                  onChange={(e) => {
                    if (e.target.files) {
                      const files = Array.from(e.target.files);
                      const sizeErrors = validateFileSizes(files);
                      if (sizeErrors.length > 0) {
                        notify.warning("File size limit exceeded", {
                          description: sizeErrors.join(" | "),
                        });
                        e.target.value = '';
                        return;
                      }
                      setPostMediaFiles(files);
                    }
                  }}
                  className="w-full px-4 py-2.5 border border-white/5 rounded-lg text-white text-sm file:mr-4 file:py-1.5 file:px-3 file:rounded-md file:border-0 file:text-sm file:font-medium file:bg-[#5eb3f8]/20 file:text-[#5eb3f8] transition-colors bg-[#1a2942] hover:file:bg-[#5eb3f8]/30"
                />
                <p className="text-xs text-slate-500 mt-1.5">
                  Post type auto-detected: <span className={`font-medium ${hasVideo ? 'text-blue-400' : hasAudio ? 'text-emerald-400' : 'text-violet-400'}`}>{detectedType}</span>
                  <span className="ml-2 text-slate-600">| Limits: Video {FILE_SIZE_LIMITS.video}MB, Image/Audio/File {FILE_SIZE_LIMITS.image}MB</span>
                </p>
              </div>
            </div>
          )}

          {!isPollMode && postMediaFiles.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {postMediaFiles.map((file, index) => (
                <span key={index} className="text-xs bg-[#1a2942] text-slate-300 px-2 py-1 rounded">
                  {file.name}
                </span>
              ))}
            </div>
          )}

          {isPollMode && (
            <p className="text-xs text-slate-500">
              Post type auto-detected: <span className="font-medium text-red-300">Poll</span>
            </p>
          )}

          <div className="flex justify-end pt-2">
            <button
              type="submit"
              disabled={creatingPost}
              className="bg-[#5eb3f8] hover:bg-[#4da3e8] text-white px-6 py-2.5 rounded-lg text-sm font-semibold transition-all disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {creatingPost ? "Publishing..." : isPollMode ? "Publish Poll" : "Publish Post"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

/**
 * Show a compact list of the most recent posts in the community.
 */
function RecentPostsCard({ posts, loading, onDelete }) {
  return (
    <div className="relative group h-full">
      <div className="absolute -inset-1 bg-linear-to-r from-[#01294D] via-[#00558F] to-[#01294D] rounded-2xl blur opacity-30 group-hover:opacity-50 transition duration-700" aria-hidden></div>
      <div className="relative bg-[#0f1d32] rounded-xl p-6 h-full border border-white/10">
        <div className="flex items-center justify-between mb-5">
          <h3 className="text-lg font-semibold text-white">Recent Posts</h3>
          <Link href="/admin/posts" className="text-sm text-[#5eb3f8] hover:text-[#4da3e8] transition-colors">
            View All
          </Link>
        </div>

        {loading ? (
          <p className="text-slate-400 text-sm">Loading posts...</p>
        ) : posts.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-8 text-center">
            <div className="w-12 h-12 bg-[#1a2942] rounded-lg flex items-center justify-center mb-3">
              <svg className="w-6 h-6 text-slate-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
              </svg>
            </div>
            <p className="text-slate-400 text-sm">No posts yet</p>
            <p className="text-slate-500 text-xs">Create your first post!</p>
          </div>
        ) : (
          <div className="space-y-4">
            {posts.slice(0, 6).map((post) => (
              <RecentPostItem key={post.$id} post={post} onDelete={onDelete} />
            ))}
            {posts.length > 6 && (
              <p className="text-center text-sm text-slate-500 pt-2">
                No more recent history
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * Render one recent-post row with quick actions.
 */
function RecentPostItem({ post, onDelete }) {
  const [showMenu, setShowMenu] = useState(false);

  /**
   * Format post timestamps for the compact recent-post list.
   */
  const formatDate = (dateString) => {
    return new Date(dateString).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
      hour12: false,
    });
  };

  /**
   * Map a post type to the badge styling used in the list.
   */
  const getTypeColor = (type) => {
    switch (type?.toLowerCase()) {
      case "article":
        return "bg-violet-500/10 text-violet-400";
      case "video":
        return "bg-blue-500/10 text-blue-400";
      case "poll":
        return "bg-red-500/10 text-red-300";
      default:
        return "bg-slate-500/10 text-slate-400";
    }
  };

  return (
    <div className="group relative">
      <div className="flex items-start gap-3">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 mb-1">
            <span className={`text-[10px] font-semibold px-2 py-0.5 rounded uppercase tracking-wider ${getTypeColor(post.type)}`}>
              {post.type}
            </span>
          </div>
          <h4 className="text-sm font-medium text-white truncate">{post.title}</h4>
          <div className="flex items-center gap-2 mt-1">
            <svg className="w-3.5 h-3.5 text-slate-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
            <span className="text-xs text-slate-500">{formatDate(post.$createdAt)}</span>
            {post.status === "live" && (
              <>
                <svg className="w-3.5 h-3.5 text-emerald-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                </svg>
                <span className="text-xs text-emerald-400">Live</span>
              </>
            )}
          </div>
        </div>

        <div className="relative">
          <button
            onClick={() => setShowMenu(!showMenu)}
            className="p-1 text-slate-500 hover:text-slate-300 opacity-0 group-hover:opacity-100 transition-all"
          >
            <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
              <path d="M12 8c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2zm0 2c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2zm0 6c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2z" />
            </svg>
          </button>

          {showMenu && (
            <div className="absolute right-0 top-6 bg-[#1a2942] border border-white/10 rounded-lg shadow-xl py-1 min-w-25 z-10">
              <button
                onClick={() => {
                  setShowMenu(false);
                  onDelete(post);
                }}
                className="w-full px-3 py-1.5 text-left text-sm text-red-400 hover:bg-white/5 transition-colors"
              >
                Delete
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

import React from "react";
import { View, Text, TouchableOpacity, ActivityIndicator } from "react-native";
import { Feather, Ionicons } from "@expo/vector-icons";
import type { PostInteractionState } from "../screens/utils/postInteractions";
import type { PollData } from "../types/polls";

const LIKED_HEART_COLOR = "#E60023";

/**
 * Shorten large counts for compact action labels.
 */
const formatCompactCount = (value: number) => {
  if (value >= 1000000) return `${(value / 1000000).toFixed(1)}M`;
  if (value >= 1000) return `${(value / 1000).toFixed(1)}K`;
  return `${value}`;
};

/**
 * Convert the poll visibility enum into a readable badge label.
 */
const getPollVisibilityLabel = (value: PollData["resultsVisibility"]): string => {
  if (value === "after_close") return "After Close";
  if (value === "always") return "Always Visible";
  return "After Vote";
};

/**
 * Describe whether voters can remove an existing vote.
 */
const getUnvoteLabel = (allowUnvote: boolean): string =>
  allowUnvote ? "Unvote: Allowed" : "Unvote: Disabled";

/**
 * Format a poll date using the card's compact display style.
 */
const formatPollDate = (date: Date): string =>
  `${String(date.getDate()).padStart(2, "0")} ${date.toLocaleString("en-US", { month: "short" })} ${date.getFullYear()}`;

/**
 * Format the poll close timestamp for the metadata row.
 */
const formatPollEndDateTime = (value: PollData["closesAt"]): string | null => {
  if (!value) return null;
  const time = new Date(value).getTime();
  if (!Number.isFinite(time)) return null;
  const date = new Date(time);
  const dateLabel = formatPollDate(date);
  const timeLabel = date.toLocaleTimeString("en-US", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  return `${dateLabel} at ${timeLabel}`;
};

interface PollPost {
  $id: string;
  $createdAt: string;
  title: string;
}

interface PollCardProps {
  post: PollPost;
  poll: PollData;
  selectedOptionIndex: number | null;
  showResults: boolean;
  pollClosed: boolean;
  voting: boolean;
  onVote: (optionIndex: number) => void;
  interaction: PostInteractionState;
  likeBusy: boolean;
  isFocused: boolean;
  onToggleLike: () => void;
  onOpenComments: () => void;
  onOpenShare: () => void;
}

/**
 * Render a feed card for a poll post with vote and engagement actions.
 */
export default function PollCard({
  post,
  poll,
  selectedOptionIndex,
  showResults,
  pollClosed,
  voting,
  onVote,
  interaction,
  likeBusy,
  isFocused,
  onToggleLike,
  onOpenComments,
  onOpenShare,
}: PollCardProps) {
  const visibilityLabel = getPollVisibilityLabel(poll.resultsVisibility);
  const unvoteLabel = getUnvoteLabel(poll.allowUnvote);
  const pollEndDateTime = formatPollEndDateTime(poll.closesAt);
  const voteLocked = !poll.allowUnvote && selectedOptionIndex !== null;

  return (
    <View
      className={`border rounded-xl p-4 mb-3 ${isFocused
        ? "bg-[#071d33] border-[#5eb3f8]/40"
        : "bg-[#050C19] border-white/5"
        }`}
    >
      <View className="flex-row items-center mb-3">
        <View className="bg-red-500/10 px-2.5 py-1 rounded-full border border-red-500/20">
          <Text className="text-red-400 text-xs font-medium">Poll</Text>
        </View>
        {pollClosed && (
          <View className="bg-slate-500/10 px-2 py-0.5 rounded-full border border-slate-500/20 ml-2">
            <Text className="text-slate-300 text-[11px] font-medium">Closed</Text>
          </View>
        )}
        <Text className="text-slate-500 text-xs ml-2">
          {new Date(post.$createdAt).toLocaleDateString("en-US", {
            month: "short",
            day: "numeric",
            hour: "2-digit",
            minute: "2-digit",
            hour12: false,
          })}
        </Text>
      </View>

      <Text className="text-white font-semibold text-lg mb-3">{post.title || poll.title}</Text>

      <View className="flex-row flex-wrap items-center gap-2 mb-3">
        <View className="bg-slate-500/10 px-2.5 py-1 rounded-full border border-slate-500/20">
          <Text className="text-slate-300 text-[11px] font-medium">Visibility: {visibilityLabel}</Text>
        </View>
        <View className="bg-slate-500/10 px-2.5 py-1 rounded-full border border-slate-500/20">
          <Text className="text-slate-300 text-[11px] font-medium">{unvoteLabel}</Text>
        </View>
        {pollEndDateTime ? (
          <View className="bg-slate-500/10 px-2.5 py-1 rounded-full border border-slate-500/20">
            <Text className="text-slate-300 text-[11px] font-medium">Ends: {pollEndDateTime}</Text>
          </View>
        ) : null}
      </View>

      {poll.options.map((option, index) => {
        const votes = Number.isFinite(poll.voteCounts[index])
          ? Math.max(0, Math.floor(poll.voteCounts[index]))
          : 0;
        const percentage = poll.totalVotes > 0 ? Math.round((votes / poll.totalVotes) * 100) : 0;
        const isSelected = selectedOptionIndex === index;

        return (
          <TouchableOpacity
            key={`${post.$id}_poll_option_${index}`}
            onPress={() => onVote(index)}
            disabled={voting || pollClosed || voteLocked}
            activeOpacity={0.75}
            className={`mb-2 rounded-lg border overflow-hidden ${
              isSelected
                ? "bg-[#01294D] border-[#5eb3f8]/50"
                : "bg-[#0a1628] border-white/10"
            } ${pollClosed ? "opacity-80" : ""}`}
          >
            <View className="p-3">
              <View className="flex-row justify-between items-start mb-1.5">
                <View className="flex-row items-start flex-1 pr-2">
                  <View
                    className={`w-4 h-4 rounded-full border-2 mr-3 items-center justify-center ${
                      isSelected ? "border-[#5eb3f8]" : "border-slate-500"
                    }`}
                  >
                    {isSelected && <View className="w-2 h-2 rounded-full bg-[#5eb3f8]" />}
                  </View>
                  <Text
                    className={`flex-1 ${isSelected ? "text-white" : "text-slate-300"}`}
                    style={{ flexShrink: 1 }}
                  >
                    {option}
                  </Text>
                </View>

                {showResults && (
                  <Text className="text-slate-400 text-xs">
                    {votes} ({percentage}%)
                  </Text>
                )}
              </View>

              {showResults && (
                <View className="h-1.5 bg-slate-700/50 rounded-full overflow-hidden">
                  <View
                    className={`h-full rounded-full ${isSelected ? "bg-[#5eb3f8]" : "bg-slate-500"}`}
                    style={{ width: `${percentage}%` }}
                  />
                </View>
              )}
            </View>
          </TouchableOpacity>
        );
      })}

      {voting ? (
        <View className="mt-2 flex-row items-center">
          <ActivityIndicator size="small" color="#5eb3f8" />
          <Text className="text-slate-400 text-xs ml-2">Saving vote...</Text>
        </View>
      ) : (
        <Text className="text-slate-500 text-xs mt-2">
          {pollClosed
            ? `Poll closed${showResults ? ` • ${poll.totalVotes} vote${poll.totalVotes === 1 ? "" : "s"}` : ""}`
            : showResults
              ? `${poll.totalVotes} vote${poll.totalVotes === 1 ? "" : "s"}`
              : voteLocked
                ? "Vote locked"
                : "Vote to see results"}
          {!pollClosed && selectedOptionIndex !== null && poll.allowUnvote
            ? " • Tap selected option to unvote"
            : ""}
        </Text>
      )}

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
    </View>
  );
}

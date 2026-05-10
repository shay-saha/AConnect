import React, { useEffect, useMemo, useState } from "react";
import { View, Text, TouchableOpacity, ActivityIndicator } from "react-native";

type PollResultsVisibility = "after_vote" | "always" | "after_close";

type ChatPollMessageBubbleProps = {
  question: string;
  options: string[];
  voteCounts: number[];
  totalVotes: number;
  selectedOptionIndex: number | null;
  resultsVisibility: PollResultsVisibility;
  resultsVisibleOverride?: boolean | null;
  allowUnvote: boolean;
  closesAt?: string | null;
  voting: boolean;
  isOwn: boolean;
  timestamp: string;
  onVote: (optionIndex: number) => void;
};

/** Convert a value into a non-negative integer with a safe fallback. */
const toSafeInteger = (value: unknown, fallback = 0): number => {
  const numberValue = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(numberValue)) return fallback;
  return Math.max(0, Math.floor(numberValue));
};

/** Normalize a poll close timestamp into epoch milliseconds when valid. */
const toCloseTimeMs = (closesAt?: string | null): number | null => {
  if (!closesAt) return null;
  const time = new Date(closesAt).getTime();
  if (!Number.isFinite(time)) return null;
  return time;
};

/** Decide whether poll results should be visible to the current viewer. */
const shouldShowResults = (input: {
  resultsVisibility: PollResultsVisibility;
  pollClosed: boolean;
  selectedOptionIndex: number | null;
}): boolean => {
  if (input.resultsVisibility === "always") return true;
  if (input.resultsVisibility === "after_close") return input.pollClosed;
  return input.selectedOptionIndex !== null;
};

/** Format the poll results visibility mode for the metadata chips. */
const getResultsVisibilityLabel = (value: PollResultsVisibility): string => {
  if (value === "always") return "Visibility: Always Visible";
  if (value === "after_close") return "Visibility: After Close";
  return "Visibility: After Vote";
};

/** Format the unvote setting for the metadata chips. */
const getUnvoteLabel = (allowUnvote: boolean): string =>
  allowUnvote ? "Unvote: Allowed" : "Unvote: Disabled";

/** Format a close date into a compact day-month-year label. */
const formatCloseDate = (date: Date): string =>
  `${String(date.getDate()).padStart(2, "0")} ${date.toLocaleString("en-US", { month: "short" })} ${date.getFullYear()}`;

/** Format the poll close timestamp into a display label when present. */
const formatCloseDateTime = (closesAt?: string | null): string | null => {
  const closeTimeMs = toCloseTimeMs(closesAt);
  if (closeTimeMs === null) return null;

  const closeDate = new Date(closeTimeMs);
  const date = formatCloseDate(closeDate);
  const time = closeDate.toLocaleTimeString(undefined, {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });

  return `Closes on ${date} at ${time}`;
};

/** Render a poll message bubble with voting controls and result visibility rules. */
export default function ChatPollMessageBubble({
  question,
  options,
  voteCounts,
  totalVotes,
  selectedOptionIndex,
  resultsVisibility,
  resultsVisibleOverride = null,
  allowUnvote,
  closesAt = null,
  voting,
  isOwn,
  timestamp,
  onVote,
}: ChatPollMessageBubbleProps) {
  const closeTimeMs = useMemo(() => toCloseTimeMs(closesAt), [closesAt]);
  const [nowMs, setNowMs] = useState(() => Date.now());

  /** Refresh the closed/open state once the configured close time has passed. */
  useEffect(() => {
    if (closeTimeMs === null) return;
    const remainingMs = closeTimeMs - Date.now();
    if (remainingMs <= 0) return;

    const id = setTimeout(() => {
      setNowMs(Date.now());
    }, remainingMs + 50);

    return () => clearTimeout(id);
  }, [closeTimeMs]);

  const pollClosed = closeTimeMs !== null ? closeTimeMs <= nowMs : false;
  const showResults =
    typeof resultsVisibleOverride === "boolean"
      ? resultsVisibleOverride
      : shouldShowResults({
          resultsVisibility,
          pollClosed,
          selectedOptionIndex,
        });
  const resultsVisibilityLabel = useMemo(
    () => getResultsVisibilityLabel(resultsVisibility),
    [resultsVisibility]
  );
  const unvoteLabel = useMemo(() => getUnvoteLabel(allowUnvote), [allowUnvote]);
  const closeDateTimeLabel = useMemo(() => formatCloseDateTime(closesAt), [closesAt]);

  return (
    <View
      className={`px-3 py-2 rounded-2xl border ${
        isOwn ? "bg-[#01294D] border-[#5eb3f8]/25 rounded-tr-none" : "bg-[#0a1628] border-white/10 rounded-tl-none"
      }`}
      style={{ width: "100%" }}
    >
      <View className="flex-row items-center mb-2">
        <View className="bg-red-500/10 px-2.5 py-1 rounded-full border border-red-500/20">
          <Text className="text-red-400 text-[11px] font-semibold">Poll</Text>
        </View>
        {pollClosed ? (
          <View className="bg-slate-500/10 px-2 py-0.5 rounded-full border border-slate-500/20 ml-2">
            <Text className="text-slate-200 text-[10px] font-medium">Closed</Text>
          </View>
        ) : null}
      </View>

      <Text className="text-white text-sm font-semibold mb-2">{question}</Text>

      {options.map((option, idx) => {
        const votes = toSafeInteger(voteCounts[idx], 0);
        const pct = totalVotes > 0 ? Math.round((votes / totalVotes) * 100) : 0;
        const isSelected = selectedOptionIndex === idx;
        const votingLocked = !allowUnvote && selectedOptionIndex !== null;

        return (
          <TouchableOpacity
            key={`poll_opt_${idx}`}
            onPress={() => onVote(idx)}
            disabled={voting || pollClosed || votingLocked}
            activeOpacity={0.75}
            className={`mb-2 rounded-lg border overflow-hidden ${
              isSelected ? "bg-white/10 border-[#5eb3f8]/40" : "bg-black/10 border-white/10"
            }`}
          >
            <View className="p-2.5">
              <View className="flex-row justify-between items-start mb-1">
                <View className="flex-row items-start flex-1 pr-2">
                  <View
                    className={`w-4 h-4 rounded-full border-2 mr-2.5 items-center justify-center ${
                      isSelected ? "border-[#5eb3f8]" : "border-slate-500"
                    }`}
                  >
                    {isSelected ? <View className="w-2 h-2 rounded-full bg-[#5eb3f8]" /> : null}
                  </View>
                  <Text className={`flex-1 text-[13px] ${isSelected ? "text-white" : "text-slate-200"}`}>
                    {option}
                  </Text>
                </View>

                {showResults ? (
                  <Text className="text-slate-300 text-[11px]">
                    {votes} ({pct}%)
                  </Text>
                ) : null}
              </View>

              {showResults ? (
                <View className="h-1.5 bg-white/10 rounded-full overflow-hidden">
                  <View
                    className={`${isSelected ? "bg-[#5eb3f8]" : "bg-slate-500"} h-full rounded-full`}
                    style={{ width: `${pct}%` }}
                  />
                </View>
              ) : null}
            </View>
          </TouchableOpacity>
        );
      })}

      <View className="flex-row flex-wrap items-center mt-1 mb-1">
        <View className="bg-slate-500/10 px-2.5 py-1 rounded-full border border-slate-500/20 mr-2 mb-2">
          <Text className="text-slate-300 text-[11px] font-medium">{resultsVisibilityLabel}</Text>
        </View>
        <View className="bg-slate-500/10 px-2.5 py-1 rounded-full border border-slate-500/20 mr-2 mb-2">
          <Text className="text-slate-300 text-[11px] font-medium">{unvoteLabel}</Text>
        </View>
        {closeDateTimeLabel ? (
          <View className="bg-slate-500/10 px-2.5 py-1 rounded-full border border-slate-500/20 mb-2">
            <Text className="text-slate-300 text-[11px] font-medium">{closeDateTimeLabel}</Text>
          </View>
        ) : null}
      </View>

      <View className="flex-row items-center justify-between mt-1">
        {voting ? (
          <View className="flex-row items-center">
            <ActivityIndicator size="small" color="#5eb3f8" />
            <Text className="text-slate-300 text-[11px] ml-2">Saving...</Text>
          </View>
        ) : (
          <Text className="text-slate-300 text-[11px]">
            {pollClosed
              ? showResults
                ? `${totalVotes} vote${totalVotes === 1 ? "" : "s"}`
                : "Poll closed"
              : showResults
                ? `${totalVotes} vote${totalVotes === 1 ? "" : "s"}`
                : !allowUnvote && selectedOptionIndex !== null
                  ? "Vote locked"
                  : "Vote to see results"}
            {!pollClosed && allowUnvote && selectedOptionIndex !== null ? " • Tap selected to unvote" : ""}
          </Text>
        )}

        <Text className="text-slate-400 text-[11px]">{timestamp}</Text>
      </View>
    </View>
  );
}
